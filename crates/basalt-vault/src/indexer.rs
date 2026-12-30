#![cfg(not(target_arch = "wasm32"))]

use crate::asset_index::{infer_file_type, infer_mime_type};
use crate::vault::Vault;
use basalt_canvas::extract_text_from_json;
use basalt_drawing::parse_drawing_content;
use basalt_parser::extract_metadata_with_sink;
use basalt_types::frontmatter::{
    FrontmatterEncoder, FrontmatterMarkers, LocalFrontmatter, LocalStringTable,
};
use basalt_types::{
    is_canvas_path, is_drawing_path, is_md_path, is_office_doc_path, is_pdf_path,
    is_searchable_path, stem_of, AssetInfo, DocumentKind, FileMetadata, FrontmatterPool, VaultPath,
};
use ignore::WalkBuilder;
use rayon::prelude::*;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use crate::leaf::{classify_document, classify_document_with_bounds};

/// Parallelism available to the indexing pipeline (the host Rayon pool).
/// Tantivy writer threads are sized from this so parse and index share one
/// thread budget instead of oversubscribing cores.
#[must_use]
pub fn indexing_parallelism() -> usize {
    rayon::current_num_threads().max(1)
}

/// macOS `<sys/stat.h>` `SF_DATALESS` bit in `stat.st_flags`: marks a file as
/// an evicted cloud placeholder (e.g. iCloud Drive with Optimize Mac Storage)
/// whose data blocks are not locally resident.
pub const SF_DATALESS: u32 = 0x4000_0000;

/// Skip reason recorded on [`UnreadableDoc`] when a note/document is an
/// evicted iCloud placeholder and its content read was deliberately skipped.
pub const DATALESS_SKIP_REASON: &str = "icloud dataless placeholder";

/// Returns `true` when `st_flags` carries [`SF_DATALESS`].
#[inline]
#[must_use]
pub const fn is_dataless_flags(flags: u32) -> bool {
    (flags & SF_DATALESS) != 0
}

/// Returns `true` when `meta` indicates a macOS dataless cloud placeholder.
/// Always returns `false` on non-macOS targets.
#[inline]
#[must_use]
pub fn is_dataless_metadata(meta: &std::fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    {
        is_dataless_flags(std::os::darwin::fs::MetadataExt::st_flags(meta))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = meta;
        false
    }
}

/// Inspect entry metadata via `symlink_metadata` first so macOS iCloud
/// dataless placeholders are detected before following symlinks or opening
/// file bytes. Returns `(metadata, is_dataless)`.
fn inspect_entry_metadata<F>(abs_path: &Path, is_dataless: &F) -> Option<(std::fs::Metadata, bool)>
where
    F: Fn(&Path, &std::fs::Metadata) -> bool,
{
    let sym_meta = std::fs::symlink_metadata(abs_path).ok()?;
    if is_dataless(abs_path, &sym_meta) {
        return Some((sym_meta, true));
    }
    if sym_meta.file_type().is_symlink() {
        let target_meta = std::fs::metadata(abs_path).ok()?;
        let dataless = is_dataless(abs_path, &target_meta);
        return Some((target_meta, dataless));
    }
    Some((sym_meta, false))
}

/// Exact on-disk identity of a file for staleness checks (ADR-0140 §16):
/// `(mtime_ns, size)`, compared with `!=`. Second-granularity `>` missed
/// same-second edits and edits whose mtime moved backwards (git checkout,
/// sync, another machine's clock); inequality catches both, and the size
/// leg catches a same-nanosecond rewrite with different content length.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct FileStamp {
    /// Modification time in nanoseconds since the Unix epoch (0 when the
    /// filesystem reports none).
    pub mtime_ns: u64,
    /// File length in bytes.
    pub size: u64,
}

impl FileStamp {
    #[must_use]
    pub fn from_metadata(meta: &std::fs::Metadata) -> Self {
        Self {
            mtime_ns: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| u64::try_from(d.as_nanos()).unwrap_or(u64::MAX)),
            size: meta.len(),
        }
    }

    /// Whether `self` (current on-disk stamp) differs from the cached one.
    #[must_use]
    pub fn is_stale_against(&self, cached: &Self) -> bool {
        self != cached
    }
}

/// Current [`FileStamp`] for `path`, following the same symlink rules as
/// the prepare kernel (symlink metadata first, target metadata for links).
#[must_use]
pub fn file_stamp(path: &Path) -> Option<FileStamp> {
    let (meta, _) = inspect_entry_metadata(path, &|_, meta| is_dataless_metadata(meta))?;
    Some(FileStamp::from_metadata(&meta))
}

fn metadata_timestamps(meta: &std::fs::Metadata) -> (Option<u64>, Option<u64>) {
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs());
    let ctime = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs());
    (mtime, ctime)
}

/// Build an `AssetInfo` from a filesystem entry without synchronous content hashing.
/// Content hashing is deferred to avoid cold indexing I/O stalls on large media files.
pub fn build_asset_info(abs_path: &Path, vault_root: &Path) -> Option<AssetInfo> {
    build_asset_info_with(abs_path, vault_root, &|_, meta| is_dataless_metadata(meta))
}

fn build_asset_info_with<F>(
    abs_path: &Path,
    vault_root: &Path,
    is_dataless: &F,
) -> Option<AssetInfo>
where
    F: Fn(&Path, &std::fs::Metadata) -> bool,
{
    let (meta, _dataless) = inspect_entry_metadata(abs_path, is_dataless)?;
    build_asset_info_from_meta(abs_path, vault_root, &meta)
}

fn asset_info_for_rel_path(abs_path: &Path, path: String, meta: &std::fs::Metadata) -> AssetInfo {
    AssetInfo {
        path: path.into(),
        file_type: infer_file_type(&abs_path.to_string_lossy()),
        mime_type: infer_mime_type(&abs_path.to_string_lossy())
            .to_string()
            .into(),
        size_bytes: meta.len(),
        content_hash: None,
        width: None,
        height: None,
        embeds_by: Vec::new().into(),
        linked_by: Vec::new().into(),
    }
}

fn build_asset_info_from_meta(
    abs_path: &Path,
    vault_root: &Path,
    meta: &std::fs::Metadata,
) -> Option<AssetInfo> {
    let path = VaultPath::from_fs_path(vault_root, abs_path)
        .ok()?
        .into_inner();
    Some(asset_info_for_rel_path(abs_path, path, meta))
}

/// One prepared note from a batch: parallel disk-read content + zero-AST
/// metadata extraction, ready for vault/search ingestion. Canvas and drawing
/// files carry `meta: None` (no markdown parsing; empty content/tags) and a
/// deterministic leaf kind; markdown files carry their content-classified
/// kind (ADR-044).
pub struct PreparedNote {
    pub path: String,
    pub meta: Option<FileMetadata>,
    /// Compact per-note frontmatter encoded on the parse worker; remapped
    /// into the vault's shared pool in note order during reduce.
    pub frontmatter: Option<LocalFrontmatter>,
    pub title: String,
    pub content: String,
    pub tags: String,
    pub leaf_kind: Option<DocumentKind>,
    /// True when the parsed metadata carried at least one checkbox task.
    pub has_task: bool,
    pub mtime: Option<u64>,
    pub ctime: Option<u64>,
    /// Exact `(mtime_ns, size)` observed while reading this note; reused by
    /// `VaultDb::persist_vault` so it need not re-stat the file.
    pub stamp: Option<FileStamp>,
}

impl PreparedNote {
    /// Resolved metadata with the indexed `leaf_kind` injected and the
    /// local frontmatter string IDs remapped into `pool`. TAKES `meta`: the
    /// reduce phase owns the note, so cloning it per note was pure waste.
    ///
    /// `pool` is required, not optional, because interning MUST happen in
    /// note order (pool ids are insertion-ordered), which is why this is a
    /// single shared helper rather than four copies.
    pub fn take_resolved_metadata(&mut self, pool: &mut FrontmatterPool) -> FileMetadata {
        let mut scratch = Vec::new();
        self.take_resolved_metadata_with_scratch(pool, &mut scratch)
    }

    fn take_resolved_metadata_with_scratch(
        &mut self,
        pool: &mut FrontmatterPool,
        scratch: &mut Vec<u32>,
    ) -> FileMetadata {
        let mut meta = self.meta.take().unwrap_or_default();
        meta.leaf_kind = self.leaf_kind;
        if let Some(local) = self.frontmatter.take() {
            meta.frontmatter = Some(local.into_pool_blob(pool, scratch));
        }
        meta
    }
}
/// A document that was recognised but produced no indexable text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnreadableDoc {
    /// Canonical vault-relative path.
    pub path: String,
    /// `skip reason (parser detail)`, for the log line and any later UI surface.
    pub reason: String,
}

/// One batch's preparation result.
///
/// `unreadable` exists so a skipped document cannot disappear silently: the
/// parallel kernel reports it (see `prepare_note_batch`) and returns it, so a
/// caller that wants to surface a count has the data without re-reading files.
#[derive(Default)]
pub struct PreparedBatch {
    pub notes: Vec<PreparedNote>,
    /// PDF/Office documents whose *text* could not be read, plus evicted
    /// macOS iCloud placeholders (`SF_DATALESS`) whose contents were not read —
    /// each one is still present in `notes` with an empty body, so it stays
    /// searchable by name and visible in the graph/tree. Markdown-family files
    /// that are simply not text are not listed: that is a normal skip, not a
    /// failure to report.
    pub unreadable: Vec<UnreadableDoc>,
}

/// Parallel disk-read + metadata/tag extraction for relative note paths
/// (markdown, canvas, drawing, and PDF). Paths are joined to `vault_root` only
/// for filesystem access and retained as canonical forward-slash identities.
///
/// Unreadable paths are skipped. A recognised PDF/Office document or an
/// evicted iCloud placeholder (`SF_DATALESS`) is never dropped, though: it is
/// still indexed (empty body) and *additionally* reported — one
/// `[index] skipped …` line per document on stderr (this codebase's convention
/// for non-fatal per-file failures, see `basalt-search`) plus an entry in
/// [`PreparedBatch::unreadable`]. Losing the file from search and the graph
/// would be a worse outcome than missing its text.
pub fn prepare_note_batch(paths: &[String], vault_root: &Path) -> PreparedBatch {
    prepare_note_batch_core(
        paths,
        vault_root,
        &|_, meta| is_dataless_metadata(meta),
        DEFAULT_OPEN_FIRST,
        true,
    )
}

#[cfg(not(target_os = "macos"))]
const DEFAULT_OPEN_FIRST: bool = true;
#[cfg(target_os = "macos")]
const DEFAULT_OPEN_FIRST: bool = false;

#[cfg(test)]
fn prepare_note_batch_with<F>(paths: &[String], vault_root: &Path, is_dataless: &F) -> PreparedBatch
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    prepare_note_batch_core(paths, vault_root, is_dataless, false, true)
}

fn prepare_note_batch_core<F>(
    paths: &[String],
    vault_root: &Path,
    is_dataless: &F,
    open_first: bool,
    wants_content: bool,
) -> PreparedBatch
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    // Chunked prepare (ADR-0140 §53): the parallel map runs per chunk so
    // per-note content strings are produced and dropped in bounded waves
    // instead of one whole-vault collect. Callers that reduce as they go
    // (index_directory) get full streaming; this collecting API keeps the
    // same result shape for its remaining callers.
    let mut prepared: Vec<(Option<PreparedNote>, Option<UnreadableDoc>)> =
        Vec::with_capacity(paths.len());
    for chunk in paths.chunks(PREPARE_CHUNK_SIZE) {
        let mut chunk_prepared: Vec<(Option<PreparedNote>, Option<UnreadableDoc>)> = chunk
            .par_iter()
            .map(|path| prepare_one_with(path, vault_root, is_dataless, open_first, wants_content))
            .collect();
        prepared.append(&mut chunk_prepared);
    }

    let mut batch = PreparedBatch {
        notes: Vec::with_capacity(prepared.len()),
        unreadable: Vec::new(),
    };
    for (note, unreadable) in prepared {
        if let Some(note) = note {
            batch.notes.push(note);
        }
        if let Some(unreadable) = unreadable {
            // Reported here rather than at each call site: the watcher, the
            // incremental sync and the mtime sync all funnel through this
            // kernel, and a skip that only one path reports is a skip the user
            // cannot trust.
            eprintln!("[index] skipped {}: {}", unreadable.path, unreadable.reason);
            batch.unreadable.push(unreadable);
        }
    }
    batch
}

fn dataless_placeholder_note(
    path: &str,
    path_ref: &Path,
    title: String,
    mtime: Option<u64>,
    ctime: Option<u64>,
    stamp: Option<FileStamp>,
) -> PreparedNote {
    let leaf_kind = if is_pdf_path(path_ref) || is_office_doc_path(path_ref) {
        Some(DocumentKind::Markdown)
    } else {
        classify_document(path_ref, None)
    };
    PreparedNote {
        path: path.to_string(),
        meta: None,
        frontmatter: None,
        title,
        content: String::new(),
        tags: String::new(),
        leaf_kind,
        has_task: false,
        mtime,
        ctime,
        stamp,
    }
}

// Reusable per-worker read buffer; validated with `simdutf8` and never
// turned into an owned `String` unless the caller needs indexed content.
thread_local! {
    static READ_BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn with_file_text<R>(
    abs_path: &Path,
    opened: Option<File>,
    size_bytes: u64,
    f: impl FnOnce(Option<&str>) -> R,
) -> R {
    let file = match opened {
        Some(file) => Some(file),
        None => File::open(abs_path).ok(),
    };
    let Some(mut file) = file else {
        return f(None);
    };
    READ_BUFFER.with(|cell| {
        let mut buf = cell.borrow_mut();
        buf.clear();
        let hint = usize::try_from(size_bytes)
            .unwrap_or(usize::MAX)
            .min(64 * 1024 * 1024);
        if buf.capacity() < hint {
            buf.reserve(hint);
        }
        let read_ok = file.read_to_end(&mut buf).is_ok();
        let text = if read_ok {
            simdutf8::basic::from_utf8(&buf).ok()
        } else {
            None
        };
        f(text)
    })
}

/// Inspect `symlink_metadata` first; if evicted (`SF_DATALESS`), return a
/// lightweight placeholder without opening or reading file bytes. Otherwise
/// read and parse the local file. On non-macOS default calls (`open_first`)
/// metadata comes from the already-opened descriptor, avoiding a duplicate
/// pre-open `statx` syscall; custom hooks and macOS keep the exact pre-open
/// symlink-metadata check.
fn prepare_one_with<F>(
    path: &str,
    vault_root: &Path,
    is_dataless: &F,
    open_first: bool,
    wants_content: bool,
) -> (Option<PreparedNote>, Option<UnreadableDoc>)
where
    F: Fn(&Path, &std::fs::Metadata) -> bool,
{
    let title = if wants_content {
        stem_of(path).unwrap_or(path).to_string()
    } else {
        String::new()
    };
    let abs_path = vault_root.join(path);
    let path_ref = abs_path.as_path();

    let (entry_meta, dataless, opened) = if open_first {
        let Some(file) = File::open(path_ref).ok() else {
            return (None, None);
        };
        let Some(entry_meta) = file.metadata().ok() else {
            return (None, None);
        };
        let dataless = is_dataless(path_ref, &entry_meta);
        (entry_meta, dataless, Some(file))
    } else {
        let Some((entry_meta, dataless)) = inspect_entry_metadata(path_ref, is_dataless) else {
            return (None, None);
        };
        (entry_meta, dataless, None)
    };
    let (mtime, ctime) = metadata_timestamps(&entry_meta);
    let stamp = Some(FileStamp::from_metadata(&entry_meta));

    if dataless {
        let title = if wants_content {
            title
        } else {
            stem_of(path).unwrap_or(path).to_string()
        };
        return (
            Some(dataless_placeholder_note(
                path, path_ref, title, mtime, ctime, stamp,
            )),
            Some(UnreadableDoc {
                path: path.to_string(),
                reason: DATALESS_SKIP_REASON.to_string(),
            }),
        );
    }

    match prepare_local_note(
        path,
        &abs_path,
        title,
        mtime,
        ctime,
        entry_meta.len(),
        stamp,
        opened,
        wants_content,
    ) {
        None => (None, None),
        Some((note, skip)) => (
            Some(note),
            skip.map(|reason| UnreadableDoc {
                path: path.to_string(),
                reason,
            }),
        ),
    }
}

/// The single search projection: one classify call decides both the indexed
/// body and the reported kind, so cold indexing and single writes agree.
/// Takes owned text so plain Markdown moves through with zero clones.
pub fn search_projection(path: &Path, content: String) -> (String, Option<DocumentKind>) {
    let bounds = basalt_types::frontmatter_bounds(&content);
    let markers = bounds
        .map(|b| basalt_parser::frontmatter_markers(&content[b.open_end..b.close_start]))
        .unwrap_or_else(FrontmatterMarkers::empty);
    let kind = crate::leaf::classify_document_with_bounds(path, Some(&content), bounds, markers);
    let body = project_body(content, kind, bounds, markers);
    (body, kind)
}

/// Project an already-classified owned note body without re-running
/// classification or rescanning frontmatter for format markers.
pub fn project_body(
    content: String,
    kind: Option<DocumentKind>,
    bounds: Option<basalt_types::FrontmatterBounds>,
    markers: FrontmatterMarkers,
) -> String {
    let tldraw = if matches!(kind, Some(DocumentKind::Markdown) | None) {
        markers.contains(FrontmatterMarkers::TLDRAW)
            || (bounds.is_none()
                && (content.contains("tldraw-file: true")
                    || content.contains("START_OF_TLDRAW_DATA")))
    } else {
        false
    };
    match kind {
        Some(DocumentKind::Canvas) => extract_text_from_json(&content).join("\n"),
        Some(DocumentKind::Drawing) => parse_drawing_content(&content).text_elements.join("\n"),
        Some(DocumentKind::Kanban) => extract_kanban_text(&content),
        _ if tldraw => extract_tldraw_text(&content),
        _ => content,
    }
}

fn extract_tldraw_text(content: &str) -> String {
    if let Some(json_start) = content.find("```json") {
        let after_start = &content[json_start + 7..];
        if let Some(json_end) = after_start.find("```") {
            let json_str = &after_start[..json_end];
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str.trim()) {
                let mut text_elements = Vec::new();
                if let Some(records) = val
                    .get("raw")
                    .and_then(|r| r.get("records"))
                    .and_then(|rec| rec.as_array())
                {
                    for record in records {
                        if let Some(props) = record.get("props") {
                            if let Some(text) = props.get("text").and_then(|t| t.as_str()) {
                                let trimmed = text.trim();
                                if !trimmed.is_empty() {
                                    text_elements.push(trimmed.to_string());
                                }
                            }
                        }
                    }
                }
                return text_elements.join("\n");
            }
        }
    }
    String::new()
}

fn extract_kanban_text(content: &str) -> String {
    let Ok(board) = basalt_kanban::parse_kanban(content) else {
        return content.to_string();
    };
    let mut lines = Vec::new();
    for lane in &board.lanes {
        if !lane.title.is_empty() {
            lines.push(lane.title.clone());
        }
        for entry in &lane.entries {
            match entry {
                basalt_kanban::LaneEntry::Card(card) => {
                    lines.push(card.title_raw.clone());
                    lines.extend(card.lines.iter().cloned());
                }
                basalt_kanban::LaneEntry::Raw(raw) => {
                    let trimmed = raw.trim();
                    if !trimmed.is_empty() {
                        lines.push(trimmed.to_string());
                    }
                }
            }
        }
    }
    if lines.is_empty() {
        content.to_string()
    } else {
        lines.join("\n")
    }
}

#[allow(clippy::too_many_arguments)]
fn prepare_local_note(
    path: &str,
    abs_path: &Path,
    title: String,
    mtime: Option<u64>,
    ctime: Option<u64>,
    size_bytes: u64,
    stamp: Option<FileStamp>,
    opened_file: Option<File>,
    wants_content: bool,
) -> Option<(PreparedNote, Option<String>)> {
    if is_canvas_path(abs_path) {
        with_file_text(abs_path, opened_file, size_bytes, |text| {
            let text = text?;
            let content = if wants_content {
                extract_text_from_json(text).join("\n")
            } else {
                String::new()
            };
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: None,
                    frontmatter: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: Some(DocumentKind::Canvas),
                    has_task: false,
                    mtime,
                    ctime,
                    stamp,
                },
                None,
            ))
        })
    } else if is_drawing_path(abs_path) && !is_md_path(abs_path) {
        // Standalone `.excalidraw` — tracked as a note (tree/graph),
        // extension-truth kind, no markdown parsing.
        with_file_text(abs_path, opened_file, size_bytes, |text| {
            let content = if wants_content {
                parse_drawing_content(text.unwrap_or(""))
                    .text_elements
                    .join("\n")
            } else {
                String::new()
            };
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: None,
                    frontmatter: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: Some(DocumentKind::Drawing),
                    has_task: false,
                    mtime,
                    ctime,
                    stamp,
                },
                None,
            ))
        })
    } else if is_pdf_path(abs_path) || is_office_doc_path(abs_path) {
        drop(opened_file);
        // ponytail: VaultDb mtimes + on-disk Tantivy index skip unchanged docs on warm boot/sync; dedicated text cache table only if non-Tantivy callers need raw text.
        let (content, skip) = document_text(abs_path, abs_path, size_bytes);
        Some((
            PreparedNote {
                path: path.to_string(),
                meta: None,
                frontmatter: None,
                title,
                content,
                tags: String::new(),
                leaf_kind: Some(DocumentKind::Markdown),
                has_task: false,
                mtime,
                ctime,
                stamp,
            },
            skip,
        ))
    } else {
        with_file_text(abs_path, opened_file, size_bytes, |text| {
            let content = text?;
            let mut encoder = FrontmatterEncoder::new(LocalStringTable::new());
            let extracted = extract_metadata_with_sink(content, &mut encoder);
            let (blob, strings) = encoder.into_parts();
            let frontmatter = extracted
                .has_frontmatter
                .then(|| LocalFrontmatter::new(strings, blob));
            let bounds = extracted.bounds;
            let markers = extracted.markers;
            let mut meta = extracted.meta;
            let kind = classify_document_with_bounds(abs_path, Some(content), bounds, markers);
            let has_task = !meta.tasks.is_empty();
            meta.leaf_kind = kind;
            let tags = if wants_content {
                meta.tags.join(" ")
            } else {
                String::new()
            };
            let indexed_content = if wants_content {
                project_body(content.to_owned(), kind, bounds, markers)
            } else {
                String::new()
            };
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: Some(meta),
                    frontmatter,
                    title,
                    content: indexed_content,
                    tags,
                    leaf_kind: kind,
                    has_task,
                    mtime,
                    ctime,
                    stamp,
                },
                None,
            ))
        })
    }
}

/// Indexable text for a PDF/Office document, plus the reason it has none.
///
/// The size gate stays here (before `fs::read`) so an over-cap document is never
/// pulled into memory; `basalt_doc_text::extract` re-checks as a second gate.
fn document_text(path: &Path, abs_path: &Path, size_bytes: u64) -> (String, Option<String>) {
    if size_bytes > basalt_doc_text::MAX_DOC_BYTES as u64 {
        return (String::new(), Some("over-cap (not read)".to_string()));
    }
    let Some(bytes) = std::fs::read(abs_path).ok() else {
        return (String::new(), Some("read failed".to_string()));
    };
    match basalt_doc_text::extract(path, &bytes) {
        basalt_doc_text::ExtractOutcome::Extracted(doc) => (doc.joined_text(), None),
        basalt_doc_text::ExtractOutcome::Skipped { reason, detail } => (
            String::new(),
            Some(format!("{} ({detail})", reason.as_str())),
        ),
        basalt_doc_text::ExtractOutcome::Unsupported => {
            (String::new(), Some("unsupported".to_string()))
        }
    }
}

fn canonical_walk_root(path: &Path) -> PathBuf {
    basalt_types::path_utils::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Convert a walked filesystem path into its canonical vault-relative identity.
fn relative_path(canonical_root: &Path, path: &Path, is_symlink: bool) -> Option<String> {
    VaultPath::from_walk_entry(canonical_root, path, is_symlink)
        .ok()
        .map(|v| v.into_inner())
}

/// Build a vault whose note and asset identities are relative to `path`.
pub fn index_directory(path: &Path) -> Vault {
    index_directory_core(
        path,
        &|_, meta| is_dataless_metadata(meta),
        DEFAULT_OPEN_FIRST,
    )
}

#[cfg(test)]
fn index_directory_with<F>(path: &Path, is_dataless: &F) -> Vault
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    index_directory_core(path, is_dataless, false)
}

fn index_directory_core<F>(path: &Path, is_dataless: &F, open_first: bool) -> Vault
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    let mut vault = Vault::new();
    let canonical_root = canonical_walk_root(path);

    let walker = WalkBuilder::new(&canonical_root).build();
    let mut note_files: Vec<String> = Vec::new();

    for entry in walker.flatten() {
        let Some(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let entry_path = entry.path();
        let is_symlink = file_type.is_symlink();
        let Ok(vault_path) = VaultPath::from_walk_entry(&canonical_root, entry_path, is_symlink)
        else {
            continue;
        };
        let path_str = vault_path.into_inner();
        if is_searchable_path(entry_path) {
            note_files.push(path_str);
        } else if let Some((meta, _)) = inspect_entry_metadata(entry_path, is_dataless) {
            // Every other file: register in the asset index.
            vault
                .asset_index
                .upsert(asset_info_for_rel_path(entry_path, path_str, &meta));
        }
    }

    // Phase 1+2: prepare and reduce in bounded chunks (ADR-0140 §53) so a
    // 25k-note cold index never holds every prepared note resident at once.
    // Preparation stays parallel within a chunk; reduce stays sequential in
    // path order, so pool ids are identical to the whole-batch reduce.
    note_files.sort_unstable();
    vault.begin_note_batch();
    for chunk in note_files.chunks(PREPARE_CHUNK_SIZE) {
        let mut prepared =
            prepare_note_batch_core(chunk, &canonical_root, is_dataless, open_first, false);
        reduce_prepared_notes(&mut vault, &mut prepared.notes);
    }
    vault.end_note_batch();
    // Assets were upserted during the walk and every note registered against
    // them (pending targets stay pending until their asset arrives), so the
    // by-note index already holds every resolvable edge: mark complete
    // instead of replaying the whole vault.
    vault.asset_index.mark_relationships_complete();

    vault
}

/// Notes prepared per chunk during a streamed batch prepare.
const PREPARE_CHUNK_SIZE: usize = 512;

/// Walk `vault_path`, re-parsing only files whose recorded second-granularity
/// mtime differs (`!=`, ADR-0140 §16) from the cached one. Paths in the cache
/// and returned mtime map are canonical vault-relative identities. Also
/// removes vanished files. Prefer [`incremental_reindex_exact`], which
/// compares `(mtime_ns, size)` and also catches same-second edits; this
/// seconds-shaped entry remains for callers holding a seconds cache.
pub fn incremental_reindex(
    vault_path: &Path,
    vault: &mut Vault,
    cached_mtimes: &HashMap<String, u64>,
) -> HashMap<String, u64> {
    incremental_reindex_core(
        vault_path,
        vault,
        cached_mtimes,
        &|_, meta| is_dataless_metadata(meta),
        DEFAULT_OPEN_FIRST,
    )
}

#[cfg(test)]
fn incremental_reindex_with<F>(
    vault_path: &Path,
    vault: &mut Vault,
    cached_mtimes: &HashMap<String, u64>,
    is_dataless: &F,
) -> HashMap<String, u64>
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    incremental_reindex_core(vault_path, vault, cached_mtimes, is_dataless, false)
}

fn incremental_reindex_core<F>(
    vault_path: &Path,
    vault: &mut Vault,
    cached_mtimes: &HashMap<String, u64>,
    is_dataless: &F,
    open_first: bool,
) -> HashMap<String, u64>
where
    F: Fn(&Path, &std::fs::Metadata) -> bool + Sync,
{
    let mut new_mtimes: HashMap<String, u64> = HashMap::new();
    let canonical_root = canonical_walk_root(vault_path);

    let mut notes_to_reindex: Vec<String> = Vec::new();
    let walker = WalkBuilder::new(&canonical_root).build();
    for entry in walker.flatten() {
        let Some(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let abs_path = entry.path();
        let Some(path_str) = relative_path(&canonical_root, abs_path, file_type.is_symlink())
        else {
            continue;
        };

        let entry_meta = inspect_entry_metadata(abs_path, is_dataless);
        let current_mtime = entry_meta
            .as_ref()
            .and_then(|(meta, _)| metadata_timestamps(meta).0)
            .unwrap_or(0);
        new_mtimes.insert(path_str.clone(), current_mtime);
        // Inequality, not `>`: an edit that moves mtime backwards (git
        // checkout, sync) is still a change.
        let stale = cached_mtimes.get(&path_str) != Some(&current_mtime);

        if is_searchable_path(abs_path) {
            if stale {
                notes_to_reindex.push(path_str);
            }
        } else if stale {
            // Non-note: register/update in asset index if modified.
            if let Some((meta, _)) = entry_meta {
                vault
                    .asset_index
                    .upsert(asset_info_for_rel_path(abs_path, path_str, &meta));
            }
        }
    }

    // Phase 1: Parallel map for modified notes (md, canvas, drawing).
    notes_to_reindex.sort_unstable();
    let mut prepared = prepare_note_batch_core(
        &notes_to_reindex,
        &canonical_root,
        is_dataless,
        open_first,
        true,
    );

    apply_incremental_updates(vault, &mut prepared.notes, &new_mtimes, cached_mtimes);

    new_mtimes
}

/// Exact-stamp sibling of [`incremental_reindex`]: walk `vault_path`,
/// re-parsing only files whose current [`FileStamp`] `(mtime_ns, size)`
/// differs from the cached stamp — same-second edits, same-nanosecond
/// size changes, and older-mtime edits all reindex. Returns the stamps
/// observed on disk for every file (notes and assets).
pub fn incremental_reindex_exact(
    vault_path: &Path,
    vault: &mut Vault,
    cached_stamps: &HashMap<String, FileStamp>,
) -> HashMap<String, FileStamp> {
    let mut new_stamps: HashMap<String, FileStamp> = HashMap::new();
    let mut notes_to_reindex: Vec<String> = Vec::new();
    let canonical_root = canonical_walk_root(vault_path);
    let is_dataless = |_: &Path, meta: &std::fs::Metadata| is_dataless_metadata(meta);
    let walker = WalkBuilder::new(&canonical_root).build();
    for entry in walker.flatten() {
        let Some(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let abs_path = entry.path();
        let Some(path_str) = relative_path(&canonical_root, abs_path, file_type.is_symlink())
        else {
            continue;
        };
        let entry_meta = inspect_entry_metadata(abs_path, &is_dataless);
        let Some((meta, _dataless)) = entry_meta.as_ref() else {
            continue;
        };
        let stamp = FileStamp::from_metadata(meta);
        new_stamps.insert(path_str.clone(), stamp);
        let stale = cached_stamps
            .get(&path_str)
            .is_none_or(|cached| stamp.is_stale_against(cached));
        if !stale {
            continue;
        }
        if is_searchable_path(abs_path) {
            notes_to_reindex.push(path_str);
        } else {
            vault
                .asset_index
                .upsert(asset_info_for_rel_path(abs_path, path_str, meta));
        }
    }

    notes_to_reindex.sort_unstable();
    let mut prepared = prepare_note_batch_core(
        &notes_to_reindex,
        &canonical_root,
        &is_dataless,
        DEFAULT_OPEN_FIRST,
        true,
    );
    apply_incremental_updates_exact(vault, &mut prepared.notes, &new_stamps);
    new_stamps
}

/// Reduce prepared notes into the vault in order: resolve each note's
/// metadata into the frontmatter pool, record its timestamps, then register
/// it. Batch bracketing stays with the caller.
pub fn reduce_prepared_notes(vault: &mut Vault, notes: &mut [PreparedNote]) {
    let mut remap_scratch = Vec::new();
    for note in &mut *notes {
        let meta = note
            .take_resolved_metadata_with_scratch(&mut vault.frontmatter_pool, &mut remap_scratch);
        if note.mtime.is_some() || note.ctime.is_some() {
            vault.set_timestamps(&note.path, note.mtime, note.ctime);
        }
        vault.add_note_metadata(&note.path, meta);
        vault.set_observed_stamp(&note.path, note.stamp);
    }
}

/// Apply prepared updates and deletions using canonical vault-relative paths.
/// Pure in-memory mutations (<1ms), does not perform any disk I/O.
///
/// Takes `&mut` notes because the reduce TAKES each note's metadata instead of
/// cloning it; callers that need the notes afterwards still read `path`/`content`.
pub fn apply_incremental_updates(
    vault: &mut Vault,
    prepared: &mut [PreparedNote],
    new_mtimes: &HashMap<String, u64>,
    cached_mtimes: &HashMap<String, u64>,
) {
    // Phase 2: Sequential deterministic reduce — leaf kind rides the
    // metadata (ADR-044).
    vault.begin_note_batch();
    reduce_prepared_notes(vault, prepared);
    vault.end_note_batch();

    for (path, mtime) in new_mtimes {
        vault.set_mtime(path, *mtime);
    }
    for cached_path in cached_mtimes.keys() {
        if !new_mtimes.contains_key(cached_path) && is_searchable_path(Path::new(cached_path)) {
            vault.remove_note(cached_path);
        }
    }

    // Membership-derived cleanup (ADR-0140 §17): stale notes are exactly
    // the vault's metadata members absent from disk — never arena strings
    // (which also hold link targets and tag nodes that were never notes, so
    // scanning them made `remove_note` bump revisions for ghosts).
    let stale_paths: Vec<String> = vault
        .note_paths()
        .into_iter()
        .filter(|p| !new_mtimes.contains_key(p))
        .collect();
    for path in stale_paths {
        vault.remove_note(&path);
    }

    // Defensive cleanup: assets not present on disk.
    let stale_assets: Vec<String> = vault
        .asset_index
        .iter()
        .filter(|asset| !new_mtimes.contains_key(asset.path.as_str()))
        .map(|asset| asset.path.to_string())
        .collect();
    for asset_path in stale_assets {
        vault.remove_asset(&asset_path);
    }
}

/// Exact-stamp form of [`apply_incremental_updates`]: reduce `prepared`,
/// refresh vault mtimes (seconds are derived from `mtime_ns` for the
/// vault's timestamp store), then drop every metadata member and asset
/// absent from `disk_stamps`. Ghosts in either direction are no-ops
/// through [`Vault::remove_note`]/[`Vault::remove_asset`].
pub fn apply_incremental_updates_exact(
    vault: &mut Vault,
    prepared: &mut [PreparedNote],
    disk_stamps: &HashMap<String, FileStamp>,
) {
    vault.begin_note_batch();
    reduce_prepared_notes(vault, prepared);
    vault.end_note_batch();

    for (path, stamp) in disk_stamps {
        vault.set_mtime(path, stamp.mtime_ns / 1_000_000_000);
        vault.set_observed_stamp(path, Some(*stamp));
    }
    let stale_paths: Vec<String> = vault
        .note_paths()
        .into_iter()
        .filter(|p| !disk_stamps.contains_key(p))
        .collect();
    for path in stale_paths {
        vault.remove_note(&path);
    }
    let stale_assets: Vec<String> = vault
        .asset_index
        .iter()
        .filter(|asset| !disk_stamps.contains_key(asset.path.as_str()))
        .map(|asset| asset.path.to_string())
        .collect();
    for asset_path in stale_assets {
        vault.remove_asset(&asset_path);
    }
}
/// Reconcile the in-memory asset index against the files on disk.
/// Warm boot hydrates notes from redb but assets were never persisted, so
/// the index starts empty — and neither the background sync nor the cold
/// indexer walks non-note files to re-add them. Every non-searchable disk
/// file missing from the index is upserted (metadata-only, no content
/// hashing) and every indexed asset whose file is gone is removed.
/// Returns `(added, removed)` vault-relative paths, both sorted.
/// Reverse references need no replay here (ADR-0140 §53): notes hydrated
/// before the assets registered their embeds as pending in the by-note
/// index, and each upsert below flushes the pending refs that resolve to
/// the asset it adds (warm boot hydrates notes before assets).
/// Pure vault mutation, no disk writes — the caller decides whether the
/// change needs a tree republish.
pub fn reconcile_assets(
    vault: &mut Vault,
    vault_root: &Path,
    disk_files: &HashSet<String>,
) -> (Vec<String>, Vec<String>) {
    // (Re)register every note's targets from metadata first. On the warm
    // boot path this is a diff-no-op (populate already registered them as
    // pending); on a vault whose asset index was replaced it restores the
    // by-note index. Either way the upserts below flush pending refs onto
    // the assets they resolve to.
    let note_refs: Vec<_> = vault
        .notes()
        .map(|(_id, path, meta)| {
            (
                path.to_string(),
                meta.embeds().to_string_vec(),
                meta.links().to_string_vec(),
            )
        })
        .collect();
    for (path, embeds, links) in &note_refs {
        vault.asset_index.register_embeds(path, embeds);
        vault.asset_index.register_links(path, links);
    }

    let mut added = Vec::new();
    for path in disk_files {
        if is_searchable_path(Path::new(path)) || vault.asset_index.get(path).is_some() {
            continue;
        }
        if let Some(info) = build_asset_info(&vault_root.join(path), vault_root) {
            vault.asset_index.upsert(info);
            added.push(path.clone());
        }
    }
    added.sort_unstable();
    let mut removed: Vec<String> = vault
        .asset_index
        .iter()
        .filter(|asset| !disk_files.contains(asset.path.as_str()))
        .map(|asset| asset.path.to_string())
        .collect();
    removed.sort_unstable();
    for path in &removed {
        vault.asset_index.remove(path);
    }
    // Every disk asset is now indexed and every pending note ref that
    // resolves to one has flushed through the by-note index during the
    // upserts above, so relationships are complete by construction — mark
    // it instead of replaying the vault. (Stale rows removed above convert
    // their notes' refs back to pending, which stays correct.)
    vault.asset_index.mark_relationships_complete();
    (added, removed)
}

/// Read-only pre-check behind the mtime-sync early return: true when every
/// non-searchable disk file is indexed and no indexed asset is stale.
pub fn assets_in_sync(vault: &Vault, disk_files: &HashSet<String>) -> bool {
    let mut asset_count = 0;
    for path in disk_files {
        if is_searchable_path(Path::new(path)) {
            continue;
        }
        if vault.asset_index.get(path).is_none() {
            return false;
        }
        asset_count += 1;
    }
    asset_count == vault.asset_index.len()
}

/// Walk `vault_root` and reconcile assets — the warm-boot repair (redb
/// persists notes only, so without this the first paint misses every
/// attachment folder until a watcher event happens to re-add them).
pub fn reconcile_assets_from_disk(
    vault: &mut Vault,
    vault_root: &Path,
) -> (Vec<String>, Vec<String>) {
    let mut disk_files = HashSet::new();
    let canonical_root = canonical_walk_root(vault_root);
    for entry in WalkBuilder::new(&canonical_root).build().flatten() {
        let Some(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        if let Some(rel) = relative_path(&canonical_root, entry.path(), file_type.is_symlink()) {
            disk_files.insert(rel);
        }
    }
    reconcile_assets(vault, &canonical_root, &disk_files)
}

/// Sync incremental note changes and deletions, keyed by canonical relative paths.
pub fn sync_incremental_updates_to_db(
    db: &crate::VaultDb,
    vault: &Vault,
    prepared: &[PreparedNote],
    new_mtimes: &HashMap<String, u64>,
    cached_mtimes: &HashMap<String, u64>,
    stamp_baseline: Option<&HashMap<String, u64>>,
) -> Result<(), crate::VaultDbError> {
    let owned: Vec<(&str, u64, FileMetadata)> = prepared
        .iter()
        .filter_map(|note| {
            let meta = vault.file_metadata(&note.path)?;
            Some((
                note.path.as_str(),
                new_mtimes.get(&note.path).copied().unwrap_or(0),
                meta,
            ))
        })
        .collect();
    let upserts: Vec<crate::db::StampedUpsert<'_>> = owned
        .iter()
        .map(|(path, mtime, meta)| (*path, *mtime, None, None, meta))
        .collect();
    let deletions: Vec<&str> = cached_mtimes
        .keys()
        .filter(|path| !new_mtimes.contains_key(*path))
        .map(String::as_str)
        .collect();
    db.apply_batch(
        vault,
        crate::db::DbBatch {
            upserts: &upserts,
            deletions: &deletions,
            stamp_baseline,
        },
    )
}

/// Exact-stamp form of [`sync_incremental_updates_to_db`]: deletions are
/// the cached stamp paths absent from disk; the persisted mtime column
/// keeps its seconds shape (derived from `mtime_ns`) so existing caches
/// stay readable.
pub fn sync_incremental_updates_to_db_exact(
    db: &crate::VaultDb,
    vault: &Vault,
    prepared: &[PreparedNote],
    disk_stamps: &HashMap<String, FileStamp>,
    cached_stamps: &HashMap<String, FileStamp>,
    stamp_baseline: Option<&HashMap<String, u64>>,
) -> Result<(), crate::VaultDbError> {
    let owned: Vec<(&str, u64, FileMetadata)> = prepared
        .iter()
        .filter_map(|note| {
            let meta = vault.file_metadata(&note.path)?;
            let mtime = disk_stamps
                .get(&note.path)
                .map_or(0, |stamp| stamp.mtime_ns / 1_000_000_000);
            Some((note.path.as_str(), mtime, meta))
        })
        .collect();
    let upserts: Vec<crate::db::StampedUpsert<'_>> = owned
        .iter()
        .map(|(path, mtime, meta)| (*path, *mtime, None, None, meta))
        .collect();
    let deletions: Vec<&str> = cached_stamps
        .keys()
        .filter(|path| !disk_stamps.contains_key(*path))
        .map(String::as_str)
        .collect();
    db.apply_batch(
        vault,
        crate::db::DbBatch {
            upserts: &upserts,
            deletions: &deletions,
            stamp_baseline,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::mtime_secs;
    use std::fs;

    fn unique_temp_dir(prefix: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let pid = std::process::id();
        std::env::temp_dir().join(format!("{}_{}_{}", prefix, pid, nanos))
    }

    #[test]
    fn test_index_directory() {
        let temp_dir = unique_temp_dir("basalt_test_dummy");
        let _ = fs::remove_dir_all(&temp_dir); // clean up before
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("a.md"), "Link to [B](b.md)").unwrap();
        fs::write(temp_dir.join("b.md"), "Link to [A](a.md)").unwrap();

        let sub_dir = temp_dir.join("sub");
        fs::create_dir(&sub_dir).unwrap();
        fs::write(sub_dir.join("c.md"), "No links here").unwrap();

        let vault = index_directory(&temp_dir);
        let id_a = vault.arena.get_id("a.md");
        let id_b = vault.arena.get_id("b.md");
        let id_c = vault.arena.get_id("sub/c.md");

        assert!(id_a.is_some(), "a.md should be in arena");
        assert!(id_b.is_some(), "b.md should be in arena");
        assert!(id_c.is_some(), "c.md should be in arena");
        assert!(vault
            .arena
            .get_id(temp_dir.join("a.md").to_str().unwrap())
            .is_none());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_index_directory_carries_frontmatter_blob() {
        let temp_dir = unique_temp_dir("basalt_test_frontmatter_index");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(
            temp_dir.join("with_fm.md"),
            "---\ntitle: Indexed\n---\nbody",
        )
        .unwrap();
        fs::write(temp_dir.join("bare.md"), "no frontmatter here").unwrap();

        let vault = index_directory(&temp_dir);
        let blob = vault
            .metadata("with_fm.md")
            .and_then(|m| m.frontmatter())
            .expect("blob for a note that has frontmatter");
        let pairs = vault.frontmatter_pairs(&blob).expect("decode indexed blob");
        assert_eq!(
            pairs[0],
            (
                "title".to_string(),
                basalt_types::TypedValue::Text {
                    value: "Indexed".into()
                }
            )
        );
        assert!(
            vault
                .metadata("bare.md")
                .expect("bare note metadata")
                .frontmatter()
                .is_none(),
            "a note without frontmatter must not get a blob"
        );

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_index_directory_populates_asset_index() {
        let temp_dir = unique_temp_dir("basalt_test_asset_idx");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("note.md"), "# Hello\n\n![[image.png]]").unwrap();
        fs::write(temp_dir.join("image.png"), b"fake png data").unwrap();
        fs::write(temp_dir.join("doc.pdf"), b"fake pdf data").unwrap();

        let vault = index_directory(&temp_dir);

        // note.md should be indexed as a note
        assert!(vault.arena.get_id("note.md").is_some());

        // doc.pdf is searchable and therefore stored under its relative identity.
        assert!(vault.arena.get_id("doc.pdf").is_some());

        // image.png should still be in asset index (not searchable)
        let assets: Vec<_> = vault.asset_index.iter().collect();
        assert!(assets.iter().any(|asset| asset.path == "image.png"));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_incremental_reindex_updates_mtime() {
        let temp_dir = unique_temp_dir("basalt_test_inc_reindex");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("a.md"), "Initial content").unwrap();
        let vault = index_directory(&temp_dir);
        let mut mtimes = HashMap::new();
        for path in vault.arena.all_strings() {
            if let Some(mtime) = mtime_secs(&temp_dir.join(path)) {
                mtimes.insert(path.to_string(), mtime);
            }
        }

        // Modify a.md
        std::thread::sleep(std::time::Duration::from_millis(50));
        fs::write(temp_dir.join("a.md"), "Updated content").unwrap();

        let mut vault_clone = vault.clone();
        let new_mtimes = incremental_reindex(&temp_dir, &mut vault_clone, &mtimes);

        // The mtime cache retains the vault-relative identity.
        assert!(new_mtimes.contains_key("a.md"));
        assert!(!new_mtimes.contains_key(temp_dir.join("a.md").to_str().unwrap()));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_incremental_reindex_exact_catches_same_second_and_older_mtime_edits() {
        let temp_dir = unique_temp_dir("basalt_test_inc_exact");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        fs::write(temp_dir.join("a.md"), "#alpha body").unwrap();

        let mut vault = index_directory(&temp_dir);
        let stamp = file_stamp(&temp_dir.join("a.md")).expect("stamp for a.md");

        // Same-second edit: same size, mtime moved within the same second
        // (fabricated cached stamp one nanosecond earlier, same second).
        fs::write(temp_dir.join("a.md"), "#beta body!").unwrap();
        let current = file_stamp(&temp_dir.join("a.md")).expect("stamp after edit");
        let mut cached = HashMap::new();
        cached.insert(
            "a.md".to_string(),
            FileStamp {
                mtime_ns: current.mtime_ns.saturating_sub(1),
                size: current.size,
            },
        );
        incremental_reindex_exact(&temp_dir, &mut vault, &cached);
        let tags: Vec<String> = vault
            .metadata("a.md")
            .expect("a.md is indexed")
            .tags()
            .iter()
            .map(|t| t.to_string())
            .collect();
        assert_eq!(tags, vec!["beta"], "same-second edit must reindex");
        assert_eq!(stamp.size, "#alpha body".len() as u64);

        // Older-mtime edit on the seconds API: cached second is one hour
        // ahead of disk (git checkout of older content). `>` missed this.
        fs::write(temp_dir.join("a.md"), "#gamma body").unwrap();
        let current_secs = mtime_secs(&temp_dir.join("a.md")).expect("mtime secs");
        let mut cached_secs = HashMap::new();
        cached_secs.insert("a.md".to_string(), current_secs + 3600);
        incremental_reindex(&temp_dir, &mut vault, &cached_secs);
        let tags: Vec<String> = vault
            .metadata("a.md")
            .expect("a.md is indexed")
            .tags()
            .iter()
            .map(|t| t.to_string())
            .collect();
        assert_eq!(tags, vec!["gamma"], "older-mtime edit must reindex");

        // Older-mtime edit on the exact API: cached stamp is in the future.
        fs::write(temp_dir.join("a.md"), "#delta body").unwrap();
        let current = file_stamp(&temp_dir.join("a.md")).expect("stamp after edit");
        let mut cached = HashMap::new();
        cached.insert(
            "a.md".to_string(),
            FileStamp {
                mtime_ns: current.mtime_ns + 1_000_000_000,
                size: current.size,
            },
        );
        incremental_reindex_exact(&temp_dir, &mut vault, &cached);
        let tags: Vec<String> = vault
            .metadata("a.md")
            .expect("a.md is indexed")
            .tags()
            .iter()
            .map(|t| t.to_string())
            .collect();
        assert_eq!(tags, vec!["delta"], "future cached stamp must reindex");

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_apply_incremental_updates_ghost_cached_paths_do_not_bump_revisions() {
        let temp_dir = unique_temp_dir("basalt_test_inc_ghost");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        fs::write(temp_dir.join("a.md"), "#alpha").unwrap();
        let mut vault = index_directory(&temp_dir);

        // A cached path that was never a vault member (watcher ghost) plus
        // the live file unchanged: applying must not bump any revision.
        let mut new_mtimes = HashMap::new();
        new_mtimes.insert(
            "a.md".to_string(),
            mtime_secs(&temp_dir.join("a.md")).expect("mtime"),
        );
        let mut cached_mtimes = new_mtimes.clone();
        cached_mtimes.insert("ghost.md".to_string(), 123);
        let revision_before = vault.graph_revision();

        let mut prepared: Vec<PreparedNote> = Vec::new();
        apply_incremental_updates(&mut vault, &mut prepared, &new_mtimes, &cached_mtimes);

        assert_eq!(vault.graph_revision(), revision_before);
        assert!(vault.metadata("a.md").is_some());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_reports_unreadable_documents_without_dropping_them() {
        // A PDF whose text cannot be read must still be indexed (search by
        // name, graph visibility) *and* reported — dropping it would make a
        // malformed file silently disappear from the vault.
        let temp_dir = unique_temp_dir("basalt_test_prepare_unreadable");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("broken.pdf"), b"%PDF-1.4 truncated").unwrap();
        fs::write(temp_dir.join("note.md"), "# keep me\n").unwrap();

        let paths = vec!["broken.pdf".to_string(), "note.md".to_string()];
        let batch = prepare_note_batch(&paths, &temp_dir);

        assert_eq!(batch.notes.len(), 2, "the PDF must stay in the batch");
        assert_eq!(batch.unreadable.len(), 1);
        assert_eq!(batch.unreadable[0].path, "broken.pdf");
        assert!(
            batch.unreadable[0].reason.contains("malformed"),
            "reason should name the failure class, got {}",
            batch.unreadable[0].reason
        );
        let pdf = batch
            .notes
            .iter()
            .find(|n| n.path == "broken.pdf")
            .expect("pdf note");
        assert!(pdf.content.is_empty());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_canvas() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_canvas");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let canvas_json =
            r#"{"nodes":[{"id":"1","type":"text","text":"Hello Canvas","x":0,"y":0}]}"#;
        fs::write(temp_dir.join("board.canvas"), canvas_json).unwrap();

        let paths = vec!["board.canvas".to_string()];
        let prepared = prepare_note_batch(&paths, &temp_dir);

        assert_eq!(prepared.notes[0].path, "board.canvas");
        assert_eq!(prepared.notes.len(), 1);
        assert_eq!(prepared.notes[0].leaf_kind, Some(DocumentKind::Canvas));
        assert!(prepared.notes[0].content.contains("Hello Canvas"));
        assert!(prepared.notes[0].meta.is_none());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_drawing() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_drawing");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let drawing_json = r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"t1","text":"Hello Drawing","isDeleted":false}],"appState":{},"files":{}}"#;
        fs::write(temp_dir.join("sketch.excalidraw"), drawing_json).unwrap();

        let paths = vec!["sketch.excalidraw".to_string()];
        let prepared = prepare_note_batch(&paths, &temp_dir);
        assert_eq!(prepared.notes[0].path, "sketch.excalidraw");
        assert_eq!(prepared.notes.len(), 1);
        assert_eq!(prepared.notes[0].leaf_kind, Some(DocumentKind::Drawing));
        assert!(prepared.notes[0].content.contains("Hello Drawing"));
        assert!(prepared.notes[0].meta.is_none());

        // Also test .excalidraw.md hybrid format
        let md_drawing = "---\nexcalidraw-plugin: parsed\ntags:\n  - sketch\n---\n\n# Excalidraw Data\n\n## Text Elements\nHello Excalidraw MD ^t1\n\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"elements\":[{\"type\":\"text\",\"text\":\"Hello Excalidraw MD\"}]}\n```\n";
        fs::write(temp_dir.join("diagram.excalidraw.md"), md_drawing).unwrap();
        let paths_md = vec!["diagram.excalidraw.md".to_string()];
        let prepared_md = prepare_note_batch(&paths_md, &temp_dir);
        assert_eq!(prepared_md.notes[0].path, "diagram.excalidraw.md");
        assert_eq!(prepared_md.notes.len(), 1);
        assert_eq!(prepared_md.notes[0].leaf_kind, Some(DocumentKind::Drawing));
        assert!(prepared_md.notes[0].content.contains("Hello Excalidraw MD"));
        // Ensure raw JSON block is NOT in searchable content
        assert!(!prepared_md.notes[0].content.contains("```json"));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_md_calendar() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_md_calendar");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let md = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:1\nDTSTART:20260926T100000\nSUMMARY:Team sync\nDESCRIPTION:Discuss roadmap\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        fs::write(temp_dir.join("team.md"), md).unwrap();
        let paths = vec!["team.md".to_string()];
        let prepared = prepare_note_batch(&paths, &temp_dir);
        assert_eq!(prepared.notes.len(), 1);
        assert_eq!(prepared.notes[0].leaf_kind, Some(DocumentKind::Calendar));
        assert!(prepared.notes[0].content.contains("Team sync"));
        assert!(prepared.notes[0].content.contains("Discuss roadmap"));
        assert!(prepared.notes[0].meta.is_some());
        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_warm_boot_reconcile_replays_asset_relationships() {
        // The exact warm-boot sequence: redb persists notes only, so the
        // hydrated vault has notes but no assets. Reconcile adds the assets —
        // without the replay every one of them audits as an orphan and the
        // destructive "Clean up" action deletes live attachments.
        let temp_dir = unique_temp_dir("basalt_test_warm_asset_relationships");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(temp_dir.join("attachments")).unwrap();
        fs::write(temp_dir.join("note.md"), "# Hello\n\n![[photo.png]]").unwrap();
        fs::write(temp_dir.join("attachments/photo.png"), b"fake png data").unwrap();

        let indexed = index_directory(&temp_dir);
        let db_dir = unique_temp_dir("basalt_test_warm_asset_relationships_db");
        fs::create_dir_all(&db_dir).unwrap();
        let db = crate::VaultDb::open_or_create(&db_dir.join("vault.redb")).unwrap();
        db.persist_vault(&indexed, &temp_dir).unwrap();
        drop(db);

        let db = crate::VaultDb::open_or_create(&db_dir.join("vault.redb")).unwrap();
        let mut restored = Vault::new();
        db.populate_vault(&mut restored).unwrap();
        assert!(
            restored.asset_index.get("attachments/photo.png").is_some(),
            "assets are persisted in redb and hydrated on warm boot"
        );
        assert!(
            restored.asset_index.relationships_rebuilt(),
            "hydrated asset rows carry their replayed relationships"
        );

        let (added, removed) = reconcile_assets_from_disk(&mut restored, &temp_dir);
        assert!(added.is_empty(), "assets already hydrated from redb");
        assert!(removed.is_empty());
        assert!(
            restored.asset_index.relationships_rebuilt(),
            "reconcile replays relationships and arms the guard"
        );
        assert_eq!(
            restored.asset_index.audit().orphan_count,
            0,
            "replayed relationships must leave no asset looking orphaned"
        );
        assert_eq!(
            restored
                .asset_index
                .get("attachments/photo.png")
                .unwrap()
                .embeds_by,
            vec!["note.md"]
        );

        fs::remove_dir_all(&temp_dir).unwrap();
        fs::remove_dir_all(&db_dir).unwrap();
    }

    #[test]
    fn test_reconcile_assets_repairs_warm_boot_loss() {
        // Warm boot persists notes only — simulate by indexing then clearing
        // the asset index, then prove the reconcile restores the tree inputs.
        let temp_dir = unique_temp_dir("basalt_test_reconcile_assets");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(temp_dir.join("attachments")).unwrap();
        fs::write(temp_dir.join("note.md"), "# Hello\n\n![[photo.png]]").unwrap();
        fs::write(temp_dir.join("attachments/photo.png"), b"fake png data").unwrap();

        let mut vault = index_directory(&temp_dir);
        assert!(vault.asset_index.get("attachments/photo.png").is_some());

        vault.asset_index = crate::AssetIndex::new();
        let mut files = std::collections::HashSet::new();
        files.insert("note.md".to_string());
        files.insert("attachments/photo.png".to_string());
        assert!(!assets_in_sync(&vault, &files));

        let (added, removed) = reconcile_assets_from_disk(&mut vault, &temp_dir);
        assert_eq!(added, vec!["attachments/photo.png".to_string()]);
        assert!(removed.is_empty());
        assert_eq!(
            vault.asset_index.audit().orphan_count,
            0,
            "reconcile must replay the note's embed onto the restored asset"
        );
        assert!(
            vault
                .asset_index
                .get("attachments/photo.png")
                .unwrap()
                .embeds_by
                .contains(&"note.md".to_string()),
            "the restored asset must name the note that embeds it"
        );

        // Tree builder consumes note_paths + asset index — both present now.
        let tree = crate::build_flat_tree(&vault, &temp_dir);
        assert!(tree.iter().any(|n| n.path == "attachments/photo.png"));
        assert!(tree
            .iter()
            .any(|n| n.path == "attachments" && n.kind == crate::NodeKind::Folder));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_is_dataless_flags_detects_sf_dataless_bit() {
        assert_eq!(SF_DATALESS, 0x4000_0000);
        assert_eq!(DATALESS_SKIP_REASON, "icloud dataless placeholder");
        assert!(is_dataless_flags(SF_DATALESS));
        assert!(is_dataless_flags(SF_DATALESS | 0x0000_8002));
        assert!(is_dataless_flags(u32::MAX));
        assert!(!is_dataless_flags(0));
        assert!(!is_dataless_flags(0x2000_0000));
        assert!(!is_dataless_flags(0x8000_0000));
        assert!(!is_dataless_flags(!SF_DATALESS));
    }

    #[test]
    fn test_is_dataless_metadata_false_for_regular_local_file() {
        let temp_dir = unique_temp_dir("basalt_test_dataless_meta");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let file = temp_dir.join("local.md");
        fs::write(&file, "# Local").unwrap();

        let meta = fs::symlink_metadata(&file).unwrap();
        assert!(!is_dataless_metadata(&meta));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn test_macos_st_flags_local_file_not_dataless() {
        use std::os::darwin::fs::MetadataExt;

        let temp_dir = unique_temp_dir("basalt_test_macos_dataless_meta");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let file = temp_dir.join("local.md");
        fs::write(&file, "# Local").unwrap();

        let meta = fs::symlink_metadata(&file).unwrap();
        assert_eq!(meta.st_flags() & SF_DATALESS, 0);
        assert!(!is_dataless_metadata(&meta));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_build_asset_info_dataless_preserves_lightweight_entry_without_reading() {
        let temp_dir = unique_temp_dir("basalt_test_asset_dataless");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(temp_dir.join("attachments")).unwrap();
        let photo = temp_dir.join("attachments/photo.png");
        let payload = b"fake png payload";
        fs::write(&photo, payload).unwrap();

        let info = build_asset_info_with(&photo, &temp_dir, &|_, _| true)
            .expect("dataless asset must still produce AssetInfo");
        assert_eq!(info.path, "attachments/photo.png");
        assert_eq!(info.file_name(), "photo.png");
        assert_eq!(info.file_type, basalt_types::FileType::Image);
        assert_eq!(info.mime_type, "image/png");
        assert_eq!(info.size_bytes, payload.len() as u64);
        assert!(info.content_hash.is_none());
        assert!(info.width.is_none());
        assert!(info.height.is_none());
        assert!(info.embeds_by.is_empty());
        assert!(info.linked_by.is_empty());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = temp_dir.join("attachments/locked.png");
            fs::write(&locked, payload).unwrap();
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
            let locked_info = build_asset_info_with(&locked, &temp_dir, &|_, _| true)
                .expect("dataless guard must inspect metadata without opening file");
            assert_eq!(locked_info.path, "attachments/locked.png");
            assert_eq!(locked_info.size_bytes, payload.len() as u64);
            assert!(locked_info.content_hash.is_none());
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o644)).unwrap();
        }

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn test_build_asset_info_inspects_symlink_metadata_before_following() {
        let temp_dir = unique_temp_dir("basalt_test_asset_symlink_dataless");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let dangling = temp_dir.join("broken.png");
        std::os::unix::fs::symlink(temp_dir.join("nonexistent_target.png"), &dangling).unwrap();

        // When symlink_metadata itself is flagged dataless, we must not follow
        // the symlink or drop the placeholder entry.
        let dataless_info = build_asset_info_with(&dangling, &temp_dir, &|_, _| true)
            .expect("dataless symlink metadata should preserve lightweight AssetInfo");
        assert_eq!(dataless_info.path, "broken.png");
        assert!(dataless_info.content_hash.is_none());

        // When not flagged dataless, symlinks still resolve target metadata (None if dangling).
        assert!(build_asset_info_with(&dangling, &temp_dir, &|_, _| false).is_none());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_skips_read_and_preserves_dataless_placeholders() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_dataless");
        let _ = fs::remove_dir_all(&temp_dir);
        for sub in ["notes", "boards", "drawings", "cal", "docs"] {
            fs::create_dir_all(temp_dir.join(sub)).unwrap();
        }

        fs::write(
            temp_dir.join("notes/evicted.md"),
            "---\ntags: [secret]\n---\n# Secret [[other]]",
        )
        .unwrap();
        fs::write(
            temp_dir.join("boards/evicted.canvas"),
            r#"{"nodes":[{"id":"1","type":"text","text":"Hidden Canvas Text","x":0,"y":0}]}"#,
        )
        .unwrap();
        fs::write(
            temp_dir.join("drawings/evicted.excalidraw"),
            r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"t1","text":"Hidden Drawing Text","isDeleted":false}],"appState":{},"files":{}}"#,
        )
        .unwrap();
        fs::write(
            temp_dir.join("drawings/evicted.excalidraw.md"),
            "---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n",
        )
        .unwrap();
        fs::write(
            temp_dir.join("boards/evicted.kanban.md"),
            "---\nkanban-plugin: board\n---\n## To Do\n",
        )
        .unwrap();
        fs::write(
            temp_dir.join("cal/evicted.calendar.md"),
            "---\ncalendar-plugin: calendar\n---\n",
        )
        .unwrap();
        fs::write(temp_dir.join("docs/evicted.pdf"), b"%PDF-1.4").unwrap();
        fs::write(temp_dir.join("docs/evicted.docx"), b"fake docx").unwrap();
        // Invalid UTF-8 bytes prove `read_to_string` is never invoked when flagged dataless
        // (normal prepare_one drops non-UTF-8 `.md` and `.canvas` files).
        fs::write(
            temp_dir.join("notes/binary_evicted.md"),
            [0xff_u8, 0xfe, 0x00, 0x01],
        )
        .unwrap();
        fs::write(
            temp_dir.join("boards/binary_evicted.canvas"),
            [0xff_u8, 0xfe],
        )
        .unwrap();

        let paths = vec![
            "notes/evicted.md".to_string(),
            "boards/evicted.canvas".to_string(),
            "drawings/evicted.excalidraw".to_string(),
            "drawings/evicted.excalidraw.md".to_string(),
            "boards/evicted.kanban.md".to_string(),
            "cal/evicted.calendar.md".to_string(),
            "docs/evicted.pdf".to_string(),
            "docs/evicted.docx".to_string(),
            "notes/binary_evicted.md".to_string(),
            "boards/binary_evicted.canvas".to_string(),
        ];

        let batch = prepare_note_batch_with(&paths, &temp_dir, &|_, _| true);
        assert_eq!(batch.notes.len(), paths.len(), "no placeholder dropped");
        assert_eq!(batch.unreadable.len(), paths.len());
        for doc in &batch.unreadable {
            assert_eq!(doc.reason, DATALESS_SKIP_REASON);
        }

        for note in &batch.notes {
            assert!(note.meta.is_none(), "dataless note must not parse metadata");
            assert!(note.frontmatter.is_none());
            assert!(note.content.is_empty(), "content must not be read");
            assert!(note.tags.is_empty());
            assert!(note.mtime.is_some(), "mtime comes from symlink_metadata");
        }

        let by_path = |p: &str| batch.notes.iter().find(|n| n.path == p).unwrap();
        assert_eq!(by_path("notes/evicted.md").title, "evicted");
        // A dataless `.md` cannot be content-classified: its kind stays pending
        // instead of guessing markdown/drawing from the filename (ADR-044 §2.3).
        assert_eq!(by_path("notes/evicted.md").leaf_kind, None);
        assert_eq!(by_path("boards/evicted.canvas").title, "evicted");
        assert_eq!(
            by_path("boards/evicted.canvas").leaf_kind,
            Some(DocumentKind::Canvas)
        );
        assert_eq!(by_path("drawings/evicted.excalidraw").title, "evicted");
        assert_eq!(
            by_path("drawings/evicted.excalidraw").leaf_kind,
            Some(DocumentKind::Drawing)
        );
        assert_eq!(by_path("drawings/evicted.excalidraw.md").title, "evicted");
        assert_eq!(by_path("drawings/evicted.excalidraw.md").leaf_kind, None);
        assert_eq!(by_path("boards/evicted.kanban.md").leaf_kind, None);
        assert_eq!(by_path("cal/evicted.calendar.md").leaf_kind, None);
        assert_eq!(
            by_path("docs/evicted.pdf").leaf_kind,
            Some(DocumentKind::Markdown)
        );
        assert_eq!(
            by_path("docs/evicted.docx").leaf_kind,
            Some(DocumentKind::Markdown)
        );

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn test_prepare_one_dataless_never_opens_unreadable_file() {
        use std::os::unix::fs::PermissionsExt;

        let temp_dir = unique_temp_dir("basalt_test_prepare_one_dataless_no_open");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let locked = temp_dir.join("locked.md");
        fs::write(&locked, "# Hidden").unwrap();
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();

        let (note, unreadable) =
            prepare_one_with("locked.md", &temp_dir, &|_, _| true, false, true);
        let note = note.expect("dataless placeholder must preserve entry without opening");
        assert_eq!(note.path, "locked.md");
        assert_eq!(note.title, "locked");
        assert_eq!(note.leaf_kind, None);
        assert!(note.content.is_empty());
        assert!(note.meta.is_none());
        let unreadable = unreadable.expect("dataless skip reason recorded");
        assert_eq!(unreadable.path, "locked.md");
        assert_eq!(unreadable.reason, DATALESS_SKIP_REASON);

        // When non-dataless and the OS forbids reading (non-root), prepare_one fails to open.
        if fs::File::open(&locked).is_err() {
            let (non_dataless_note, non_dataless_unreadable) =
                prepare_one_with("locked.md", &temp_dir, &|_, _| false, false, true);
            assert!(non_dataless_note.is_none());
            assert!(non_dataless_unreadable.is_none());
        }

        fs::set_permissions(&locked, fs::Permissions::from_mode(0o644)).unwrap();
        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_index_directory_preserves_evicted_notes_and_assets_in_vault_and_tree() {
        let temp_dir = unique_temp_dir("basalt_test_index_dir_dataless");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(temp_dir.join("attachments")).unwrap();

        fs::write(
            temp_dir.join("local.md"),
            "# Local\n#kept [[evicted]]\n![[evicted_photo.png]]",
        )
        .unwrap();
        fs::write(
            temp_dir.join("evicted.md"),
            "# Should Not Be Read #secret\n[[hidden_link]]",
        )
        .unwrap();
        fs::write(
            temp_dir.join("evicted.canvas"),
            r#"{"nodes":[{"id":"1","type":"text","text":"Hidden Canvas","x":0,"y":0}]}"#,
        )
        .unwrap();
        fs::write(temp_dir.join("evicted.pdf"), b"%PDF-1.4 truncated").unwrap();
        let evicted_photo = b"evicted image bytes";
        fs::write(
            temp_dir.join("attachments/evicted_photo.png"),
            evicted_photo,
        )
        .unwrap();
        fs::write(temp_dir.join("attachments/local.png"), b"local image bytes").unwrap();

        let detector = |path: &Path, _meta: &std::fs::Metadata| {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| name.contains("evicted"))
        };
        let vault = index_directory_with(&temp_dir, &detector);

        let local_meta = vault.metadata("local.md").expect("local.md metadata");
        assert!(local_meta.tags().iter().any(|t| t == "kept"));

        let note_paths = vault.note_paths();
        for expected in ["local.md", "evicted.md", "evicted.canvas", "evicted.pdf"] {
            assert!(
                note_paths.iter().any(|p| p == expected),
                "evicted note {expected} must remain in vault note_paths"
            );
        }

        let evicted_md = vault.metadata("evicted.md").expect("evicted.md metadata");
        assert_eq!(evicted_md.leaf_kind(), None);
        assert!(
            evicted_md.tags().is_empty(),
            "evicted note body must not be read for tags"
        );
        assert!(
            evicted_md.links().is_empty(),
            "evicted note body must not be read for links"
        );
        assert!(vault.get_mtime("evicted.md").is_some());

        let evicted_canvas = vault
            .metadata("evicted.canvas")
            .expect("evicted.canvas metadata");
        assert_eq!(evicted_canvas.leaf_kind(), Some(DocumentKind::Canvas));

        let evicted_asset = vault
            .asset_index
            .get("attachments/evicted_photo.png")
            .expect("evicted asset must remain in asset_index");
        assert_eq!(evicted_asset.size_bytes, evicted_photo.len() as u64);
        assert!(evicted_asset.content_hash.is_none());
        assert_eq!(evicted_asset.embeds_by, vec!["local.md"]);

        let tree = crate::build_flat_tree(&vault, &temp_dir);
        for expected in [
            "local.md",
            "evicted.md",
            "evicted.canvas",
            "evicted.pdf",
            "attachments/evicted_photo.png",
            "attachments/local.png",
        ] {
            assert!(
                tree.iter().any(|n| n.path == expected),
                "tree must still include {expected}"
            );
        }

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_incremental_reindex_preserves_evicted_files_without_reading() {
        let temp_dir = unique_temp_dir("basalt_test_inc_reindex_dataless");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(temp_dir.join("attachments")).unwrap();
        fs::write(temp_dir.join("local.md"), "# Local\n#kept").unwrap();

        let detector = |path: &Path, _meta: &std::fs::Metadata| {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| name.contains("evicted"))
        };
        let mut vault = index_directory_with(&temp_dir, &detector);
        let mut cached_mtimes = HashMap::new();
        if let Some(mtime) = mtime_secs(&temp_dir.join("local.md")) {
            cached_mtimes.insert("local.md".to_string(), mtime);
        }

        fs::write(temp_dir.join("evicted_new.md"), "# New\n#unread_tag").unwrap();
        let asset_bytes = b"evicted png payload";
        fs::write(temp_dir.join("attachments/evicted_new.png"), asset_bytes).unwrap();

        let new_mtimes = incremental_reindex_with(&temp_dir, &mut vault, &cached_mtimes, &detector);

        assert!(new_mtimes.contains_key("local.md"));
        assert!(new_mtimes.contains_key("evicted_new.md"));
        assert!(new_mtimes.contains_key("attachments/evicted_new.png"));

        let evicted_meta = vault
            .metadata("evicted_new.md")
            .expect("evicted_new.md must be added as placeholder");
        assert_eq!(evicted_meta.leaf_kind(), None);
        assert!(
            evicted_meta.tags().is_empty(),
            "evicted_new.md must not be read during incremental reindex"
        );

        let asset = vault
            .asset_index
            .get("attachments/evicted_new.png")
            .expect("evicted_new.png must be indexed");
        assert!(asset.content_hash.is_none());
        assert_eq!(asset.size_bytes, asset_bytes.len() as u64);

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_project_body_tldraw_markers_match_legacy_rescan() {
        let tldraw_json =
            "```json\n{\"raw\":{\"records\":[{\"props\":{\"text\":\"Hello tldraw\"}}]}}\n```\n";
        let with_frontmatter = format!("---\ntldraw-file: true\ntitle: x\n---\n\n{tldraw_json}");
        let (body, kind) = search_projection(Path::new("note.md"), with_frontmatter);
        assert_eq!(kind, Some(DocumentKind::Markdown));
        assert_eq!(body, "Hello tldraw");

        let malformed_frontmatter =
            format!("---\ntldraw-file: true\nbad: [unclosed\n---\n\n{tldraw_json}");
        let (body, kind) = search_projection(Path::new("note.md"), malformed_frontmatter);
        assert_eq!(kind, Some(DocumentKind::Markdown));
        assert_eq!(body, "Hello tldraw");

        let no_frontmatter_json = format!("STICKY\ntldraw-file: true\n{tldraw_json}");
        let (body, _) = search_projection(Path::new("note.md"), no_frontmatter_json);
        assert_eq!(body, "Hello tldraw");

        let raw_start = format!("START_OF_TLDRAW_DATA\n{tldraw_json}");
        let (body, _) = search_projection(Path::new("note.md"), raw_start);
        assert_eq!(body, "Hello tldraw");

        let plain_with_extra_blank = "---\ntitle: x\n---\n\nnot tldraw JSON".to_string();
        let (body, _) = search_projection(Path::new("note.md"), plain_with_extra_blank.clone());
        assert_eq!(body, plain_with_extra_blank);
    }
}
