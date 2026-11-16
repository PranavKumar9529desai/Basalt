#![cfg(not(target_arch = "wasm32"))]

use crate::asset_index::{infer_file_type, infer_mime_type};
use crate::vault::Vault;
use basalt_canvas::extract_text_from_json;
use basalt_drawing::parse_drawing_content;
use basalt_parser::extract_metadata_with_frontmatter;
use basalt_types::{
    encode_typed_pairs, is_canvas_path, is_drawing_path, is_md_path, is_office_doc_path,
    is_pdf_path, is_searchable_path, mtime_secs, stem_of, AssetInfo, DocumentKind, FileMetadata,
    FrontmatterPool, TypedValue, VaultPath,
};
use ignore::WalkBuilder;
use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::leaf::classify_document;

/// Build an `AssetInfo` from a filesystem entry without synchronous content hashing.
/// Content hashing is deferred to avoid cold indexing I/O stalls on large media files.
pub fn build_asset_info(abs_path: &Path, vault_root: &Path) -> Option<AssetInfo> {
    let meta = abs_path.metadata().ok()?;
    let path = VaultPath::from_fs_path(vault_root, abs_path)
        .ok()?
        .into_inner();
    let file_name = abs_path.file_name().and_then(|n| n.to_str())?.to_string();

    Some(AssetInfo {
        path,
        file_name,
        file_type: infer_file_type(&abs_path.to_string_lossy()),
        mime_type: infer_mime_type(&abs_path.to_string_lossy()).to_string(),
        size_bytes: meta.len(),
        content_hash: String::new(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    })
}

/// One prepared note from a batch: parallel disk-read content + zero-AST
/// metadata extraction, ready for vault/search ingestion. Canvas and drawing
/// files carry `meta: None` (no markdown parsing; empty content/tags) and a
/// deterministic leaf kind; markdown files carry their content-classified
/// kind (ADR-044).
pub struct PreparedNote {
    pub path: String,
    pub meta: Option<FileMetadata>,
    /// Frontmatter `(key, TypedValue)` pairs from the SAME parse that produced
    /// `meta` — interning into the vault pool happens in note order on the
    /// serial phase (pool ids are insertion-ordered).
    pub frontmatter: Option<Vec<(String, TypedValue)>>,
    pub title: String,
    pub content: String,
    pub tags: String,
    pub leaf_kind: Option<DocumentKind>,
    pub mtime: Option<u64>,
    pub ctime: Option<u64>,
}

impl PreparedNote {
    /// Resolved metadata with the indexed `leaf_kind` injected and the
    /// frontmatter pairs interned into `pool`. TAKES `meta`: the reduce phase
    /// owns the note, so cloning it per note was pure waste.
    ///
    /// `pool` is required, not optional, because interning MUST happen in
    /// note order (pool ids are insertion-ordered), which is why this is a
    /// single shared helper rather than four copies.
    pub fn take_resolved_metadata(&mut self, pool: &mut FrontmatterPool) -> FileMetadata {
        let mut meta = self.meta.take().unwrap_or_default();
        meta.leaf_kind = self.leaf_kind;
        if let Some(pairs) = &self.frontmatter {
            meta.frontmatter = Some(encode_typed_pairs(pairs, pool));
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
    /// PDF/Office documents whose *text* could not be read — each one is still
    /// present in `notes` with an empty body, so it stays searchable by name and
    /// visible in the graph. Markdown-family files that are simply not text are
    /// not listed: that is a normal skip, not a failure to report.
    pub unreadable: Vec<UnreadableDoc>,
}

/// Parallel disk-read + metadata/tag extraction for relative note paths
/// (markdown, canvas, drawing, and PDF). Paths are joined to `vault_root` only
/// for filesystem access and retained as canonical forward-slash identities.
///
/// Unreadable paths are skipped. A recognised PDF/Office document is never
/// dropped, though: it is still indexed (empty body) and *additionally*
/// reported — one `[index] skipped …` line per document on stderr (this
/// codebase's convention for non-fatal per-file failures, see `basalt-search`)
/// plus an entry in [`PreparedBatch::unreadable`]. Losing the file from search
/// and the graph would be a worse outcome than missing its text.
pub fn prepare_note_batch(paths: &[String], vault_root: &Path) -> PreparedBatch {
    let prepared: Vec<(Option<PreparedNote>, Option<UnreadableDoc>)> = paths
        .par_iter()
        .map(|path| prepare_one(path, vault_root))
        .collect();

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

/// Read and parse one path. The second value is `Some` only for a
/// recognised document type that yielded no text.
fn prepare_one(path: &str, vault_root: &Path) -> (Option<PreparedNote>, Option<UnreadableDoc>) {
    // The inner closure keeps the original control flow: `None` is a silent skip
    // (a file that is simply not text). A recognised document always produces a
    // note — dropping it from the index because its *text* was unreadable would
    // lose the file from search and the graph — with an optional skip reason
    // carried alongside.
    let body = || -> Option<(PreparedNote, Option<String>)> {
        let title = stem_of(path).unwrap_or(path).to_string();
        let abs_path = vault_root.join(path);
        let path_ref = abs_path.as_path();
        let (mtime, ctime) = crate::tree::path_timestamps(path_ref);
        if is_canvas_path(path_ref) {
            let content = std::fs::read_to_string(&abs_path).ok()?;
            let extracted = extract_text_from_json(&content);
            let content = extracted.join("\n");
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: None,
                    frontmatter: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: Some(DocumentKind::Canvas),
                    mtime,
                    ctime,
                },
                None,
            ))
        } else if is_drawing_path(path_ref) && !is_md_path(path_ref) {
            // Standalone `.excalidraw` — tracked as a note (tree/graph),
            // extension-truth kind, no markdown parsing.
            let content = std::fs::read_to_string(&abs_path).ok().unwrap_or_default();
            let payload = parse_drawing_content(&content);
            let content = payload.text_elements.join("\n");
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: None,
                    frontmatter: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: Some(DocumentKind::Drawing),
                    mtime,
                    ctime,
                },
                None,
            ))
        } else if is_pdf_path(path_ref) || is_office_doc_path(path_ref) {
            // ponytail: VaultDb mtimes + on-disk Tantivy index skip unchanged docs on warm boot/sync; dedicated text cache table only if non-Tantivy callers need raw text.
            let (content, skip) = document_text(path_ref, &abs_path);
            Some((
                PreparedNote {
                    path: path.to_string(),
                    meta: None,
                    frontmatter: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: Some(DocumentKind::Markdown),
                    mtime,
                    ctime,
                },
                skip,
            ))
        } else {
            let content = std::fs::read_to_string(&abs_path).ok()?;
            let (mut meta, frontmatter) = extract_metadata_with_frontmatter(&content);
            let kind = classify_document(path_ref, Some(&content));
            meta.leaf_kind = kind;
            let tags = meta.tags.join(" ");
            let indexed_content = if kind == Some(DocumentKind::Drawing) {
                parse_drawing_content(&content).text_elements.join("\n")
            } else {
                content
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
                    mtime,
                    ctime,
                },
                None,
            ))
        }
    };

    match body() {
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

/// Indexable text for a PDF/Office document, plus the reason it has none.
///
/// The size gate stays here (before `fs::read`) so an over-cap document is never
/// pulled into memory; `basalt_doc_text::extract` re-checks as a second gate.
fn document_text(path: &Path, abs_path: &Path) -> (String, Option<String>) {
    let within_cap = std::fs::metadata(abs_path)
        .map(|m| m.len() <= basalt_doc_text::MAX_DOC_BYTES as u64)
        .unwrap_or(false);
    if !within_cap {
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

/// Convert a walked filesystem path into its canonical vault-relative identity.
fn relative_path(path: &Path, vault_root: &Path) -> Option<String> {
    VaultPath::from_fs_path(vault_root, path)
        .ok()
        .map(|v| v.into_inner())
}

/// Build a vault whose note and asset identities are relative to `path`.
pub fn index_directory(path: &Path) -> Vault {
    let mut vault = Vault::new();

    let walker = WalkBuilder::new(path).build();
    let mut note_files: Vec<String> = Vec::new();

    for entry in walker.flatten() {
        if entry.file_type().is_some_and(|ft| ft.is_file()) {
            let entry_path = entry.path();
            if let Some(path_str) = relative_path(entry_path, path) {
                if is_searchable_path(entry_path) {
                    note_files.push(path_str);
                } else if let Some(info) = build_asset_info(entry_path, path) {
                    // Every other file: register in the asset index.
                    vault.asset_index.upsert(info);
                }
            }
        }
    }

    // Phase 1: Parallel map (Rayon) across pre-sorted relative note paths.
    note_files.sort_unstable();
    let prepared = prepare_note_batch(&note_files, path);

    // Phase 2: Sequential deterministic reduce into vault arena & graph —
    // the leaf kind rides the metadata (ADR-044).
    vault.begin_note_batch();
    for mut note in prepared.notes {
        let meta = note.take_resolved_metadata(&mut vault.frontmatter_pool);
        if note.mtime.is_some() || note.ctime.is_some() {
            vault.set_timestamps(&note.path, note.mtime, note.ctime);
        }
        vault.add_note_metadata(&note.path, meta);
    }
    vault.end_note_batch();
    // Assets and notes are both indexed now, but relationships were resolved
    // incrementally; one replay marks the index safe for destructive cleanup.
    vault.rebuild_asset_relationships();

    vault
}

/// Walk `vault_path`, re-parsing only files whose mtime is newer than the
/// recorded value in `cached_mtimes`. Paths in the cache and returned mtime
/// map are canonical vault-relative identities. Also removes vanished files.
pub fn incremental_reindex(
    vault_path: &Path,
    vault: &mut Vault,
    cached_mtimes: &HashMap<String, u64>,
) -> HashMap<String, u64> {
    let mut new_mtimes: HashMap<String, u64> = HashMap::new();

    let mut notes_to_reindex: Vec<String> = Vec::new();
    let walker = WalkBuilder::new(vault_path).build();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let abs_path = entry.path();
        let Some(path_str) = relative_path(abs_path, vault_path) else {
            continue;
        };

        let current_mtime = mtime_secs(abs_path).unwrap_or(0);
        let cached_mtime = cached_mtimes.get(&path_str).copied().unwrap_or(0);
        new_mtimes.insert(path_str.clone(), current_mtime);

        if is_searchable_path(abs_path) {
            if current_mtime > cached_mtime {
                notes_to_reindex.push(path_str);
            }
        } else if current_mtime > cached_mtime {
            // Non-note: register/update in asset index if modified.
            if let Some(info) = build_asset_info(abs_path, vault_path) {
                vault.asset_index.upsert(info);
            }
        }
    }

    // Phase 1: Parallel map for modified notes (md, canvas, drawing).
    notes_to_reindex.sort_unstable();
    let mut prepared = prepare_note_batch(&notes_to_reindex, vault_path);

    apply_incremental_updates(vault, &mut prepared.notes, &new_mtimes, cached_mtimes);

    new_mtimes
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
    for note in prepared {
        let meta = note.take_resolved_metadata(&mut vault.frontmatter_pool);
        if note.mtime.is_some() || note.ctime.is_some() {
            vault.set_timestamps(&note.path, note.mtime, note.ctime);
        }
        vault.add_note_metadata(&note.path, meta);
    }
    vault.end_note_batch();

    for (path, mtime) in new_mtimes {
        vault.set_mtime(path, *mtime);
    }
    for cached_path in cached_mtimes.keys() {
        if !new_mtimes.contains_key(cached_path) && is_searchable_path(Path::new(cached_path)) {
            vault.remove_note(cached_path);
        }
    }

    // Defensive cleanup: if graph/arena contains any searchable path not present
    // on disk, remove it even when it's missing from cached_mtimes.
    let stale_paths: Vec<String> = vault
        .arena
        .all_strings()
        .filter(|p| is_searchable_path(Path::new(p)))
        .filter(|p| !new_mtimes.contains_key(*p))
        .cloned()
        .collect();
    for path in stale_paths {
        vault.remove_note(&path);
    }

    // Defensive cleanup: assets not present on disk.
    let stale_assets: Vec<String> = vault
        .asset_index
        .iter()
        .filter(|asset| !new_mtimes.contains_key(&asset.path))
        .map(|asset| asset.path.clone())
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
/// Also replays asset relationships from note metadata: the rows it adds have
/// no reverse references otherwise (warm boot hydrates notes before assets),
/// and every asset would audit as an orphan.
/// Pure vault mutation, no disk writes — the caller decides whether the
/// change needs a tree republish.
pub fn reconcile_assets(
    vault: &mut Vault,
    vault_root: &Path,
    disk_files: &HashSet<String>,
) -> (Vec<String>, Vec<String>) {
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
        .filter(|asset| !disk_files.contains(&asset.path))
        .map(|asset| asset.path.clone())
        .collect();
    removed.sort_unstable();
    for path in &removed {
        vault.asset_index.remove(path);
    }
    // `reconcile_assets` mutates the asset rows, so their reverse references
    // must be re-derived here. Keeping this step inside the function that owns
    // the rows is what stops a caller forgetting it and reporting every asset
    // as an orphan.
    vault.rebuild_asset_relationships();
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
    for entry in WalkBuilder::new(vault_root).build().flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        if let Some(rel) = relative_path(entry.path(), vault_root) {
            disk_files.insert(rel);
        }
    }
    reconcile_assets(vault, vault_root, &disk_files)
}

 /// Sync incremental note changes and deletions, keyed by canonical relative paths.
pub fn sync_incremental_updates_to_db(
    db: &crate::VaultDb,
    vault: &Vault,
    prepared: &[PreparedNote],
    new_mtimes: &HashMap<String, u64>,
    cached_mtimes: &HashMap<String, u64>,
) -> Result<(), crate::VaultDbError> {
    let upserts: Vec<(&str, u64, &FileMetadata)> = prepared
        .iter()
        .filter_map(|note| {
            let meta = vault.metadata(&note.path)?;
            Some((
                note.path.as_str(),
                new_mtimes.get(&note.path).copied().unwrap_or(0),
                meta,
            ))
        })
        .collect();
    let deletions: Vec<&str> = cached_mtimes
        .keys()
        .filter(|path| !new_mtimes.contains_key(*path))
        .map(String::as_str)
        .collect();
    db.apply_batch_changes(&upserts, &deletions, Some(vault.frontmatter_pool()))
}

#[cfg(test)]
mod tests {
    use super::*;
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
            .and_then(|m| m.frontmatter.clone())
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
                .frontmatter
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
            restored.asset_index.get("attachments/photo.png").is_none(),
            "assets are not persisted in redb"
        );
        assert!(
            !restored.asset_index.relationships_rebuilt(),
            "hydration alone must not arm the cleanup guard"
        );

        let (added, removed) = reconcile_assets_from_disk(&mut restored, &temp_dir);
        assert_eq!(added, vec!["attachments/photo.png".to_string()]);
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
}
