use basalt_types::GenerationToken;
use parking_lot::RwLock;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::app_state::AppState;
use crate::cache::{db_path, search_index_dir};
use crate::core::session::VaultSession;
use basalt_types::{is_searchable_path, mtime_secs, VaultPath};
use basalt_vault::{
    assets_in_sync, prepare_note_batch, reconcile_assets, sync_incremental_updates_to_db,
    PreparedNote, VaultDb,
};
use ignore::{ParallelVisitor, ParallelVisitorBuilder, WalkBuilder, WalkState};
use serde::Serialize;
use crate::host::{AppHandle, Emitter, Manager};

const COMMIT_INTERVAL_DOCS: usize = 2500;
const YIELD_SLEEP_MS: u64 = 5;
/// Index batch size derived from the machine's parallelism: 32 files per
/// available core, folded into [64, 1024]. Weak machines get smaller batches
/// (bounded peak memory, more frequent IPC slots); big machines amortize
/// per-batch lock/emit overhead. It is a lock-hold-time budget in disguise,
/// not a throughput formula — per-file insert cost under the write locks is
/// what bounds reader stalls.
pub(crate) fn index_batch_size() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .saturating_mul(32)
        .clamp(64, 1024)
}

/// Install the vault's `SearchState` into `slot` when it is missing — the
/// single owner of search installation for every indexing entry point (cold
/// boot loader, cold `set_vault`, `reindex_vault`, mtime-sync recovery).
/// `open_fast` is a cheap open + nucleo seed (<10 ms at 25k), so installing
/// here instead of at each caller keeps the failure path in one place.
///
/// Returns false when the open failed. Callers that feed tantivy must stop in
/// that case: every feed site is `if let Some(..)` guarded, so feeding a
/// missing slot is a silent no-op and search stays dead for the session.
pub(crate) fn ensure_search_installed(
    slot: &RwLock<Option<basalt_search::SearchState>>,
    index_dir: &Path,
    vault_root: &Path,
    paths: &[String],
) -> bool {
    let mut guard = slot.write();
    if guard.is_none() {
        match basalt_search::SearchState::open_fast(index_dir, vault_root, paths.to_vec()) {
            Ok(state) => *guard = Some(state),
            Err(e) => {
                eprintln!("[search] install failed ({}): {e}", index_dir.display());
                return false;
            }
        }
    }
    true
}

/// Feed `paths` into the installed tantivy index — THE batch loop. The fused
/// indexer and the mtime-sync tail used to each carry a near-identical copy
/// (parse batch → tantivy upsert → commit every COMMIT_INTERVAL_DOCS → 5 ms
/// adaptive yield → final commit), so a commit-policy change had to land in
/// two places. Now it lands here.
///
/// Shape preserved from the fused loop: double-buffered (batch N+1 parses on
/// the pool while batch N feeds), generation-checked per batch, progress
/// throttled. `on_batch` runs per batch with the search guard NOT held — the
/// fused indexer uses it for the vault writes that must overlap the next
/// batch's parse; the mtime-sync tail passes a no-op.
pub(crate) fn feed_tantivy<F>(
    paths: &[String],
    search_slot: &std::sync::Arc<RwLock<Option<basalt_search::SearchState>>>,
    token: &GenerationToken,
    session_token: &GenerationToken,
    is_cancelled: &Arc<AtomicBool>,
    app_handle: &AppHandle,
    vault_root: &Path,
    mut on_batch: F,
) where
    F: FnMut(&mut [PreparedNote]) + Send,
{
    let total = paths.len();
    let mut indexed = 0usize;
    let mut docs_since_commit = 0usize;
    let mut last_emit = Instant::now();

    let mut chunks = paths.chunks(index_batch_size());
    let mut pending: Option<basalt_vault::PreparedBatch> =
        chunks.next().map(|c| prepare_note_batch(c, vault_root));
    let mut unreadable_total = 0usize;

    while let Some(batch) = pending.take() {
        unreadable_total += batch.unreadable.len();
        let mut prepared_batch = batch.notes;
        // Checked before the batch's work (not before its parse — a cancelled
        if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale() {
            return;
        }

        let batch_start = Instant::now();
        let next_chunk = chunks.next();

        let next_parsed = rayon::join(
            // Phase 1 (next batch): parallel disk read + zero-AST metadata
            // extraction, no locks held.
            || next_chunk.map(|c| prepare_note_batch(c, vault_root)),
            // Phases 2+3 (current batch): side work (no locks held), then the
            // serial tantivy upserts under a short write lock, overlapping the
            // next batch's parse on the pool.
            || {
                on_batch(&mut prepared_batch);
                let mut search_guard = search_slot.write();
                if let Some(search) = &mut *search_guard {
                    for note in &prepared_batch {
                        let _ = search.update_document_tantivy_only(
                            &note.path,
                            &note.title,
                            &note.content,
                            &note.tags,
                            note.leaf_kind,
                        );
                    }
                    docs_since_commit += prepared_batch.len();
                    if docs_since_commit >= COMMIT_INTERVAL_DOCS {
                        let _ = search.commit();
                        docs_since_commit = 0;
                    }
                }
            },
        )
        .0;
        pending = next_parsed;

        indexed += prepared_batch.len();
        emit_indexing_progress_throttled(app_handle, &mut last_emit, total, indexed, "indexing");

        // Adaptive yield: keep batch iterations bounded at ~1 per 5ms so
        // concurrent IPC/UI reads always get a slot, but never sleep longer
        // than the work already took.
        let elapsed = batch_start.elapsed();
        let floor = Duration::from_millis(YIELD_SLEEP_MS);
        if elapsed < floor {
            std::thread::sleep(floor - elapsed);
        }
    }

    let mut search_guard = search_slot.write();
    if let Some(search) = &mut *search_guard {
        let _ = search.commit();
    }
    if unreadable_total > 0 {
        eprintln!(
            "[index] {unreadable_total} document(s) could not be read; their text is not searchable"
        );
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct IndexingProgressPayload {
    pub total: usize,
    pub indexed: usize,
    pub percentage: f64,
    pub phase: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct IndexingCompletePayload {
    pub total: usize,
    pub duration_ms: u64,
}

const PROGRESS_THROTTLE_MS: u64 = 100;

/// Throttles `vault://indexing-progress` events to at most once per 100ms (or on completion)
/// to prevent saturating the WebKitGTK IPC socket during 25k vault indexing.
pub(crate) fn emit_indexing_progress_throttled(
    app_handle: &AppHandle,
    last_emit: &mut Instant,
    total: usize,
    indexed: usize,
    phase: &str,
) {
    if last_emit.elapsed() >= Duration::from_millis(PROGRESS_THROTTLE_MS) || indexed >= total {
        let percentage = ((indexed as f64 / total as f64) * 100.0).min(100.0);
        let _ = app_handle.emit(
            "vault://indexing-progress",
            IndexingProgressPayload {
                total,
                indexed,
                percentage: (percentage * 10.0).round() / 10.0,
                phase: phase.to_string(),
            },
        );
        *last_emit = Instant::now();
    }
}

/// Start fused single-pass indexing (Mode 2: Cold boot or full reindex).
///
/// Properties (ADR-038 Tier 2):
/// 1. Runs completely on a detached thread; boot returns in <50ms.
/// 2. Parse once, feed both: reads file content and parses metadata once with Rayon,
///    feeding both `state.vault` (NoteGraph) and Tantivy.
/// 3. Progressive mutation: updates `state.vault` batch-by-batch under short write locks.
/// 4. Cooperative yielding: sleeps 5ms between batches so UI/IPC event loops maintain 60 FPS.
/// 5. Generation-counted: cancels cleanly if user switches vaults.
pub fn start_fused_indexing(
    session: &Arc<VaultSession>,
    app: &AppHandle,
    vault_path: String,
    paths: Vec<String>,
    token: GenerationToken,
) {
    if paths.is_empty() {
        return;
    }

    if token.is_stale() || session.is_cancelled.load(Ordering::Relaxed) || session.token.is_stale()
    {
        return;
    }

    let vault_arc = Arc::clone(&session.vault);
    let search_arc = Arc::clone(&session.search);
    let vault_db_arc = Arc::clone(&session.vault_db);
    let is_cancelled = Arc::clone(&session.is_cancelled);
    let session_token = session.token.clone();
    let app_handle = app.clone();
    std::thread::Builder::new()
        .name("fused-indexer".to_string())
        .spawn(move || {
            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }
            // Notes and non-notes part at the lane entry: only searchable
            // paths go through the parse/Tantivy feed (the batch kernel
            // filter-maps binaries out, so feeding them wastes I/O and
            // poisons progress counts); assets upsert straight into the index.
            let (note_paths, asset_paths): (Vec<String>, Vec<String>) = paths
                .into_iter()
                .partition(|p| basalt_types::is_searchable_path(std::path::Path::new(p)));
            let total = note_paths.len() + asset_paths.len();
            let start_time = Instant::now();

            if !asset_paths.is_empty() {
                let mut vault_guard = vault_arc.write();
                for rel in &asset_paths {
                    let abs = Path::new(&vault_path).join(rel);
                    if let Some(info) = basalt_vault::build_asset_info(&abs, Path::new(&vault_path))
                    {
                        vault_guard.asset_index.upsert(info);
                    }
                }
            }
            // Single install point for every indexing entry point. Without it,
            // a cold boot (no redb cache) leaves the search slot None: every
            // feed below is `if let Some(..)`-guarded, so the batch feed is a
            // silent no-op and both `search_files` and `search_content` fail
            // with "search index not ready" for the whole session.
            let index_dir = search_index_dir(&app_handle, &vault_path);
            if !ensure_search_installed(
                &search_arc,
                &index_dir,
                Path::new(&vault_path),
                &note_paths,
            ) {
                return;
            }
            if note_paths.is_empty() {
                if !asset_paths.is_empty() {
                    let mut vault_guard = vault_arc.write();
                    vault_guard.prune_orphan_tags();
                    let state = app_handle.state::<AppState>();
                    crate::app_state::republish_tree_cache(&state, &vault_path);
                    let _ = app_handle.emit(
                        "vault://indexing-complete",
                        IndexingCompletePayload {
                            total,
                            duration_ms: start_time.elapsed().as_millis() as u64,
                        },
                    );
                }
                return;
            }
            let paths = note_paths;

            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }
            // Purge ghost docs (files deleted while the app was closed). The
            // persisted index can only hold documents this run is about to
            // re-feed plus ghosts, because every caller walks the whole vault:
            // reindex_vault and both boot walks are complete, and the mtime
            // sync owns the warm path. A cold boot (lost redb cache) has no
            // mtime map to consult, so the INDEX is the authority on what is
            // stale — it is queried, not guessed at.
            // Must run AFTER ensure_search_installed rebuilds the SearchState.
            {
                let mut search_guard = search_arc.write();
                if let Some(search) = &mut *search_guard {
                    let on_disk: std::collections::HashSet<&str> =
                        paths.iter().map(String::as_str).collect();
                    let ghosts: Vec<String> = search
                        .indexed_paths()
                        .into_iter()
                        .filter(|path| !on_disk.contains(path.as_str()))
                        .collect();
                    for path in &ghosts {
                        let _ = search.remove_document(path);
                    }
                    if !ghosts.is_empty() {
                        let _ = search.commit();
                        eprintln!(
                            "[search] purged {} ghost doc(s) deleted while closed",
                            ghosts.len()
                        );
                    }
                }
            }
            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }

            let _ = app_handle.emit(
                "vault://indexing-progress",
                IndexingProgressPayload {
                    total,
                    indexed: 0,
                    percentage: 0.0,
                    phase: "indexing".into(),
                },
            );

            feed_tantivy(
                &paths,
                &search_arc,
                &token,
                &session_token,
                &is_cancelled,
                &app_handle,
                Path::new(&vault_path),
                |batch: &mut [PreparedNote]| {
                    let mut vault_guard = vault_arc.write();
                    for note in batch {
                        let meta = note.take_resolved_metadata(vault_guard.frontmatter_pool_mut());
                        vault_guard.add_note_metadata(&note.path, meta);
                    }
                },
            );

            // feed_tantivy returns early when the generation changed mid-run;
            // the tail below must not run for a cancelled run (matches the old
            // in-loop `return`).
            if is_cancelled.load(Ordering::Relaxed) || token.is_stale() || session_token.is_stale()
            {
                return;
            }

            // Prune orphan tags and persist VaultDb
            let vault_clone = {
                let mut vault_guard = vault_arc.write();
                vault_guard.prune_orphan_tags();
                // Full cold index: every note and asset is in the vault, so one
                // replay marks the relationships safe for destructive cleanup.
                vault_guard.rebuild_asset_relationships();
                // A rebuild must also SHRINK assets: drop indexed assets whose
                // files are gone or this reindex re-persists them via the tree.
                let on_disk: std::collections::HashSet<String> =
                    paths.iter().chain(asset_paths.iter()).cloned().collect();
                let stale_assets: Vec<String> = vault_guard
                    .asset_index
                    .iter()
                    .filter(|a| !on_disk.contains(&a.path))
                    .map(|a| a.path.clone())
                    .collect();
                for path in stale_assets {
                    vault_guard.asset_index.remove(&path);
                }
                vault_guard.clone()
            };

            // Persist to ACID VaultDb (ADR-052)
            let redb_file = db_path(&app_handle, &vault_path);
            let db_opt = {
                let cached = vault_db_arc.read().clone();
                if cached.is_some() {
                    cached
                } else if let Ok(db) = VaultDb::open_or_create(&redb_file) {
                    *vault_db_arc.write() = Some(db.clone());
                    Some(db)
                } else {
                    None
                }
            };
            if let Some(db) = db_opt {
                if let Err(e) = db.persist_vault(&vault_clone, Path::new(&vault_path)) {
                    eprintln!("[vault-db] fused-index persist failed: {e}");
                }
            }

            let _ = app_handle.emit(
                "vault://indexing-complete",
                IndexingCompletePayload {
                    total,
                    duration_ms: start_time.elapsed().as_millis() as u64,
                },
            );
        })
        .expect("failed to spawn fused indexer thread");
}

/// Asynchronously reconciles disk mtimes against the cached vault in the background.
///
/// Called after a Mode-1 warm boot. Since the cached vault is already loaded in <20ms,
/// this worker checks for any changes that occurred while the app was closed.
/// If no files were modified, it exits in milliseconds with zero disk writes.
pub fn start_background_mtime_sync(
    session: &Arc<VaultSession>,
    app: &AppHandle,
    vault_path: String,
    cached_mtimes: HashMap<String, u64>,
    token: GenerationToken,
) {
    if token.is_stale() || session.is_cancelled.load(Ordering::Relaxed) || session.token.is_stale()
    {
        return;
    }

    let vault_arc = Arc::clone(&session.vault);
    let search_arc = Arc::clone(&session.search);
    let vault_db_arc = Arc::clone(&session.vault_db);
    let is_cancelled = Arc::clone(&session.is_cancelled);
    let session_token = session.token.clone();
    let app_handle = app.clone();

    std::thread::Builder::new()
        .name("mtime-sync".to_string())
        .spawn(move || {
            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }
            let vault_root = Path::new(&vault_path);
            if !vault_root.is_dir() {
                return;
            }
            let start_time = Instant::now();
            let canonical_root = Arc::new(
                basalt_types::path_utils::canonicalize(vault_root)
                    .unwrap_or_else(|_| vault_root.to_path_buf()),
            );
            let vault_root_arc = Arc::new(vault_root.to_path_buf());

            // Parallel mtime check (build_parallel): this walk is the dominant
            // cost of the warm background lane and used to be serial.
            struct MtimeCollector {
                local: Vec<(String, u64)>,
                shared: Arc<std::sync::Mutex<Vec<(String, u64)>>>,
                cancelled: Arc<std::sync::atomic::AtomicBool>,
                is_cancelled: Arc<std::sync::atomic::AtomicBool>,
                token: GenerationToken,
                session_token: GenerationToken,
                vault_root: Arc<std::path::PathBuf>,
                canonical_root: Arc<std::path::PathBuf>,
            }
            impl Drop for MtimeCollector {
                fn drop(&mut self) {
                    if !self.local.is_empty() {
                        if let Ok(mut shared) = self.shared.lock() {
                            shared.append(&mut self.local);
                        }
                    }
                }
            }
            impl ParallelVisitor for MtimeCollector {
                fn visit(&mut self, entry: Result<ignore::DirEntry, ignore::Error>) -> WalkState {
                    if self.cancelled.load(Ordering::Relaxed)
                        || self.is_cancelled.load(Ordering::Relaxed)
                    {
                        return WalkState::Quit;
                    }
                    if self.token.is_stale() || self.session_token.is_stale() {
                        self.cancelled.store(true, Ordering::Relaxed);
                        return WalkState::Quit;
                    }
                    if let Ok(entry) = entry {
                        if entry.file_type().is_some_and(|ft| ft.is_file()) {
                            let path = entry.path();
                            let vault_path = VaultPath::from_fs_path(&self.canonical_root, path)
                                .or_else(|_| VaultPath::from_fs_path(&self.vault_root, path))
                                .ok();
                            if let Some(vp) = vault_path {
                                let current_mtime = mtime_secs(path).unwrap_or(0);
                                self.local.push((vp.into_inner(), current_mtime));
                            }
                        }
                    }
                    WalkState::Continue
                }
            }
            struct MtimeBuilder {
                shared: Arc<std::sync::Mutex<Vec<(String, u64)>>>,
                cancelled: Arc<std::sync::atomic::AtomicBool>,
                is_cancelled: Arc<std::sync::atomic::AtomicBool>,
                token: GenerationToken,
                session_token: GenerationToken,
                vault_root: Arc<std::path::PathBuf>,
                canonical_root: Arc<std::path::PathBuf>,
            }
            impl<'s> ParallelVisitorBuilder<'s> for MtimeBuilder {
                fn build(&mut self) -> Box<dyn ParallelVisitor + 's> {
                    Box::new(MtimeCollector {
                        local: Vec::new(),
                        shared: Arc::clone(&self.shared),
                        cancelled: Arc::clone(&self.cancelled),
                        is_cancelled: Arc::clone(&self.is_cancelled),
                        token: self.token.clone(),
                        session_token: self.session_token.clone(),
                        vault_root: Arc::clone(&self.vault_root),
                        canonical_root: Arc::clone(&self.canonical_root),
                    })
                }
            }
            let shared = Arc::new(std::sync::Mutex::new(Vec::new()));
            let cancelled = Arc::new(std::sync::atomic::AtomicBool::new(false));
            WalkBuilder::new(vault_root)
                .build_parallel()
                .visit(&mut MtimeBuilder {
                    shared: Arc::clone(&shared),
                    cancelled: Arc::clone(&cancelled),
                    is_cancelled: Arc::clone(&is_cancelled),
                    token: token.clone(),
                    session_token: session_token.clone(),
                    vault_root: Arc::clone(&vault_root_arc),
                    canonical_root: Arc::clone(&canonical_root),
                });

            if cancelled.load(Ordering::Relaxed)
                || is_cancelled.load(Ordering::Relaxed)
                || token.is_stale()
                || session_token.is_stale()
            {
                return;
            }

            let mut disk_mtimes: HashMap<String, u64> = HashMap::new();
            let mut disk_files: std::collections::HashSet<String> =
                std::collections::HashSet::new();
            let mut stale_paths: Vec<String> = Vec::new();
            {
                let collected = shared.lock().unwrap_or_else(|e| e.into_inner());
                for (path_str, current_mtime) in collected.iter() {
                    let cached_mtime = cached_mtimes.get(path_str).copied().unwrap_or(0);
                    let is_note = is_searchable_path(Path::new(path_str));
                    if *current_mtime > cached_mtime || (cached_mtime == 0 && !is_note) {
                        stale_paths.push(path_str.clone());
                    }
                    disk_mtimes.insert(path_str.clone(), *current_mtime);
                    disk_files.insert(path_str.clone());
                }
            }

            stale_paths.sort_unstable();

            let has_deletions = cached_mtimes.keys().any(|k| !disk_mtimes.contains_key(k));

            // Recovery install: the warm boot path's open_fast is a best-effort
            // fast path and the cold loader path has none, so a None slot here
            // used to read as "nothing to reconcile"
            // (needs_tantivy_reindex=false) for the rest of the session.
            // Tantivy only ever sees searchable paths — the disk walk above
            // is the full vault (notes + assets) since assets ride this lane.
            let mut note_files: Vec<String> = disk_files
                .iter()
                .filter(|p| is_searchable_path(Path::new(p)))
                .cloned()
                .collect();
            note_files.sort_unstable();
            let index_dir = search_index_dir(&app_handle, &vault_path);
            if cancelled.load(Ordering::Relaxed)
                || is_cancelled.load(Ordering::Relaxed)
                || token.is_stale()
                || session_token.is_stale()
            {
                return;
            }
            let search_installed = ensure_search_installed(
                &search_arc,
                &index_dir,
                Path::new(&vault_path),
                &note_files,
            );

            // Check if Tantivy needs full re-indexing (fresh/empty index or missing documents)
            let needs_tantivy_reindex = {
                let search_guard = search_arc.read();
                if let Some(search) = search_guard.as_ref() {
                    search.is_fresh() || search.doc_count() < note_files.len() as u64
                } else {
                    false
                }
            };

            // Assets ride the same generation: a lost asset index (warm boot) reads as
            // stale even when every mtime matches.
            let assets_synced = {
                let vault_guard = vault_arc.read();
                assets_in_sync(&vault_guard, &disk_files)
            };
            if stale_paths.is_empty() && !has_deletions && !needs_tantivy_reindex && assets_synced {
                return;
            }

            let mut prepared_for_sync = Vec::new();
            let mut assets_changed = false;

            // Changes detected: patch vault in background if notes changed or were deleted
            if !stale_paths.is_empty() || has_deletions || !assets_synced {
                if cancelled.load(Ordering::Relaxed)
                    || is_cancelled.load(Ordering::Relaxed)
                    || token.is_stale()
                    || session_token.is_stale()
                {
                    return;
                }
                // Notes and non-notes part here: only searchable paths go through
                // the parse batch (read_to_string filter-maps binaries out);
                // assets reconcile from the disk-file set instead.
                let note_stale: Vec<String> = stale_paths
                    .iter()
                    .filter(|p| is_searchable_path(Path::new(p)))
                    .cloned()
                    .collect();
                // Read & parse note files concurrently without holding the vault write lock
                let mut prepared = if !note_stale.is_empty() {
                    let mut to_prep = note_stale;
                    to_prep.sort_unstable();
                    basalt_vault::prepare_note_batch(&to_prep, Path::new(&vault_path)).notes
                } else {
                    Vec::new()
                };

                // Acquire write lock only for the instantaneous in-memory graph mutation (<1ms)
                let mut vault_guard = vault_arc.write();
                basalt_vault::apply_incremental_updates(
                    &mut vault_guard,
                    &mut prepared,
                    &disk_mtimes,
                    &cached_mtimes,
                );
                let (added, removed) =
                    reconcile_assets(&mut vault_guard, Path::new(&vault_path), &disk_files);
                // Warm boot hydrates notes from redb with an empty asset index,
                // so the assets just added above have no reverse references.
                // Replay them from the hydrated metadata — otherwise every
                // attachment audits as an orphan and "Clean up" deletes it.
                vault_guard.rebuild_asset_relationships();
                assets_changed = !added.is_empty() || !removed.is_empty();
                prepared_for_sync = prepared;
            }

            // Handle deleted files in search
            if has_deletions {
                let mut search_guard = search_arc.write();
                if let Some(search) = &mut *search_guard {
                    for cached_path in cached_mtimes.keys() {
                        if !disk_mtimes.contains_key(cached_path) {
                            let _ = search.remove_document(cached_path);
                        }
                    }
                }
            }

            // Determine paths to index in Tantivy:
            // If Tantivy needs reindex, index all disk note paths.
            // Otherwise, only index stale paths that changed.
            let tantivy_paths: Vec<String> = if needs_tantivy_reindex {
                note_files
            } else {
                stale_paths
                    .iter()
                    .filter(|p| is_searchable_path(Path::new(p)))
                    .cloned()
                    .collect()
            };

            // Only feed when the install succeeded: every feed site is
            // None-guarded, so feeding a missing slot is a silent no-op —
            // the vault/mtime reconciliation above and the redb sync below
            // stay independent of the search slot.
            if !tantivy_paths.is_empty() && search_installed {
                feed_tantivy(
                    &tantivy_paths,
                    &search_arc,
                    &token,
                    &session_token,
                    &is_cancelled,
                    &app_handle,
                    Path::new(&vault_path),
                    |_batch| {},
                );
            }

            // Sync updates to VaultDb (ADR-052)
            if (!stale_paths.is_empty() || has_deletions)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                let redb_file = db_path(&app_handle, &vault_path);
                let db_opt = {
                    let cached = vault_db_arc.read().clone();
                    if cached.is_some() {
                        cached
                    } else if let Ok(db) = VaultDb::open_or_create(&redb_file) {
                        *vault_db_arc.write() = Some(db.clone());
                        Some(db)
                    } else {
                        None
                    }
                };
                if let Some(db) = db_opt {
                    let vault_guard = vault_arc.read();
                    if let Err(e) = sync_incremental_updates_to_db(
                        &db,
                        &vault_guard,
                        &prepared_for_sync,
                        &disk_mtimes,
                        &cached_mtimes,
                    ) {
                        eprintln!("[vault-db] mtime-sync failed: {e}");
                    }
                }
            }
            if (!stale_paths.is_empty() || has_deletions || assets_changed)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                let state = app_handle.state::<AppState>();
                crate::app_state::republish_tree_cache(&state, &vault_path);
            }

            if (!tantivy_paths.is_empty() || has_deletions)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                let _ = app_handle.emit(
                    "vault://indexing-complete",
                    IndexingCompletePayload {
                        total: tantivy_paths.len(),
                        duration_ms: start_time.elapsed().as_millis() as u64,
                    },
                );
            }
        })
        .expect("failed to spawn mtime sync thread");
}
