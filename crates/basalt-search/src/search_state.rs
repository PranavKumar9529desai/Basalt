use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant};

use basalt_vault::{classify_leaf, Vault};

use crate::error::SearchError;
use crate::nucleo_scorer::NucleoScorer;
use crate::tantivy::TantivyIndex;
use basalt_canvas::extract_text_from_json;
use basalt_drawing::parse_drawing_content;
use basalt_types::{
    is_canvas_path, mtime_secs, stem_of, FileResult, LeafKind, SearchContentResult,
};

type Result<T, E = SearchError> = std::result::Result<T, E>;

/// How long the index may hold uncommitted in-memory updates before the
/// next flush writes them to disk. Commits create a new tantivy segment
/// and fsync — they must never run per autosave. Queries flush earlier
/// anyway (freshness exactly when it matters).
const IDLE_COMMIT_DELAY: Duration = Duration::from_secs(10);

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
    nucleo: NucleoScorer,
    /// Uncommitted in-memory updates exist.
    pending: bool,
    /// When the last pending update was made.
    last_change: Option<Instant>,
}

/// The single place a file is turned into (indexed body, leaf kind) for
/// search. Both halves come from ONE `classify_leaf` call on the file's real
/// content, so the text we index and the kind we report can never disagree.
fn prepare_document_search_body(path: &Path, content: &str) -> (String, LeafKind) {
    let kind = classify_leaf(path, Some(content));
    let body = match kind {
        LeafKind::Canvas => extract_text_from_json(content).join("\n"),
        LeafKind::Drawing => parse_drawing_content(content).text_elements.join("\n"),
        LeafKind::Kanban => extract_kanban_text(content),
        _ => content.to_string(),
    };
    (body, kind)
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

impl SearchState {
    /// Fast initialization: opens the persisted tantivy index (or creates an empty one)
    /// and initializes the nucleo fuzzy file scorer with all known vault paths.
    ///
    /// This completes in <10ms even for 25k notes, enabling immediate file-search
    /// (`⌘O`) and UI interaction without waiting for content indexing to finish.
    pub fn open_fast(index_dir: &Path, paths: Vec<String>) -> Result<Self> {
        let tantivy = TantivyIndex::open_or_create(index_dir)?;
        let nucleo = NucleoScorer::new(paths);
        Ok(Self {
            tantivy,
            nucleo,
            pending: false,
            last_change: None,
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

    /// Returns the subset of `paths` that need indexing or re-indexing into tantivy.
    /// - If the index is fresh (empty), all paths are returned.
    /// - If the index already contains documents, only paths whose on-disk mtime is
    ///   newer than `known_mtimes` (or new files absent from `known_mtimes`) are returned.
    pub fn filter_stale_paths(
        &self,
        paths: &[String],
        known_mtimes: &HashMap<String, u64>,
    ) -> Vec<String> {
        let is_fresh = self.tantivy.doc_count() == 0;
        if is_fresh {
            return paths.to_vec();
        }

        paths
            .iter()
            .filter(|path| {
                let current_mtime = mtime_secs(Path::new(path));

                match (current_mtime, known_mtimes.get(*path)) {
                    (Some(cur), Some(&known)) => cur > known,
                    (Some(_), None) => true,
                    _ => false,
                }
            })
            .cloned()
            .collect()
    }

    /// Open the persisted tantivy index at `index_dir` and index any stale documents synchronously.
    /// Used by benchmarks and synchronous unit tests.
    pub fn open_or_create(
        index_dir: &Path,
        vault: &Vault,
        known_mtimes: &HashMap<String, u64>,
    ) -> Result<Self> {
        let paths: Vec<String> = vault.note_paths();

        let mut state = Self::open_fast(index_dir, paths.clone())?;
        let stale_paths = state.filter_stale_paths(&paths, known_mtimes);
        let mut any_indexed = false;

        for path in &stale_paths {
            let title = stem_of(path).unwrap_or(path.as_str()).to_string();
            let path_ref = Path::new(path);

            if is_canvas_path(path_ref) {
                let content = std::fs::read_to_string(path).ok().unwrap_or_default();
                let (body, kind) = prepare_document_search_body(path_ref, &content);
                if let Err(e) = state
                    .tantivy
                    .update_document(path, &title, &body, "", &kind)
                {
                    eprintln!("[search] failed to index canvas {path}: {e}");
                }
                any_indexed = true;
            } else if let Ok(content) = std::fs::read_to_string(path) {
                let (body, kind) = prepare_document_search_body(path_ref, &content);
                let tags = tags_for_index(vault, path, &content);
                if let Err(e) = state
                    .tantivy
                    .update_document(path, &title, &body, &tags, &kind)
                {
                    eprintln!("[search] failed to index {path}: {e}");
                }
                any_indexed = true;
            }
        }

        if any_indexed {
            state.commit()?;
        }

        Ok(state)
    }

    /// Index or re-index a document into tantivy and register the path with
    /// nucleo. Used during background bulk indexing. `NucleoScorer::add_item`
    /// deduplicates, so this is a no-op for paths already present.
    /// `body` is the already-prepared indexed text and `leaf_kind` is the
    /// classification from `prepare_note_batch`.
    pub fn update_document_tantivy_only(
        &mut self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: &LeafKind,
    ) -> Result<()> {
        self.tantivy
            .update_document(path, title, body, tags, leaf_kind)?;
        self.nucleo.add_item(path.to_string(), title.to_string());
        self.mark_pending();
        Ok(())
    }

    /// BM25 full-text search. Builds line-level matches for the preview pane from
    /// the stored `body` field (no filesystem reads). Returns the display files
    /// plus `total_hits` — the total number of matching documents, from tantivy's
    /// `Count` collector (instant, independent of vault size).
    ///
    /// Query-time flags (whole-word, case, regex) go through `opts`.
    pub fn search_content_with_options(
        &mut self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
    ) -> SearchContentResult {
        self.flush_best_effort();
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

        SearchContentResult {
            total_hits: total_docs as u32,
            files,
        }
    }

    /// Fuzzy file-name search via nucleo. Requires `&mut self` because
    /// `nucleo_matcher::Matcher::score` takes `&mut self`.
    pub fn search_files(&mut self, query: &str, limit: usize) -> Vec<FileResult> {
        self.nucleo.search(query, limit)
    }

    /// Index or re-index a note after it is created or saved.
    /// Extracts inline #tags from content automatically.
    /// Does NOT commit — callers must call `commit()` after batching updates.
    pub fn update_document(&mut self, path: &str, content: &str, tags: &str) -> Result<()> {
        let title = stem_of(path).unwrap_or(path).to_string();
        let (body, kind) = prepare_document_search_body(Path::new(path), content);

        self.tantivy
            .update_document(path, &title, &body, tags, &kind)?;
        self.nucleo.add_item(path.to_string(), title);
        self.mark_pending();
        Ok(())
    }

    /// Every path the tantivy index currently holds (non-deleted documents
    /// only). See [`TantivyIndex::indexed_paths`] — the reconciliation input
    /// for boot paths that have no mtime map.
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

    /// Flush pending writes before a query; a failure is logged but non-fatal
    /// so the stale-but-usable index still serves results.
    fn flush_best_effort(&mut self) {
        if let Err(e) = self.flush_pending() {
            eprintln!("[search] flush failed: {e}");
        }
    }

    /// Remove a note from both indexes when it is deleted.
    /// Marks the index pending — flushed by the normal commit policy.
    pub fn remove_document(&mut self, path: &str) -> Result<()> {
        self.tantivy.remove_document(path)?;
        self.nucleo.remove_item(path);
        self.mark_pending();
        Ok(())
    }
    /// Find candidate note paths containing any of `terms`, using Tantivy's
    /// full-text index. Used by backlink detection to avoid reading every note.
    pub fn unlinked_candidate_paths(&mut self, terms: &[String]) -> Result<Vec<String>> {
        self.flush_best_effort();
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
        let state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new());
        assert!(state.is_ok());
    }

    #[test]
    fn test_update_and_search_content() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();
        let note_path = dir.path().join("rust.md");
        let body = "Rust is a systems language with a borrow checker.";
        std::fs::write(&note_path, body).unwrap();
        state
            .update_document(note_path.to_str().unwrap(), body, "rust")
            .unwrap();
        state.commit().unwrap();
        let results = state.search_content_with_options("borrow", 5, basalt_types::SearchOptions::default());
        assert!(!results.files.is_empty());
        assert_eq!(results.files[0].path, note_path.to_str().unwrap());
        assert!(!results.files[0].matches.is_empty());
        assert_eq!(results.files[0].matches[0].line_number, 1);
    }
    #[test]
    fn test_unlinked_candidate_paths_finds_only_relevant_documents() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();

        let matching_path = dir.path().join("match.md");
        let other_path = dir.path().join("other.md");
        state
            .update_document(
                matching_path.to_str().unwrap(),
                "Here we mention Target in prose without brackets.",
                "match",
            )
            .unwrap();
        state
            .update_document(
                other_path.to_str().unwrap(),
                "Unrelated content about compilers.",
                "other",
            )
            .unwrap();
        state.commit().unwrap();

        let candidates = state
            .unlinked_candidate_paths(&["Target".to_string()])
            .unwrap();
        assert_eq!(candidates, vec![matching_path.to_str().unwrap().to_string()]);
    }


    /// The ghost-doc invariant the fused indexer relies on: a cold boot (lost
    /// redb cache) has no mtime map, so it asks the index which paths it holds
    /// and purges the ones a fresh walk does not. Without this the search
    /// pane keeps serving full-text hits for files deleted while the app was
    /// closed.
    #[test]
    fn test_indexed_paths_exposes_ghosts_for_reconciliation() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), vec![]).unwrap();
        state
            .update_document("/vault/gone.md", "Vanished while closed", "")
            .unwrap();
        state
            .update_document("/vault/kept.md", "Still on disk", "")
            .unwrap();
        state.commit().unwrap();

        // Segment order is not meaningful — the contract is the SET of live
        // paths, so callers must not depend on order.
        let mut live = state.indexed_paths();
        live.sort();
        assert_eq!(
            live,
            vec!["/vault/gone.md".to_string(), "/vault/kept.md".to_string()],
            "the index must report both docs before reconciliation"
        );

        // The walk yields only /vault/kept.md, so /vault/gone.md is a ghost.
        let walked = ["/vault/kept.md".to_string()];
        let on_disk: std::collections::HashSet<&str> =
            walked.iter().map(String::as_str).collect();
        let ghosts: Vec<String> = state
            .indexed_paths()
            .into_iter()
            .filter(|path| !on_disk.contains(path.as_str()))
            .collect();
        assert_eq!(ghosts, vec!["/vault/gone.md".to_string()]);

        for path in &ghosts {
            state.remove_document(path).unwrap();
        }
        state.commit().unwrap();
        assert!(
            state.search_content_with_options("Vanished", 5, basalt_types::SearchOptions::default()).files.is_empty(),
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
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();

        let content = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\nArchitecture diagram with camera node\n";
        let note_path = dir.path().join("diagram.excalidraw.md");
        std::fs::write(&note_path, content).unwrap();

        state
            .update_document(note_path.to_str().unwrap(), content, "")
            .unwrap();
        state.commit().unwrap();

        let results = state.search_content_with_options("camera", 5, basalt_types::SearchOptions::default());
        let hit = results
            .files
            .iter()
            .find(|f| f.path.ends_with("diagram.excalidraw.md"))
            .expect("drawing note should match on its text element");
        assert_eq!(hit.leaf_kind, LeafKind::Drawing);
    }

    /// Drawings get the same inline `#hashtag` fallback as every other kind.
    /// Their body is stripped to text elements before indexing, so skipping the
    /// scan made them permanently untaggable.
    #[test]
    fn drawing_note_falls_back_to_inline_hashtags() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();

        let content = "---\nexcalidraw-plugin: parsed\n---\n\n## Text Elements\nCamera node\n#architecture #sketch\n";
        let note_path = dir.path().join("diagram.excalidraw.md");
        std::fs::write(&note_path, content).unwrap();

        let tags = tags_for_index(&vault, note_path.to_str().unwrap(), content);
        assert!(tags.contains("architecture"), "got {tags:?}");
        assert!(tags.contains("sketch"), "got {tags:?}");

        state
            .update_document(note_path.to_str().unwrap(), content, &tags)
            .unwrap();
        state.commit().unwrap();
        assert!(!state.search_content_with_options("architecture", 5, basalt_types::SearchOptions::default()).files.is_empty());
    }

    #[test]
    fn test_search_files_fuzzy() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();
        state
            .update_document("/vault/borrow-checker.md", "Body text", "")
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
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();
        let note_path = dir.path().join("uncommitted.md");
        let body = "This note has uncommitted content ready for immediate search.";
        std::fs::write(&note_path, body).unwrap();

        // Update document WITHOUT calling commit() manually
        state
            .update_document(note_path.to_str().unwrap(), body, "draft")
            .unwrap();

        // search_content must flush pending updates automatically before searching
        let content_results = state.search_content_with_options("uncommitted", 5, basalt_types::SearchOptions::default());
        assert!(!content_results.files.is_empty());
        assert_eq!(content_results.files[0].path, note_path.to_str().unwrap());

        // search_files must also see the updated document immediately
        let file_results = state.search_files("uncommitted", 5);
        assert!(!file_results.is_empty());
        assert_eq!(file_results[0].path, note_path.to_str().unwrap());
    }

    /// Regression guard: update_document_tantivy_only must persist the passed
    /// leaf_kind directly, ensuring stripped drawing/canvas text elements don't
    /// cause an erroneous downgrade to Markdown.
    #[test]
    fn test_update_document_tantivy_only_preserves_leaf_kind() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state = SearchState::open_or_create(dir.path(), &vault, &HashMap::new()).unwrap();

        let drawing_path = "/vault/architecture.excalidraw.md";
        state
            .update_document_tantivy_only(
                drawing_path,
                "architecture",
                "first arrow\nsecond arrow\ncircle node",
                "",
                &LeafKind::Drawing,
            )
            .unwrap();
        state.commit().unwrap();

        let results = state.search_content_with_options("first arrow", 5, basalt_types::SearchOptions::default());
        assert_eq!(results.files.len(), 1);
        assert_eq!(results.files[0].path, drawing_path);
        assert_eq!(results.files[0].leaf_kind, LeafKind::Drawing);
    }
}
