use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use basalt_vault::Vault;
use rayon::prelude::*;

use crate::error::SearchError;
use crate::tantivy::TantivyIndex;
use basalt_types::{
    is_canvas_path, is_md_path, mtime_secs, stem_of, DocumentKind, SearchContentResult,
};

type Result<T, E = SearchError> = std::result::Result<T, E>;
type BodyLoader<'a> = &'a (dyn Fn(&[String]) -> HashMap<String, Option<String>> + Sync);

/// How long the index may hold uncommitted in-memory updates before the
/// idle flusher writes them to disk. Commits create a new tantivy segment
/// and fsync — they must never run per autosave. Queries do not wait for
/// this delay: the query path flushes pending updates itself, so a query
/// never reads uncommitted documents (ADR-0140 §13).
const IDLE_COMMIT_DELAY: Duration = Duration::from_secs(10);
const PATH_FORMAT_MARKER: &str = ".vault-relative-paths-v1";
const DISK_INDEX_CHUNK: usize = 64;
const PARALLEL_BULK_FEED_MIN_DOCS: usize = 8;

/// One document update at the search seam, typed by provenance (ADR-0140
/// §14). The two variants are not interchangeable — mixing them up is the
/// historical double-projection bug: `prepare_note_batch` already projects
/// canvas/drawing/kanban files to extracted text plus an authoritative
/// leaf kind, so re-projecting that text at search time empties canvas
/// bodies and downgrades `.excalidraw.md`/`.kanban.md` kinds to markdown.
///
/// - [`SearchUpdate::Prepared`] — `body` is already the indexed text and
///   `kind` is authoritative. Pass through verbatim; never re-project.
///   The watcher (external edits, via `prepare_note_batch`) passes this.
/// - [`SearchUpdate::Raw`] — `content` is the raw file content (app
///   saves). The seam projects it to (body, kind) exactly once here.
pub enum SearchUpdate<'a> {
    /// Already-projected body + authoritative leaf kind (watcher path).
    Prepared {
        /// Extracted index text — do not pass raw file content here.
        body: &'a str,
        /// Authoritative classification from preparation.
        kind: Option<DocumentKind>,
        /// Space-separated tag tokens.
        tags: &'a str,
    },
    /// Raw file content, projected at the seam (app-save path).
    Raw {
        /// Raw on-disk content (markdown, canvas JSON, drawing JSON, …).
        content: &'a str,
        /// Space-separated tag tokens.
        tags: &'a str,
    },
}

/// Top-level search engine for Basalt.
/// Owns the tantivy full-text index. File-name suggestion lives in the
/// unified `SuggestIndex` (built from the vault), not here.
/// Stored in `AppState` behind an `Arc<RwLock<Option<SearchState>>>`.
///
/// Commit policy: updates only touch the in-memory index and mark it
/// pending (interior state, ADR-0140 §13). The idle flusher commits via
/// [`SearchState::flush_if_due`] after `IDLE_COMMIT_DELAY`, and every
/// tantivy query path commits-if-pending first — flushing is a property
/// of this module's interface, not a caller obligation.
pub struct SearchState {
    tantivy: TantivyIndex,
    /// Vault root used to load Markdown snippet bodies that are no longer
    /// stored in Tantivy's document store.
    vault_root: PathBuf,
    /// Uncommitted in-memory updates exist. Interior so the `&self` query
    /// path can flush (ADR-0140 §13).
    pending: AtomicBool,
    /// When the last pending update was made.
    last_change: Mutex<Option<Instant>>,
    /// Serializes commits so a concurrent query waits for an in-flight
    /// flush to land instead of searching the pre-commit snapshot.
    commit_lock: Mutex<()>,
}

/// Raw Markdown bodies live on disk / in the session body cache, not in
/// Tantivy's doc store. Extracted non-Markdown text (PDF, Office, Canvas,
/// Drawing, Kanban, Calendar) stays stored so its snippets stay self-contained.
fn should_store_body(path: &str, kind: Option<DocumentKind>) -> bool {
    !(is_md_path(Path::new(path)) && matches!(kind, Some(DocumentKind::Markdown)))
}

/// The single place a file is turned into (indexed body, leaf kind) for
/// search. Delegates to the vault indexer projection so cold indexing and
/// single writes can never disagree.
fn prepare_document_search_body(path: &Path, content: &str) -> (String, Option<DocumentKind>) {
    basalt_vault::indexer::search_projection(path, content.to_string())
}
/// Frontmatter tags when the vault's metadata declares them, otherwise the
/// authoritative extract (frontmatter + inline #hashtag scan). Drawings get the
/// same path as every other kind — their body is stripped to text elements
/// before indexing, so skipping the scan made them permanently untaggable.
fn tags_for_index(vault: &Vault, path: &str, content: &str) -> String {
    if let Some(meta) = vault.metadata(path) {
        return meta.tags().join(" ");
    }
    // Fall back to authoritative extract only when the vault has no metadata
    // for this path yet (unindexed / cold note).
    basalt_parser::extract_metadata(content).tags.join(" ")
}

fn index_one_path_from_disk(
    tantivy: &TantivyIndex,
    vault_root: &Path,
    vault: &Vault,
    path: &str,
    fail_on_io_error: bool,
) -> Result<bool> {
    let path_ref = Path::new(path);
    let is_canvas = is_canvas_path(path_ref);
    let disk_path = vault_root.join(path);
    let title = stem_of(path).unwrap_or(path);
    let content = match std::fs::read_to_string(&disk_path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && fail_on_io_error => {
            return Ok(false)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && is_canvas => String::new(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) if fail_on_io_error => return Err(error.into()),
        Err(_) if is_canvas => String::new(),
        Err(_) => return Ok(false),
    };

    // Canvas tags live in card text, which the extracted body already
    // holds; scanning the raw JSON would only see escaped strings.
    let (tags, has_task) = if is_canvas {
        (String::new(), false)
    } else {
        let tags = tags_for_index(vault, path, &content);
        let has_task = vault
            .metadata(path)
            .map(|meta| !meta.tasks().is_empty())
            .unwrap_or_else(|| !basalt_parser::extract_metadata(&content).tasks.is_empty());
        (tags, has_task)
    };
    let (body, kind) = basalt_vault::indexer::search_projection(path_ref, content);
    let tags = if is_canvas {
        basalt_parser::extract_metadata(&body).tags.join(" ")
    } else {
        tags
    };
    let store_body = should_store_body(path, kind);
    if let Err(error) = tantivy.bulk_insert_document_prepared(
        path,
        title,
        &body,
        &tags,
        kind,
        Some(has_task),
        store_body,
    ) {
        if fail_on_io_error {
            return Err(error);
        }
        if is_canvas {
            eprintln!("[search] failed to index canvas {path}: {error}");
        } else {
            eprintln!("[search] failed to index {path}: {error}");
        }
    }
    Ok(true)
}

/// Read note contents from the active vault while storing only relative IDs.
fn index_paths_from_disk(
    tantivy: &TantivyIndex,
    vault_root: &Path,
    vault: &Vault,
    paths: &[String],
    fail_on_io_error: bool,
) -> Result<bool> {
    let chunk_results: Vec<Vec<Result<bool>>> = paths
        .par_chunks(DISK_INDEX_CHUNK)
        .map(|chunk| {
            chunk
                .iter()
                .map(|path| {
                    index_one_path_from_disk(tantivy, vault_root, vault, path, fail_on_io_error)
                })
                .collect()
        })
        .collect();
    let mut any_indexed = false;
    for chunk in chunk_results {
        for outcome in chunk {
            any_indexed |= outcome?;
        }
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
        let rebuilt = TantivyIndex::open_or_create(&rebuilt_dir)?;
        if has_documents {
            rebuilt.begin_bulk_ingest();
            let indexed = index_paths_from_disk(&rebuilt, vault_root, &Vault::new(), paths, true);
            match indexed {
                Ok(true) => rebuilt.finish_bulk_ingest()?,
                Ok(false) => rebuilt.abort_bulk_ingest(),
                Err(error) => {
                    rebuilt.abort_bulk_ingest();
                    return Err(error);
                }
            }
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
    /// Fast initialization: opens the persisted tantivy index (or creates an empty one).
    /// A legacy index with absolute IDs is rebuilt from disk under `vault_root`.
    ///
    /// Normal startup completes in <10ms even for 25k notes, enabling immediate file-search
    /// (`⌘O`) and UI interaction without waiting for content indexing to finish.
    pub fn open_fast(index_dir: &Path, vault_root: &Path, paths: Vec<String>) -> Result<Self> {
        let tantivy = open_relative_index(index_dir, vault_root, &paths)?;
        Ok(Self {
            tantivy,
            vault_root: vault_root.to_path_buf(),
            pending: AtomicBool::new(false),
            last_change: Mutex::new(None),
            commit_lock: Mutex::new(()),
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

        let state = Self::open_fast(index_dir, vault_root, paths.clone())?;
        let stale_paths = state.filter_stale_paths(&paths, vault_root, known_mtimes);
        if !stale_paths.is_empty() {
            state.begin_bulk_ingest();
            let indexed =
                index_paths_from_disk(&state.tantivy, vault_root, vault, &stale_paths, false);
            match indexed {
                Ok(true) => state.finish_bulk_ingest()?,
                Ok(false) => state.abort_bulk_ingest(),
                Err(error) => {
                    state.abort_bulk_ingest();
                    return Err(error);
                }
            }
        }

        Ok(state)
    }

    /// Enter bulk Tantivy ingestion mode (transient multi-thread writer,
    /// NoMergePolicy, one final commit).
    pub fn begin_bulk_ingest(&self) {
        self.tantivy.begin_bulk_ingest();
    }

    /// Final single commit of a bulk ingest, restoring LogMergePolicy and
    /// reloading the manual reader.
    pub fn finish_bulk_ingest(&self) -> Result<()> {
        let _guard = self
            .commit_lock
            .lock()
            .expect("search commit lock poisoned");
        self.tantivy.finish_bulk_ingest()?;
        self.pending.store(false, Ordering::Release);
        *self
            .last_change
            .lock()
            .expect("search last-change lock poisoned") = None;
        Ok(())
    }

    /// Cancel bulk mode without committing (generation change mid-ingest).
    pub fn abort_bulk_ingest(&self) {
        self.tantivy.abort_bulk_ingest();
    }

    /// Upsert an already-prepared (body, kind) pair verbatim — no projection.
    fn upsert_prepared_unmarked(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        kind: Option<DocumentKind>,
        has_task: Option<bool>,
        bulk: bool,
    ) -> Result<()> {
        let store_body = should_store_body(path, kind);
        if bulk {
            self.tantivy.bulk_insert_document_prepared(
                path, title, body, tags, kind, has_task, store_body,
            )?;
        } else {
            self.tantivy
                .update_document_prepared(path, title, body, tags, kind, has_task, store_body)?;
        }
        Ok(())
    }

    fn apply_update_unmarked(&mut self, path: &str, update: SearchUpdate<'_>) -> Result<()> {
        let title = stem_of(path).unwrap_or(path);
        match update {
            SearchUpdate::Prepared { body, kind, tags } => {
                self.upsert_prepared_unmarked(path, title, body, tags, kind, None, false)
            }
            SearchUpdate::Raw { content, tags } => {
                let (body, kind) = prepare_document_search_body(Path::new(path), content);
                self.upsert_prepared_unmarked(path, title, &body, tags, kind, None, false)
            }
        }
    }

    /// The one typed search-update entry point (ADR-0140 §14): pass
    /// [`SearchUpdate::Prepared`] for already-projected bodies (watcher /
    /// `prepare_note_batch` output — body and kind are stored verbatim) or
    /// [`SearchUpdate::Raw`] for raw file content (app saves — projected
    /// to body+kind here, exactly once). Does NOT commit; the query path
    /// flushes pending updates itself, and callers may batch via `commit()`.
    pub fn update(&mut self, path: &str, update: SearchUpdate<'_>) -> Result<()> {
        self.apply_update_unmarked(path, update)?;
        self.mark_pending();
        Ok(())
    }

    /// Batch variant of [`Self::update`]: applies every update and records
    /// `pending` / `last_change` once per batch instead of locking and calling
    /// `Instant::now()` per document.
    pub fn update_batch<'a>(
        &mut self,
        updates: impl IntoIterator<Item = (&'a str, SearchUpdate<'a>)>,
    ) -> Result<()> {
        let mut updated_any = false;
        let mut first_err: Option<SearchError> = None;
        for (path, update) in updates {
            match self.apply_update_unmarked(path, update) {
                Ok(()) => updated_any = true,
                Err(error) => {
                    if first_err.is_none() {
                        first_err = Some(error);
                    }
                }
            }
        }
        if updated_any {
            self.mark_pending();
        }
        match first_err {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    /// Batch variant for already-projected `PreparedNote`s that carry the
    /// parsed `has_task` flag (no body re-scan per note). During bulk ingest
    /// the document construction and writer submission fan out over Rayon.
    pub fn update_batch_prepared<'a>(
        &self,
        updates: impl IntoIterator<Item = (&'a str, &'a str, &'a str, Option<DocumentKind>, bool)>,
    ) -> Result<()> {
        let updates: Vec<_> = updates.into_iter().collect();
        let apply = |entry: &(&str, &str, &str, Option<DocumentKind>, bool)| -> Result<()> {
            let (path, body, tags, kind, has_task) = *entry;
            let title = stem_of(path).unwrap_or(path);
            self.upsert_prepared_unmarked(path, title, body, tags, kind, Some(has_task), true)
        };
        let results: Vec<Result<()>> =
            if self.tantivy.is_bulk_ingest() && updates.len() >= PARALLEL_BULK_FEED_MIN_DOCS {
                updates.par_iter().map(apply).collect()
            } else {
                updates.iter().map(apply).collect()
            };
        let mut updated_any = false;
        let mut first_err: Option<SearchError> = None;
        for result in results {
            match result {
                Ok(()) => updated_any = true,
                Err(error) => {
                    if first_err.is_none() {
                        first_err = Some(error);
                    }
                }
            }
        }
        if updated_any {
            self.mark_pending();
        }
        match first_err {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    /// BM25 full-text search. Builds line-level matches for the preview pane from
    /// the stored `body` field (no filesystem reads). Results retain canonical
    /// vault-relative paths, plus `total_hits` — the total number of matching documents,
    /// from tantivy's `Count` collector (instant, independent of vault size).
    ///
    /// Query-time flags (whole-word, case, regex) go through `opts`.
    /// Snippet context lines default to 0 (compact payloads).
    pub fn search_content_with_options(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
    ) -> SearchContentResult {
        self.search_content_with_options_and_predicate(query, limit, opts, || false)
    }

    /// BM25 full-text search with caller-requested snippet context lines.
    pub fn search_content_with_context_lines(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        context_lines: usize,
    ) -> SearchContentResult {
        let loader = |paths: &[String]| -> HashMap<String, Option<String>> {
            paths
                .iter()
                .map(|path| {
                    let body = std::fs::read_to_string(self.vault_root.join(path)).ok();
                    (path.clone(), body)
                })
                .collect()
        };
        self.search_content_with_options_and_predicate_and_loader_context(
            query,
            limit,
            opts,
            context_lines,
            || false,
            &loader,
        )
    }

    /// BM25 full-text search with arbitrary cooperative preemption predicate.
    ///
    /// Flush-on-query (ADR-0140 §13): pending updates are committed before
    /// searching, so an edit issued immediately before this call — even
    /// under continuous autosave, where the idle flusher never becomes
    /// due — is always found. Callers hold only a read lock; flushing is
    /// interior to `SearchState` and needs no write upgrade.
    pub fn search_content_with_options_and_predicate(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        is_superseded: impl Fn() -> bool,
    ) -> SearchContentResult {
        let loader = |paths: &[String]| -> HashMap<String, Option<String>> {
            paths
                .iter()
                .map(|path| {
                    let body = std::fs::read_to_string(self.vault_root.join(path)).ok();
                    (path.clone(), body)
                })
                .collect()
        };
        self.search_content_with_options_and_predicate_and_loader(
            query,
            limit,
            opts,
            is_superseded,
            &loader,
        )
    }

    /// Same as [`Self::search_content_with_options_and_predicate`], with a
    /// caller-provided batch body loader for un-stored Markdown hits (the
    /// command layer feeds this from `VaultSession::body_cache` + parallel
    /// disk fallback). Compact context lines (0).
    pub fn search_content_with_options_and_predicate_and_loader(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        is_superseded: impl Fn() -> bool,
        body_loader: BodyLoader<'_>,
    ) -> SearchContentResult {
        self.search_content_with_options_and_predicate_and_loader_context(
            query,
            limit,
            opts,
            crate::tantivy::snippets::DEFAULT_CONTEXT_LINES,
            is_superseded,
            body_loader,
        )
    }

    /// Full search path with caller-configurable snippet context lines and
    /// cooperative cancellation threaded into match/snippet extraction.
    #[allow(clippy::too_many_arguments)]
    pub fn search_content_with_options_and_predicate_and_loader_context(
        &self,
        query: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        context_lines: usize,
        is_superseded: impl Fn() -> bool,
        body_loader: BodyLoader<'_>,
    ) -> SearchContentResult {
        if is_superseded() {
            return SearchContentResult {
                total_hits: 0,
                files: vec![],
            };
        }
        if let Err(error) = self.flush_pending() {
            eprintln!("[search] flush before query failed: {error}");
            return SearchContentResult {
                total_hits: 0,
                files: vec![],
            };
        }
        let predicate = || is_superseded();
        let (files, total_docs) = match self.tantivy.search_with_options_loader_and_context(
            query,
            limit,
            opts,
            Some(body_loader),
            context_lines,
            &predicate,
        ) {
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

    /// Index or re-index a canonical vault-relative note path after it is created or saved.
    /// Extracts inline #tags from content automatically. Does NOT commit — callers must
    /// call `commit()` after batching updates.
    ///
    /// Canonical vault-relative paths in Tantivy's path term dictionary (which can
    /// retain deleted IDs until segment merging). Used to reconcile boot indexes.
    /// Flushes pending updates first so uncommitted paths are never missed.
    pub fn indexed_paths(&self) -> Vec<String> {
        if let Err(error) = self.flush_pending() {
            eprintln!("[search] flush before indexed_paths failed: {error}");
        }
        self.tantivy.indexed_paths().unwrap_or_default()
    }

    /// Commit all pending tantivy writes. Prefer [`flush_if_due`] /
    /// [`flush_pending`] — direct commits defeat the batching policy.
    /// Interior (`&self`): safe to call from the query path.
    pub fn commit(&self) -> Result<()> {
        if self.tantivy.is_bulk_ingest() {
            return Ok(());
        }
        let _guard = self
            .commit_lock
            .lock()
            .expect("search commit lock poisoned");
        self.tantivy.commit()?;
        self.pending.store(false, Ordering::Release);
        *self
            .last_change
            .lock()
            .expect("search last-change lock poisoned") = None;
        Ok(())
    }

    /// Commit if updates have been idle for at least `IDLE_COMMIT_DELAY`.
    /// Cheap no-op while changes keep arriving (e.g. continuous typing).
    /// Call this from a low-frequency timer.
    pub fn flush_if_due(&self) -> Result<()> {
        let due = self.pending.load(Ordering::Acquire)
            && self
                .last_change
                .lock()
                .expect("search last-change lock poisoned")
                .is_some_and(|t| t.elapsed() >= IDLE_COMMIT_DELAY);
        if due {
            self.flush_pending()?;
        }
        Ok(())
    }

    /// Force-commit pending updates now. Interior (`&self`) so the query
    /// path can call it under a read lock; concurrent callers serialize
    /// on `commit_lock` and wait for an in-flight flush to land instead
    /// of searching the pre-commit snapshot (ADR-0140 §13). The pending
    /// flag is claimed before committing and restored on failure, so an
    /// update landing during the commit stays pending for the next flush.
    pub fn flush_pending(&self) -> Result<()> {
        if self.tantivy.is_bulk_ingest() {
            return Ok(());
        }
        let _guard = self
            .commit_lock
            .lock()
            .expect("search commit lock poisoned");
        if self.pending.swap(false, Ordering::AcqRel) {
            if let Err(error) = self.tantivy.commit() {
                self.pending.store(true, Ordering::Release);
                return Err(error);
            }
            *self
                .last_change
                .lock()
                .expect("search last-change lock poisoned") = None;
        }
        Ok(())
    }

    fn mark_pending(&self) {
        self.pending.store(true, Ordering::Release);
        *self
            .last_change
            .lock()
            .expect("search last-change lock poisoned") = Some(Instant::now());
    }

    /// Retained entry point for the read-only indexing reconciler. File-name
    /// suggestions are derived from `Vault` (the unified suggest index), so
    /// there is no secondary switcher cache to seed here.
    pub fn add_switcher_paths(&mut self, _paths: &[String]) {}

    /// Remove a note from the index by its canonical vault-relative path.
    /// Marks the index pending — flushed by the normal commit policy.
    pub fn remove_document(&mut self, path: &str) -> Result<()> {
        self.tantivy.remove_document(path)?;
        self.mark_pending();
        Ok(())
    }
    /// Find candidate canonical vault-relative note paths containing any of `terms`,
    /// using Tantivy's full-text index. Used by backlink detection to avoid reading every note.
    /// Flushes pending updates first (flush-on-query, ADR-0140 §13).
    pub fn unlinked_candidate_paths(&self, terms: &[String]) -> Result<Vec<String>> {
        self.flush_pending()?;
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

        let legacy = TantivyIndex::open_or_create(&index_dir).unwrap();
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
        state
            .update(
                note_id,
                SearchUpdate::Raw {
                    content: body,
                    tags: "rust",
                },
            )
            .unwrap();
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
            .update(
                matching_path,
                SearchUpdate::Raw {
                    content: "Here we mention Target in prose without brackets.",
                    tags: "match",
                },
            )
            .unwrap();
        state
            .update(
                other_path,
                SearchUpdate::Raw {
                    content: "Unrelated content about compilers.",
                    tags: "other",
                },
            )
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
            .update(
                "gone.md",
                SearchUpdate::Raw {
                    content: "Vanished while closed",
                    tags: "",
                },
            )
            .unwrap();
        state
            .update(
                "kept.md",
                SearchUpdate::Raw {
                    content: "Still on disk",
                    tags: "",
                },
            )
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

        state
            .update(note_id, SearchUpdate::Raw { content, tags: "" })
            .unwrap();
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

        state
            .update(
                note_id,
                SearchUpdate::Raw {
                    content,
                    tags: &tags,
                },
            )
            .unwrap();
        state.commit().unwrap();
        assert!(!state
            .search_content_with_options("architecture", 5, basalt_types::SearchOptions::default())
            .files
            .is_empty());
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
        state
            .update(
                note_id,
                SearchUpdate::Raw {
                    content: body,
                    tags: "draft",
                },
            )
            .unwrap();
        state.commit().unwrap();

        // search_content verifies document is retrievable via full-text search
        let content_results = state.search_content_with_options(
            "uncommitted",
            5,
            basalt_types::SearchOptions::default(),
        );
        assert!(!content_results.files.is_empty());
        assert_eq!(content_results.files[0].path, note_id);
    }

    /// Regression guard: update(SearchUpdate::Prepared) must persist the passed
    /// leaf_kind directly, ensuring stripped drawing/canvas text elements don't
    /// cause an erroneous downgrade to Markdown.
    #[test]
    fn test_update_prepared_preserves_leaf_kind() {
        let dir = tempdir().unwrap();
        let vault = Vault::new();
        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();

        let drawing_path = "architecture.excalidraw.md";
        state
            .update(
                drawing_path,
                SearchUpdate::Prepared {
                    body: "first arrow\nsecond arrow\ncircle node",
                    kind: Some(DocumentKind::Drawing),
                    tags: "",
                },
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
    fn test_concurrent_search_via_shared_read_ref() {
        use std::sync::Arc;
        let dir = tempdir().unwrap();
        let mut vault = Vault::new();
        vault.add_note("concurrent-alpha.md", "Alpha content with search token");
        vault.add_note("concurrent-beta.md", "Beta content with search token");

        let mut state =
            SearchState::open_or_create(dir.path(), dir.path(), &vault, &HashMap::new()).unwrap();
        state
            .update(
                "concurrent-alpha.md",
                SearchUpdate::Raw {
                    content: "Alpha content with search token",
                    tags: "alpha",
                },
            )
            .unwrap();
        state
            .update(
                "concurrent-beta.md",
                SearchUpdate::Raw {
                    content: "Beta content with search token",
                    tags: "beta",
                },
            )
            .unwrap();
        state.commit().unwrap();

        let shared_state = Arc::new(state);
        let mut handles = Vec::new();

        for _ in 0..10 {
            let st = Arc::clone(&shared_state);
            handles.push(std::thread::spawn(move || {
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

    fn content_search(state: &SearchState, query: &str) -> SearchContentResult {
        state.search_content_with_options(query, 5, basalt_types::SearchOptions::default())
    }

    /// ADR-0140 §13: a query issued immediately after an edit finds the
    /// edited content with no explicit commit/flush from the caller, and
    /// superseded content stops answering.
    #[test]
    fn query_immediately_after_edit_finds_edited_content_without_commit() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();

        state
            .update(
                "note.md",
                SearchUpdate::Raw {
                    content: "alpha firsttoken",
                    tags: "",
                },
            )
            .unwrap();
        assert!(
            state.pending.load(Ordering::Acquire),
            "the edit must start pending"
        );

        let results = content_search(&state, "firsttoken");
        assert_eq!(results.files.len(), 1, "query must flush pending writes");
        assert_eq!(results.files[0].path, "note.md");
        assert!(
            !state.pending.load(Ordering::Acquire),
            "the query flush must clear pending"
        );

        state
            .update(
                "note.md",
                SearchUpdate::Raw {
                    content: "alpha secondtoken",
                    tags: "",
                },
            )
            .unwrap();
        assert_eq!(content_search(&state, "secondtoken").total_hits, 1);
        assert_eq!(
            content_search(&state, "firsttoken").total_hits,
            0,
            "replaced content must not answer after the edit"
        );
    }

    /// Continuous edits (autosave) never become idle enough for
    /// `flush_if_due`, so only the query-path flush can keep body search
    /// fresh. Each revision must be findable the moment it lands.
    #[test]
    fn continuous_edits_never_leave_body_search_stale() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();

        // Lexically distant tokens: near-identical ones (…token0/…token1)
        // would fuzzy-match each other and mask a stale read.
        let tokens = [
            "alpharevision",
            "bravorevision",
            "charlierevision",
            "deltarevision",
            "echorevision",
        ];
        for (revision, token) in tokens.iter().enumerate() {
            state
                .update(
                    "note.md",
                    SearchUpdate::Raw {
                        content: &format!("body {token}"),
                        tags: "",
                    },
                )
                .unwrap();
            // The idle flusher is a no-op this soon after an edit…
            state.flush_if_due().unwrap();
            assert!(
                state.pending.load(Ordering::Acquire),
                "revision {revision} must still be pending after the idle check"
            );
            // …but the query itself flushes and finds it.
            assert_eq!(
                content_search(&state, token).total_hits,
                1,
                "revision {revision} must be searchable immediately"
            );
            if revision > 0 {
                assert_eq!(
                    content_search(&state, tokens[revision - 1]).total_hits,
                    0,
                    "revision {} must be gone once revision {revision} lands",
                    revision - 1
                );
            }
        }
    }

    #[test]
    fn removal_flushes_on_query_without_commit() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();
        state
            .update(
                "note.md",
                SearchUpdate::Raw {
                    content: "alpha removetoken",
                    tags: "",
                },
            )
            .unwrap();
        assert_eq!(content_search(&state, "removetoken").total_hits, 1);

        state.remove_document("note.md").unwrap();
        assert_eq!(
            content_search(&state, "removetoken").total_hits,
            0,
            "a removal must be visible to the next query without a commit"
        );
    }

    #[test]
    fn unlinked_candidates_flush_on_query() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();
        state
            .update(
                "note.md",
                SearchUpdate::Raw {
                    content: "mentions candtoken here",
                    tags: "",
                },
            )
            .unwrap();
        let candidates = state
            .unlinked_candidate_paths(&["candtoken".to_string()])
            .unwrap();
        assert_eq!(candidates, vec!["note.md".to_string()]);
    }

    /// Simulate the watcher pipeline for one externally-edited file:
    /// `prepare_note_batch` projects it, and the search update must store
    /// that projection verbatim (ADR-0140 §14 `Prepared`).
    fn prepared_note(root: &Path, rel: &str, content: &str) -> basalt_vault::PreparedNote {
        let disk_path = root.join(rel);
        std::fs::create_dir_all(disk_path.parent().unwrap()).unwrap();
        std::fs::write(&disk_path, content).unwrap();
        let batch = basalt_vault::prepare_note_batch(&[rel.to_string()], root);
        batch
            .notes
            .into_iter()
            .next()
            .unwrap_or_else(|| panic!("prepare_note_batch must yield {rel}"))
    }

    fn apply_prepared(state: &mut SearchState, note: &basalt_vault::PreparedNote) {
        state
            .update(
                &note.path,
                SearchUpdate::Prepared {
                    body: &note.content,
                    kind: note.leaf_kind,
                    tags: &note.tags,
                },
            )
            .unwrap();
    }

    /// External canvas edit: the prepared body is card text, not JSON.
    /// Re-projecting it (the old `update_document` path) empties the body
    /// because canvas text extraction only understands JSON.
    #[test]
    fn prepared_canvas_body_and_kind_survive_external_edit() {
        let dir = tempdir().unwrap();
        let vault_root = dir.path().join("vault");
        std::fs::create_dir_all(&vault_root).unwrap();
        let note = prepared_note(
            &vault_root,
            "board.canvas",
            r#"{"nodes":[{"id":"1","type":"text","text":"canvasquixote card","x":0,"y":0}]}"#,
        );
        assert_eq!(note.leaf_kind, Some(DocumentKind::Canvas));
        assert!(
            note.content.contains("canvasquixote"),
            "preparation must extract card text, got {:?}",
            note.content
        );

        let mut state =
            SearchState::open_fast(&dir.path().join("index"), &vault_root, vec![]).unwrap();
        apply_prepared(&mut state, &note);

        let results = content_search(&state, "canvasquixote");
        assert_eq!(
            results.files.len(),
            1,
            "prepared canvas body must be indexed"
        );
        assert_eq!(results.files[0].path, "board.canvas");
        assert_eq!(results.files[0].leaf_kind, Some(DocumentKind::Canvas));
    }

    /// External drawing edits, both forms: standalone `.excalidraw` JSON
    /// and hybrid `.excalidraw.md`. The hybrid's prepared body carries no
    /// frontmatter marker, so re-classifying it would downgrade the kind
    /// to Markdown — `Prepared` must keep Drawing.
    #[test]
    fn prepared_drawing_bodies_and_kinds_survive_external_edit() {
        let dir = tempdir().unwrap();
        let vault_root = dir.path().join("vault");
        std::fs::create_dir_all(&vault_root).unwrap();
        let standalone = prepared_note(
            &vault_root,
            "sketch.excalidraw",
            r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"t1","text":"drawingquixote label","isDeleted":false}],"appState":{},"files":{}}"#,
        );
        let hybrid = prepared_note(
            &vault_root,
            "diagram.excalidraw.md",
            "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\nhybridquixote node\n",
        );
        assert_eq!(standalone.leaf_kind, Some(DocumentKind::Drawing));
        assert_eq!(hybrid.leaf_kind, Some(DocumentKind::Drawing));
        assert!(
            !hybrid.content.contains("excalidraw-plugin"),
            "hybrid prepared body must be text elements only, got {:?}",
            hybrid.content
        );

        let mut state =
            SearchState::open_fast(&dir.path().join("index"), &vault_root, vec![]).unwrap();
        apply_prepared(&mut state, &standalone);
        apply_prepared(&mut state, &hybrid);

        let drawing = content_search(&state, "drawingquixote");
        assert_eq!(drawing.files.len(), 1);
        assert_eq!(drawing.files[0].path, "sketch.excalidraw");
        assert_eq!(drawing.files[0].leaf_kind, Some(DocumentKind::Drawing));

        let hybrid_hit = content_search(&state, "hybridquixote");
        assert_eq!(hybrid_hit.files.len(), 1);
        assert_eq!(hybrid_hit.files[0].path, "diagram.excalidraw.md");
        assert_eq!(
            hybrid_hit.files[0].leaf_kind,
            Some(DocumentKind::Drawing),
            "re-classifying the extracted body would downgrade the kind"
        );
    }

    /// External kanban edit: prepared body is lane/card text without the
    /// `kanban-plugin` marker, so the kind must ride the `Prepared`
    /// variant, not be re-derived.
    #[test]
    fn prepared_kanban_kind_survives_external_edit() {
        let dir = tempdir().unwrap();
        let vault_root = dir.path().join("vault");
        std::fs::create_dir_all(&vault_root).unwrap();
        let note = prepared_note(
            &vault_root,
            "board.kanban.md",
            "---\nkanban-plugin: board\n---\n\n## To Do\n\n- [ ] kanbanquixote card\n",
        );
        assert_eq!(note.leaf_kind, Some(DocumentKind::Kanban));
        assert!(note.content.contains("kanbanquixote"));

        let mut state =
            SearchState::open_fast(&dir.path().join("index"), &vault_root, vec![]).unwrap();
        apply_prepared(&mut state, &note);

        let results = content_search(&state, "kanbanquixote");
        assert_eq!(results.files.len(), 1);
        assert_eq!(results.files[0].path, "board.kanban.md");
        assert_eq!(results.files[0].leaf_kind, Some(DocumentKind::Kanban));
    }

    /// App-save path: `Raw` content is projected at the seam — canvas JSON
    /// and drawing JSON index by their extracted text with the right kind,
    /// and a marker-less `.excalidraw.md` plain note stays Markdown
    /// (content wins over filename, ADR-044).
    #[test]
    fn raw_updates_project_at_the_seam() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();

        state
            .update(
                "board.canvas",
                SearchUpdate::Raw {
                    content: r#"{"nodes":[{"id":"1","type":"text","text":"rawcanvasquixote","x":0,"y":0}]}"#,
                    tags: "",
                },
            )
            .unwrap();
        state
            .update(
                "diagram.excalidraw.md",
                SearchUpdate::Raw {
                    content: "---\nexcalidraw-plugin: parsed\n---\n\n## Text Elements\nrawhybridquixote\n",
                    tags: "",
                },
            )
            .unwrap();
        state
            .update(
                "plain.excalidraw.md",
                SearchUpdate::Raw {
                    content: "# Heading\n\nrawplainquixote prose\n",
                    tags: "",
                },
            )
            .unwrap();

        let canvas = content_search(&state, "rawcanvasquixote");
        assert_eq!(canvas.files.len(), 1);
        assert_eq!(canvas.files[0].leaf_kind, Some(DocumentKind::Canvas));

        let hybrid = content_search(&state, "rawhybridquixote");
        assert_eq!(hybrid.files.len(), 1);
        assert_eq!(hybrid.files[0].leaf_kind, Some(DocumentKind::Drawing));

        let plain = content_search(&state, "rawplainquixote");
        assert_eq!(plain.files.len(), 1);
        assert_eq!(
            plain.files[0].leaf_kind,
            Some(DocumentKind::Markdown),
            "a marker-less note keeps the markdown kind even with a drawing suffix"
        );
    }

    #[test]
    fn markdown_snippets_load_from_vault_fallback_while_structured_bodies_stay_stored() {
        let dir = tempdir().unwrap();
        let vault_root = dir.path().join("vault");
        std::fs::create_dir_all(&vault_root).unwrap();
        std::fs::write(
            vault_root.join("note.md"),
            "# Note\n\nmarkdown snippetquixote line\n",
        )
        .unwrap();
        let mut state =
            SearchState::open_fast(&dir.path().join("index"), &vault_root, vec![]).unwrap();
        state
            .update(
                "note.md",
                SearchUpdate::Raw {
                    content: "---\ntitle: Note\n---\n\n# Note\n\nmarkdown snippetquixote line\n",
                    tags: "",
                },
            )
            .unwrap();
        state
            .update(
                "board.canvas",
                SearchUpdate::Raw {
                    content: r#"{"nodes":[{"id":"1","type":"text","text":"canvas snippetquixote card","x":0,"y":0}]}"#,
                    tags: "",
                },
            )
            .unwrap();

        // Loader counts calls per path: Markdown must be loaded, Canvas must
        // not (its extracted text is stored in Tantivy).
        let calls = std::sync::Mutex::new(Vec::<String>::new());
        let loader = |paths: &[String]| -> HashMap<String, Option<String>> {
            calls.lock().unwrap().extend(paths.iter().cloned());
            paths
                .iter()
                .map(|path| {
                    (
                        path.clone(),
                        std::fs::read_to_string(vault_root.join(path)).ok(),
                    )
                })
                .collect()
        };
        let md = state.search_content_with_options_and_predicate_and_loader(
            "snippetquixote",
            10,
            basalt_types::SearchOptions::default(),
            || false,
            &loader,
        );
        let md_hit = md
            .files
            .iter()
            .find(|f| f.path == "note.md")
            .expect("markdown hit");
        assert!(
            md_hit
                .matches
                .iter()
                .any(|m| m.text.contains("snippetquixote")),
            "markdown snippet must come from the loaded body: {:?}",
            md_hit.matches
        );

        *calls.lock().unwrap() = Vec::new();
        let canvas = state.search_content_with_options_and_predicate_and_loader(
            "snippetquixote",
            10,
            basalt_types::SearchOptions::default(),
            || false,
            &loader,
        );
        let canvas_hit = canvas
            .files
            .iter()
            .find(|f| f.path == "board.canvas")
            .expect("canvas hit");
        assert!(
            canvas_hit
                .matches
                .iter()
                .any(|m| m.text.contains("snippetquixote")),
            "canvas snippet must come from stored extracted text: {:?}",
            canvas_hit.matches
        );
        assert!(
            !calls.lock().unwrap().contains(&"board.canvas".to_string()),
            "stored non-Markdown bodies must not hit the loader"
        );
    }

    #[test]
    fn custom_loader_body_cache_serves_missing_disk_file() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();
        state
            .update(
                "cached.md",
                SearchUpdate::Raw {
                    content: "alpha cachedtoken body",
                    tags: "",
                },
            )
            .unwrap();
        let loader = |paths: &[String]| -> HashMap<String, Option<String>> {
            paths
                .iter()
                .map(|path| {
                    (
                        path.clone(),
                        (path == "cached.md").then(|| "alpha cachedtoken body".to_string()),
                    )
                })
                .collect()
        };
        let result = state.search_content_with_options_and_predicate_and_loader(
            "cachedtoken",
            10,
            basalt_types::SearchOptions::default(),
            || false,
            &loader,
        );
        assert_eq!(result.files.len(), 1);
        assert!(
            result.files[0]
                .matches
                .iter()
                .any(|m| m.text.contains("cachedtoken")),
            "body-cache loader must supply the Markdown snippet"
        );
    }

    #[test]
    fn bulk_ingest_commits_once_on_finish_and_skips_mid_bulk_flush() {
        let dir = tempdir().unwrap();
        let vault_root = dir.path().join("vault");
        std::fs::create_dir_all(&vault_root).unwrap();
        std::fs::write(vault_root.join("bulk.md"), "bulk bulkquixote prose\n").unwrap();

        let state = SearchState::open_fast(&dir.path().join("index"), &vault_root, vec![]).unwrap();
        state.begin_bulk_ingest();
        state
            .update_batch_prepared(std::iter::once((
                "bulk.md",
                "bulk bulkquixote prose",
                "",
                Some(DocumentKind::Markdown),
                false,
            )))
            .unwrap();
        // A query mid-bulk must not split the bulk into an extra commit.
        assert!(state.flush_pending().is_ok());
        state.finish_bulk_ingest().unwrap();

        let found = state.search_content_with_options(
            "bulkquixote",
            5,
            basalt_types::SearchOptions::default(),
        );
        assert_eq!(found.total_hits, 1);
        assert_eq!(found.files[0].path, "bulk.md");
    }

    #[test]
    fn update_batch_marks_pending_once_and_ignores_empty_batches() {
        let dir = tempdir().unwrap();
        let mut state = SearchState::open_fast(dir.path(), dir.path(), vec![]).unwrap();

        state.update_batch(std::iter::empty()).unwrap();
        assert!(!state.pending.load(Ordering::Acquire));
        assert!(state.last_change.lock().unwrap().is_none());

        let updates = [
            (
                "one.md",
                SearchUpdate::Prepared {
                    body: "batch alpha token",
                    kind: Some(DocumentKind::Markdown),
                    tags: "batch",
                },
            ),
            (
                "two.md",
                SearchUpdate::Raw {
                    content: "batch beta token",
                    tags: "batch",
                },
            ),
        ];
        state.update_batch(updates).unwrap();
        assert!(state.pending.load(Ordering::Acquire));
        assert!(state.last_change.lock().unwrap().is_some());

        // Search flushes pending updates under `&self` and finds both docs.
        let alpha =
            state.search_content_with_options("alpha", 5, basalt_types::SearchOptions::default());
        assert_eq!(alpha.files.len(), 1);
        assert_eq!(alpha.files[0].path, "one.md");
        let beta =
            state.search_content_with_options("beta", 5, basalt_types::SearchOptions::default());
        assert_eq!(beta.files.len(), 1);
        assert_eq!(beta.files[0].path, "two.md");
    }
}
