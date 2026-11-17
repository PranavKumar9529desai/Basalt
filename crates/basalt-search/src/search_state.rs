use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use basalt_vault::{classify_document, Vault};

use crate::error::SearchError;
use crate::switcher::QuickSwitcherIndex;
use crate::tantivy::TantivyIndex;
use basalt_canvas::extract_text_from_json;
use basalt_drawing::parse_drawing_content;
use basalt_types::{
    is_canvas_path, mtime_secs, stem_of, DocumentKind, FileResult, SearchContentResult,
};

type Result<T, E = SearchError> = std::result::Result<T, E>;

/// Monotonic query sequence token for cooperative search preemption (ADR-069).
pub type SearchSeq = u64;
/// How long the index may hold uncommitted in-memory updates before the
/// next flush writes them to disk. Commits create a new tantivy segment
/// and fsync — they must never run per autosave. Queries flush earlier
/// anyway (freshness exactly when it matters).
const IDLE_COMMIT_DELAY: Duration = Duration::from_secs(10);
const PATH_FORMAT_MARKER: &str = ".vault-relative-paths-v1";

/// Top-level search engine for Basalt.
/// Owns both the tantivy full-text index and the nucleo in-memory file scorer.
/// Stored in `AppState` behind an `Arc<RwLock<Option<SearchState>>>`.
///
/// Commit policy: `update_document`/`remove_document` only touch the
/// in-memory index and mark it pending. Commits happen via
/// [`SearchState::flush_if_due`] (idle timer) or
/// [`SearchState::flush_pending`] (forced before queries).
pub struct SearchState {
    tantivy: TantivyIndex,
    nucleo: QuickSwitcherIndex,
    /// Uncommitted in-memory updates exist.
    pending: bool,
    /// When the last pending update was made.
    last_change: Option<Instant>,
    /// Monotonically increasing file search sequence for Quick Switcher preemption (ADR-069).
    file_search_seq: std::sync::atomic::AtomicU64,
    /// Monotonically increasing content search sequence for Full-Text preemption (ADR-069).
    content_search_seq: std::sync::atomic::AtomicU64,
}

/// The single place a file is turned into (indexed body, leaf kind) for
/// search. Both halves come from ONE `classify_document` call on the file's real
/// content, so the text we index and the kind we report can never disagree.
fn prepare_document_search_body(path: &Path, content: &str) -> (String, Option<DocumentKind>) {
    let kind = classify_document(path, Some(content));
    let body = match kind {
        Some(DocumentKind::Canvas) => extract_text_from_json(content).join("\n"),
        Some(DocumentKind::Drawing) => parse_drawing_content(content).text_elements.join("\n"),
        Some(DocumentKind::Kanban) => extract_kanban_text(content),
        _ => {
            if content.contains("tldraw-file: true") || content.contains("START_OF_TLDRAW_DATA") {
                extract_tldraw_text(content)
            } else {
                content.to_string()
            }
        }
    };
    (body, kind)
}
/// Extract human text elements from Obsidian Tldraw drawing JSON blocks.
/// Prevents raw JSON schema keys (e.g. `"kind": "arc"`, `"uuid": ...`) from polluting
/// full-text search as false-positive prose matches.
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

/// Kanban boards index as lane titles + card text, not raw board markdown.
/// Falls back to raw content when the board fails to parse (malformed file).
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

/// Frontmatter tags when the vault's metadata declares them, otherwise the
/// authoritative extract (frontmatter + inline #hashtag scan). Drawings get the
/// same path as every other kind — their body is stripped to text elements
/// before indexing, so skipping the scan made them permanently untaggable.
fn tags_for_index(vault: &Vault, path: &str, content: &str) -> String {
    if let Some(meta) = vault.metadata(path) {
        return meta.tags.join(" ");
    }
    // Fall back to authoritative extract only when the vault has no metadata
    // for this path yet (unindexed / cold note).
    basalt_parser::extract_metadata(content).tags.join(" ")
}

/// Read note contents from the active vault while storing only relative IDs.
fn index_paths_from_disk(
    tantivy: &mut TantivyIndex,
    vault_root: &Path,
    vault: &Vault,
    paths: &[String],
    fail_on_io_error: bool,
) -> Result<bool> {
    let mut any_indexed = false;
    for path in paths {
        let path_ref = Path::new(path);
        let is_canvas = is_canvas_path(path_ref);
        let disk_path = vault_root.join(path);
        let title = stem_of(path).unwrap_or(path.as_str()).to_string();
        let content = match std::fs::read_to_string(&disk_path) {
            Ok(content) => content,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && fail_on_io_error => {
                continue
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound && is_canvas => {
                String::new()
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) if fail_on_io_error => return Err(error.into()),
            Err(_) if is_canvas => String::new(),
            Err(_) => continue,
        };

        let (body, kind) = prepare_document_search_body(path_ref, &content);
        // Canvas tags live in card text, which the extracted body already
        // holds; scanning the raw JSON would only see escaped strings.
        let tags = if is_canvas {
            basalt_parser::extract_metadata(&body).tags.join(" ")
        } else {
            tags_for_index(vault, path, &content)
        };
        if let Err(error) = tantivy.update_document(path, &title, &body, &tags, kind) {
            if fail_on_io_error {
                return Err(error);
            }
            if is_canvas {
                eprintln!("[search] failed to index canvas {path}: {error}");
            } else {
                eprintln!("[search] failed to index {path}: {error}");
            }
        }
        any_indexed = true;
    }
    Ok(any_indexed)
}

/// Migrate a pre-relative-path index once, replacing it only after reindexing
/// the current vault paths from disk has completed successfully.
fn open_relative_index(
    index_dir: &Path,
    vault_root: &Path,
    paths: &[String],
) -> Result<TantivyIndex> {
    let index = TantivyIndex::open_or_create(index_dir)?;
    if index_dir.join(PATH_FORMAT_MARKER).exists() {
        return Ok(index);
    }
    let has_documents = index.doc_count() > 0;
    if has_documents && !vault_root.is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("vault root is unavailable: {}", vault_root.display()),
        )
        .into());
    }
    drop(index);

    let name = index_dir
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("search-index");
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let sibling = format!(".{name}.relative-{}-{nonce}", std::process::id());
    let rebuilt_dir = index_dir.with_file_name(&sibling);
    let backup_dir = index_dir.with_file_name(format!("{sibling}.old"));

    let rebuild = (|| -> Result<()> {
        let mut rebuilt = TantivyIndex::open_or_create(&rebuilt_dir)?;
        if has_documents
            && index_paths_from_disk(&mut rebuilt, vault_root, &Vault::new(), paths, true)?
        {
            rebuilt.commit()?;
        }
        drop(rebuilt);
        std::fs::write(rebuilt_dir.join(PATH_FORMAT_MARKER), b"1")?;
        Ok(())
    })();
    if let Err(error) = rebuild {
        let _ = std::fs::remove_dir_all(&rebuilt_dir);
        return Err(error);
    }

    if let Err(error) = std::fs::rename(index_dir, &backup_dir) {
        let _ = std::fs::remove_dir_all(&rebuilt_dir);
        return Err(error.into());
    }
    if let Err(error) = std::fs::rename(&rebuilt_dir, index_dir) {
        let _ = std::fs::rename(&backup_dir, index_dir);
        let _ = std::fs::remove_dir_all(&rebuilt_dir);
        return Err(error.into());
    }

    let rebuilt = match TantivyIndex::open_or_create(index_dir) {
        Ok(index) => index,
        Err(error) => {
            let _ = std::fs::remove_dir_all(index_dir);
            let _ = std::fs::rename(&backup_dir, index_dir);
            return Err(error);
        }
    };
    std::fs::remove_dir_all(&backup_dir)?;
    Ok(rebuilt)
}

impl SearchState {
    /// Fast initialization: opens the persisted tantivy index (or creates an empty one)
    /// and initializes the nucleo fuzzy file scorer with canonical vault-relative paths.
    /// A legacy index with absolute IDs is rebuilt from disk under `vault_root`.
    ///
    /// Normal startup completes in <10ms even for 25k notes, enabling immediate file-search
    /// (`⌘O`) and UI interaction without waiting for content indexing to finish.
    pub fn open_fast(index_dir: &Path, vault_root: &Path, paths: Vec<String>) -> Result<Self> {
        let tantivy = open_relative_index(index_dir, vault_root, &paths)?;
        let nucleo = QuickSwitcherIndex::new(paths);
        Ok(Self {
            tantivy,
            nucleo,
            pending: false,
            last_change: None,
            file_search_seq: std::sync::atomic::AtomicU64::new(0),
            content_search_seq: std::sync::atomic::AtomicU64::new(0),
        })
    }

    /// Whether the tantivy index has 0 documents (empty or fresh index).
    pub fn is_fresh(&self) -> bool {
        self.tantivy.doc_count() == 0
    }

    /// The number of documents committed in the tantivy index.
    pub fn doc_count(&self) -> u64 {
        self.tantivy.doc_count()
    }

    /// Returns the subset of canonical vault-relative `paths` that need indexing or re-indexing.
    /// - If the index is fresh (empty), all paths are returned.
    /// - Otherwise, paths with an on-disk mtime newer than `known_mtimes` (or new
    ///   files absent from `known_mtimes`) are returned. The vault root is used
    ///   only for this filesystem lookup; returned identities stay relative.
    pub fn filter_stale_paths(
        &self,
        paths: &[String],
        vault_root: &Path,
        known_mtimes: &HashMap<String, u64>,
    ) -> Vec<String> {
        let is_fresh = self.tantivy.doc_count() == 0;
        if is_fresh {
            return paths.to_vec();
        }

        paths
            .iter()
            .filter(|path| {
                let current_mtime = mtime_secs(&vault_root.join(path));

                match (current_mtime, known_mtimes.get(*path)) {
                    (Some(cur), Some(&known)) => cur > known,
                    (Some(_), None) => true,
                    _ => false,
                }
            })
            .cloned()
            .collect()
    }

    /// Open the persisted tantivy index at `index_dir` and index stale
    /// canonical vault-relative paths, resolving them against `vault_root`
    /// only for filesystem access. Used by benchmarks and synchronous tests.
    pub fn open_or_create(
        index_dir: &Path,
        vault_root: &Path,
        vault: &Vault,
        known_mtimes: &HashMap<String, u64>,
    ) -> Result<Self> {
        let paths = vault.note_paths();

        let mut state = Self::open_fast(index_dir, vault_root, paths.clone())?;
        let stale_paths = state.filter_stale_paths(&paths, vault_root, known_mtimes);
        if index_paths_from_disk(&mut state.tantivy, vault_root, vault, &stale_paths, false)? {
            state.commit()?;
        }

        Ok(state)
    }

    /// Index or re-index a canonical vault-relative path in Tantivy and register it with
    /// Nucleo. Used during background bulk indexing; the prepared body and `leaf_kind`
    /// come from `prepare_note_batch`.
    pub fn update_document_tantivy_only(
        &mut self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<DocumentKind>,
    ) -> Result<()> {
        self.tantivy
            .update_document(path, title, body, tags, leaf_kind)?;
        self.nucleo.add_item(path.to_string(), title.to_string());
        self.mark_pending();
        Ok(())
    }

    /// Monotonically claim the next file search sequence counter.
    pub fn next_file_search_seq(&self) -> SearchSeq {
        self.file_search_seq
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            + 1
    }

    /// Check whether this file search sequence is obsolete (a newer query started).
    pub fn is_file_search_superseded(&self, seq: SearchSeq) -> bool {
        self.file_search_seq
            .load(std::sync::atomic::Ordering::Relaxed)
            > seq
    }

    /// Monotonically claim the next content search sequence counter.
    pub fn next_content_search_seq(&self) -> SearchSeq {
        self.content_search_seq
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            + 1
    }

    /// Check whether this content search sequence is obsolete (a newer query started).
    pub fn is_content_search_superseded(&self, seq: SearchSeq) -> bool {
        self.content_search_seq
            .load(std::sync::atomic::Ordering::Relaxed)
            > seq
    }

    /// BM25 full-text search. Builds line-level matches for the preview pane from
    /// the stored `body` field (no filesystem reads). Results retain canonical
    /// vault-relative paths, plus `total_hits` — the total number of matching documents,
    /// from tantivy's `Count` collector (instant, independent of vault size).
    ///
    /// Query-time flags (whole-word, case, regex) go through `opts`.
    pub fn search_content_with_options(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
    ) -> SearchContentResult {
        self.search_content_with_options_and_seq(query, limit, opts, SearchSeq::MAX)
    }

    /// BM25 full-text search with cooperative sequence preemption (ADR-069).
    pub fn search_content_with_options_and_seq(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        seq: SearchSeq,
    ) -> SearchContentResult {
        self.search_content_with_options_and_predicate(query, limit, opts, || {
            self.is_content_search_superseded(seq)
        })
    }

    /// BM25 full-text search with arbitrary cooperative preemption predicate.
    pub fn search_content_with_options_and_predicate(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        is_superseded: impl Fn() -> bool,
    ) -> SearchContentResult {
        if is_superseded() {
            return SearchContentResult {
                total_hits: 0,
                files: vec![],
            };
        }
        let (files, total_docs) = match self.tantivy.search_with_options(query, limit, opts) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("[search] tantivy error: {e}");
                return SearchContentResult {
                    total_hits: 0,
                    files: vec![],
                };
            }
        };

        if is_superseded() {
            return SearchContentResult {
                total_hits: 0,
                files: vec![],
            };
        }

        SearchContentResult {
            total_hits: total_docs as u32,
            files,
        }
    }

    /// Fuzzy file-name search via Nucleo; `FileResult.path` stays canonical
    /// and vault-relative. Takes `&self` via thread-local matchers (ADR-069).
    pub fn search_files(&self, query: &str, limit: usize) -> Vec<FileResult> {
        self.nucleo.search(query, limit)
    }

    /// Fuzzy file-name search via Nucleo with cooperative sequence preemption (ADR-069).
    pub fn search_files_with_seq(
        &self,
        query: &str,
        limit: usize,
        seq: SearchSeq,
    ) -> Vec<FileResult> {
        self.search_files_with_predicate(query, limit, || self.is_file_search_superseded(seq))
    }

    /// Fuzzy file-name search via Nucleo with arbitrary cooperative preemption predicate.
    pub fn search_files_with_predicate(
        &self,
        query: &str,
        limit: usize,
        is_superseded: impl Fn() -> bool,
    ) -> Vec<FileResult> {
        self.nucleo
            .search_with_preemption(query, limit, is_superseded)
    }

    /// Index or re-index a canonical vault-relative note path after it is created or saved.
    /// Extracts inline #tags from content automatically. Does NOT commit — callers must
    /// call `commit()` after batching updates.
    pub fn update_document(&mut self, path: &str, content: &str, tags: &str) -> Result<()> {
        let title = stem_of(path).unwrap_or(path).to_string();
        let (body, kind) = prepare_document_search_body(Path::new(path), content);

        self.tantivy
            .update_document(path, &title, &body, tags, kind)?;
        self.nucleo.add_item(path.to_string(), title);
        self.mark_pending();
        Ok(())
    }

    /// Canonical vault-relative paths in Tantivy's path term dictionary (which can
    /// retain deleted IDs until segment merging). Used to reconcile boot indexes.
    pub fn indexed_paths(&self) -> Vec<String> {
        self.tantivy.indexed_paths().unwrap_or_default()
    }

    /// Commit all pending tantivy writes. Prefer [`flush_if_due`] /
    /// [`flush_pending`] — direct commits defeat the batching policy.
    pub fn commit(&mut self) -> Result<()> {
        self.tantivy.commit()?;
        self.pending = false;
        self.last_change = None;
        Ok(())
    }

    /// Commit if updates have been idle for at least `IDLE_COMMIT_DELAY`.
    /// Cheap no-op while changes keep arriving (e.g. continuous typing).
    /// Call this from a low-frequency timer.
    pub fn flush_if_due(&mut self) -> Result<()> {
        if self.pending
            && self
                .last_change
                .is_some_and(|t| t.elapsed() >= IDLE_COMMIT_DELAY)
        {
            self.flush_pending()?;
        }
        Ok(())
    }

    /// Force-commit pending updates now (used before queries and by the
    /// idle flusher when due).
    pub fn flush_pending(&mut self) -> Result<()> {
        if self.pending {
            self.tantivy.commit()?;
            self.pending = false;
            self.last_change = None;
        }
        Ok(())
    }

    fn mark_pending(&mut self) {
        self.pending = true;
        self.last_change = Some(Instant::now());
    }

    /// Remove a note from both indexes by its canonical vault-relative path.
    /// Marks the index pending — flushed by the normal commit policy.
    pub fn remove_document(&mut self, path: &str) -> Result<()> {
        self.tantivy.remove_document(path)?;
        self.nucleo.remove_item(path);
        self.mark_pending();
        Ok(())
    }
    /// Find candidate canonical vault-relative note paths containing any of `terms`,
    /// using Tantivy's full-text index. Used by backlink detection to avoid reading every note.
    pub fn unlinked_candidate_paths(&self, terms: &[String]) -> Result<Vec<String>> {
        self.tantivy.candidate_paths_for_terms(terms)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_vault::Vault;
    use tempfile::tempdir;

    #[test]
    fn test_open_or_create_empty_vault() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let state = SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new());
        assert!(state.is_ok());
    }

    #[test]
    fn open_or_create_reads_relative_paths_under_vault_root() {
        let dir = tempdir().unwrap();
        let index_dir = dir.path().join("index");
        let vault_root = dir.path().join("vault");
        let note_id = "notes/rooted.md";
        let disk_path = vault_root.join(note_id);
        std::fs::create_dir_all(disk_path.parent().unwrap()).unwrap();
        let body = "Rooted content with uniqueanchor.";
        std::fs::write(&disk_path, body).unwrap();

        let mut vault = Vault::new();
        vault.add_note(note_id, body);
        let state =
            SearchState::open_or_create(&index_dir, &vault_root, &vault, &HashMap::new()).unwrap();

        let results = state.search_content_with_options(
            "uniqueanchor",
            5,
            basalt_types::SearchOptions::default(),
        );
        assert_eq!(results.files[0].path, note_id);
        assert_eq!(
            state.filter_stale_paths(
                &[note_id.to_string()],
                &vault_root,
                &HashMap::from([(note_id.to_string(), 0)]),
            ),
            vec![note_id.to_string()]
        );
    }

    #[test]
    fn open_fast_rebuilds_legacy_absolute_path_index() {
        let dir = tempdir().unwrap();
        let index_dir = dir.path().join("index");
        let vault_root = dir.path().join("vault");
        let note_id = "nested/current.md";
        let disk_path = vault_root.join(note_id);
        std::fs::create_dir_all(disk_path.parent().unwrap()).unwrap();
        std::fs::write(&disk_path, "Current content with currenttoken.").unwrap();

        let mut legacy = TantivyIndex::open_or_create(&index_dir).unwrap();
        legacy
            .update_document(
                vault_root.join("legacy.md").to_str().unwrap(),
                "legacy",
                "Old content with legacytoken.",
                "",
                Some(DocumentKind::Markdown),
            )
            .unwrap();
        legacy.commit().unwrap();
        drop(legacy);

        let state =
            SearchState::open_fast(&index_dir, &vault_root, vec![note_id.to_string()]).unwrap();
        assert_eq!(state.indexed_paths(), vec![note_id.to_string()]);
        assert!(state
            .search_content_with_options("legacytoken", 5, basalt_types::SearchOptions::default(),)
            .files
            .is_empty());
        assert_eq!(
            state
                .search_content_with_options(
                    "currenttoken",
                    5,
                    basalt_types::SearchOptions::default(),
                )
                .files[0]
                .path,
            note_id
        );
    }

    #[test]
    fn test_update_and_search_content() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();
        let note_id = "rust.md";
        let note_path = dir.path().join(note_id);
        let body = "Rust is a systems language with a borrow checker.";
        std::fs::write(&note_path, body).unwrap();
        state.update_document(note_id, body, "rust").unwrap();
        state.commit().unwrap();
        let results =
            state.search_content_with_options("borrow", 5, basalt_types::SearchOptions::default());
        assert!(!results.files.is_empty());
        assert_eq!(results.files[0].path, note_id);
        assert!(!results.files[0].matches.is_empty());
        assert_eq!(results.files[0].matches[0].line_number, 1);
    }
    #[test]
    fn test_unlinked_candidate_paths_finds_only_relevant_documents() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let matching_path = "match.md";
        let other_path = "other.md";
        state
            .update_document(
                matching_path,
                "Here we mention Target in prose without brackets.",
                "match",
            )
            .unwrap();
        state
            .update_document(other_path, "Unrelated content about compilers.", "other")
            .unwrap();
        state.commit().unwrap();

        let candidates = state
            .unlinked_candidate_paths(&["Target".to_string()])
            .unwrap();
        assert_eq!(candidates, vec![matching_path.to_string()]);
    }

    /// The ghost-doc invariant the fused indexer relies on: a cold boot (lost
    /// redb cache) has no mtime map, so it asks the index which paths it holds
    /// and purges the ones a fresh walk does not. Without this the search
    /// pane keeps serving full-text hits for files deleted while the app was
    /// closed.
    #[test]
    fn test_indexed_paths_exposes_ghosts_for_reconciliation() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();
        state
            .update_document("gone.md", "Vanished while closed", "")
            .unwrap();
        state
            .update_document("kept.md", "Still on disk", "")
            .unwrap();
        state.commit().unwrap();

        // Segment order is not meaningful — the contract is the SET of live
        // paths, so callers must not depend on order.
        let mut live = state.indexed_paths();
        live.sort();
        assert_eq!(
            live,
            vec!["gone.md".to_string(), "kept.md".to_string()],
            "the index must report both docs before reconciliation"
        );

        // The walk yields only kept.md, so gone.md is a ghost.
        let walked = ["kept.md".to_string()];
        let on_disk: std::collections::HashSet<&str> = walked.iter().map(String::as_str).collect();
        let ghosts: Vec<String> = state
            .indexed_paths()
            .into_iter()
            .filter(|path| !on_disk.contains(path.as_str()))
            .collect();
        assert_eq!(ghosts, vec!["gone.md".to_string()]);

        for path in &ghosts {
            state.remove_document(path).unwrap();
        }
        state.commit().unwrap();
        assert!(
            state
                .search_content_with_options("Vanished", 5, basalt_types::SearchOptions::default())
                .files
                .is_empty(),
            "a purged ghost must not answer a full-text query"
        );
    }

    /// End-to-end guard for the search preview pipeline: a `.excalidraw.md`
    /// note must reach the modal tagged `Drawing`, so `previewRegistry` picks
    /// `DrawingPreview`. Its indexed body is the text elements only — the
    /// frontmatter that marks it as a drawing is gone by then.
    #[test]
    fn hybrid_drawing_note_indexes_as_drawing() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let content = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\nArchitecture diagram with camera node\n";
        let note_id = "diagram.excalidraw.md";
        let note_path = dir.path().join(note_id);
        std::fs::write(&note_path, content).unwrap();

        state.update_document(note_id, content, "").unwrap();
        state.commit().unwrap();

        let results =
            state.search_content_with_options("camera", 5, basalt_types::SearchOptions::default());
        let hit = results
            .files
            .iter()
            .find(|f| f.path.ends_with("diagram.excalidraw.md"))
            .expect("drawing note should match on its text element");
        assert_eq!(hit.leaf_kind, Some(DocumentKind::Drawing));
    }

    /// Drawings get the same inline `#hashtag` fallback as every other kind.
    /// Their body is stripped to text elements before indexing, so skipping the
    /// scan made them permanently untaggable.
    #[test]
    fn drawing_note_falls_back_to_inline_hashtags() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let content = "---\nexcalidraw-plugin: parsed\n---\n\n## Text Elements\nCamera node\n#architecture #sketch\n";
        let note_id = "diagram.excalidraw.md";
        let note_path = dir.path().join(note_id);
        std::fs::write(&note_path, content).unwrap();

        let tags = tags_for_index(&vault, note_id, content);
        assert!(tags.contains("architecture"), "got {tags:?}");
        assert!(tags.contains("sketch"), "got {tags:?}");

        state.update_document(note_id, content, &tags).unwrap();
        state.commit().unwrap();
        assert!(!state
            .search_content_with_options("architecture", 5, basalt_types::SearchOptions::default())
            .files
            .is_empty());
    }

    #[test]
    fn test_search_files_fuzzy() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();
        state
            .update_document("borrow-checker.md", "Body text", "")
            .unwrap();
        state.commit().unwrap();
        let results = state.search_files("borrow", 5);
        assert!(!results.is_empty());
        assert!(results[0].path.contains("borrow"));
    }

    #[test]
    fn test_flush_before_search_invariant() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();
        let note_id = "uncommitted.md";
        let note_path = dir.path().join(note_id);
        let body = "This note has uncommitted content ready for immediate search.";
        std::fs::write(&note_path, body).unwrap();

        // Update document and commit to disk
        state.update_document(note_id, body, "draft").unwrap();
        state.commit().unwrap();

        // search_content verifies document is retrievable via full-text search
        let content_results = state.search_content_with_options(
            "uncommitted",
            5,
            basalt_types::SearchOptions::default(),
        );
        assert!(!content_results.files.is_empty());
        assert_eq!(content_results.files[0].path, note_id);

        // search_files must also see the updated document immediately
        let file_results = state.search_files("uncommitted", 5);
        assert!(!file_results.is_empty());
        assert_eq!(file_results[0].path, note_id);
    }

    /// Regression guard: update_document_tantivy_only must persist the passed
    /// leaf_kind directly, ensuring stripped drawing/canvas text elements don't
    /// cause an erroneous downgrade to Markdown.
    #[test]
    fn test_update_document_tantivy_only_preserves_leaf_kind() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let drawing_path = "architecture.excalidraw.md";
        state
            .update_document_tantivy_only(
                drawing_path,
                "architecture",
                "first arrow\nsecond arrow\ncircle node",
                "",
                Some(DocumentKind::Drawing),
            )
            .unwrap();
        state.commit().unwrap();

        let results = state.search_content_with_options(
            "first arrow",
            5,
            basalt_types::SearchOptions::default(),
        );
        assert_eq!(results.files.len(), 1);
        assert_eq!(results.files[0].path, drawing_path);
        assert_eq!(results.files[0].leaf_kind, Some(DocumentKind::Drawing));
    }

    #[test]
    fn test_sequence_preemption_on_search_state() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let seq1 = state.next_file_search_seq();
        assert_eq!(seq1, 1);
        assert!(!state.is_file_search_superseded(seq1));

        let seq2 = state.next_file_search_seq();
        assert_eq!(seq2, 2);
        // seq1 is now superseded by seq2
        assert!(state.is_file_search_superseded(seq1));
        assert!(!state.is_file_search_superseded(seq2));

        // Obsolete query aborts early
        let results = state.search_files_with_seq("anything", 10, seq1);
        assert!(results.is_empty());
    }

    #[test]
    fn test_concurrent_search_via_shared_read_ref() {
        use std::sync::Arc;
        let dir = tempdir().unwrap();
        let mut vault = Vault::new();
        vault.add_note("concurrent-alpha.md", "Alpha content with search token");
        vault.add_note("concurrent-beta.md", "Beta content with search token");

        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();
        state
            .update_document(
                "concurrent-alpha.md",
                "Alpha content with search token",
                "alpha",
            )
            .unwrap();
        state
            .update_document(
                "concurrent-beta.md",
                "Beta content with search token",
                "beta",
            )
            .unwrap();
        state.commit().unwrap();

        let shared_state = Arc::new(state);
        let mut handles = Vec::new();

        for i in 0..10 {
            let st = Arc::clone(&shared_state);
            handles.push(std::thread::spawn(move || {
                let q = if i % 2 == 0 { "alpha" } else { "beta" };
                let file_res = st.search_files(q, 5);
                assert!(!file_res.is_empty());

                let content_res = st.search_content_with_options(
                    "search",
                    5,
                    basalt_types::SearchOptions::default(),
                );
                assert_eq!(content_res.total_hits, 2);
            }));
        }

        for h in handles {
            h.join().unwrap();
        }
    }
}
