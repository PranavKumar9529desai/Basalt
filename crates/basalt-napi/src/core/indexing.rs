use basalt_types::GenerationToken;
use parking_lot::RwLock;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::cache::search_index_dir;
use crate::core::session::VaultSession;
use basalt_types::{is_searchable_path, VaultPath};
use basalt_vault::indexer::FileStamp;
use basalt_vault::{
    apply_incremental_updates_exact, assets_in_sync, prepare_note_batch, reconcile_assets,
    sync_incremental_updates_to_db, sync_incremental_updates_to_db_exact, PreparedNote,
};
use ignore::{ParallelVisitor, ParallelVisitorBuilder, WalkBuilder, WalkState};
use serde::Serialize;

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

/// Parallel directory walks are I/O-bound and overlap the UI's cores; cap
/// them at `cores.min(4)` instead of letting `ignore` spawn one thread per
/// available core on large machines.
pub(crate) fn index_walk_threads() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2)
        .clamp(1, 4)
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

/// What a background mtime pass should do once it has walked the vault and
/// classified every file (the stamp gate, ADR-0140/16).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MtimeSyncPlan {
    /// Exact stamps exist for the vault and every file matches them, nothing
    /// was deleted, tantivy is current and assets are in sync — the pass is
    /// done (bar a dirs-changed republish) with zero disk writes.
    EarlyReturn,
    /// Anything else, including the first exact-stamp boot (no cached stamps
    /// at all): reconcile, then seed/persist the stamps table so the next
    /// pass can take the early return.
    SeedAndSync,
}

/// Per-file staleness: exact-stamp compare when a cached stamp exists,
/// otherwise seconds inequality — an edit moving mtime backwards is still
/// a change.
fn stamp_is_stale(
    cached_stamp: Option<&FileStamp>,
    disk_stamp: &FileStamp,
    disk_mtime_secs: u64,
    cached_mtime_secs: u64,
) -> bool {
    match cached_stamp {
        Some(cached) => cached != disk_stamp,
        None => disk_mtime_secs != cached_mtime_secs,
    }
}

/// The stamp gate as a pure plan: identical inputs always take the same
/// branch, and the match/absent cases are unit-tested directly.
fn mtime_sync_plan(
    use_exact: bool,
    stale_paths_empty: bool,
    has_deletions: bool,
    needs_tantivy_reindex: bool,
    assets_synced: bool,
) -> MtimeSyncPlan {
    if use_exact && stale_paths_empty && !has_deletions && !needs_tantivy_reindex && assets_synced {
        MtimeSyncPlan::EarlyReturn
    } else {
        MtimeSyncPlan::SeedAndSync
    }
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
                let should_commit = {
                    let mut search_guard = search_slot.write();
                    if let Some(search) = &mut *search_guard {
                        let _ = search.update_batch(prepared_batch.iter().map(|note| {
                            (
                                note.path.as_str(),
                                basalt_search::SearchUpdate::Prepared {
                                    body: &note.content,
                                    kind: note.leaf_kind,
                                    tags: &note.tags,
                                },
                            )
                        }));
                        docs_since_commit += prepared_batch.len();
                        if docs_since_commit >= COMMIT_INTERVAL_DOCS {
                            docs_since_commit = 0;
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    }
                };
                if should_commit {
                    // Inner commit_lock/writer mutex serialize commits; holding
                    // only a read lock lets Nucleo/content readers proceed.
                    let search_guard = search_slot.read();
                    if let Some(search) = search_guard.as_ref() {
                        let _ = search.commit();
                    }
                }
            },
        )
        .0;
        pending = next_parsed;

        indexed += prepared_batch.len();
        emit_indexing_progress_throttled(&mut last_emit, total, indexed, "indexing");

        // Adaptive yield: keep batch iterations bounded at ~1 per 5ms so
        // concurrent IPC/UI reads always get a slot, but never sleep longer
        // than the work already took.
        let elapsed = batch_start.elapsed();
        let floor = Duration::from_millis(YIELD_SLEEP_MS);
        if elapsed < floor {
            std::thread::sleep(floor - elapsed);
        }
    }

    let search_guard = search_slot.read();
    if let Some(search) = search_guard.as_ref() {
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
/// to keep the core→renderer event channel from saturating during 25k vault indexing.
pub(crate) fn emit_indexing_progress_throttled(
    last_emit: &mut Instant,
    total: usize,
    indexed: usize,
    phase: &str,
) {
    if last_emit.elapsed() >= Duration::from_millis(PROGRESS_THROTTLE_MS) || indexed >= total {
        let percentage = ((indexed as f64 / total as f64) * 100.0).min(100.0);
        crate::events::emit(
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
    let change_publisher = Arc::clone(&session.change_publisher);
    std::thread::Builder::new()
        .name("fused-indexer".to_string())
        .spawn(move || {
            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }
            // Bulk loaders publish nothing per note: one `vault://indexing-complete`
            // covers the whole run, and per-note batches would flood the renderer.
            let _app_guard = change_publisher.suspend_app();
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
                        vault_guard.upsert_asset(info);
                    }
                }
            }
            // Single install point for every indexing entry point. Without it,
            // a cold boot (no redb cache) leaves the search slot None: every
            // feed below is `if let Some(..)`-guarded, so the batch feed is a
            // silent no-op and both `search_files` and `search_content` fail
            // with "search index not ready" for the whole session.
            let index_dir = search_index_dir(&vault_path);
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
                    if session_token.is_stale() {
                        return;
                    }
                    let state = crate::get_state();
                    crate::app_state::republish_tree_cache(state, &vault_path);
                    crate::events::emit(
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
                let indexed = search_arc
                    .read()
                    .as_ref()
                    .map(|search| search.indexed_paths())
                    .unwrap_or_default();
                let on_disk: std::collections::HashSet<&str> =
                    paths.iter().map(String::as_str).collect();
                let ghosts: Vec<String> = indexed
                    .into_iter()
                    .filter(|path| !on_disk.contains(path.as_str()))
                    .collect();
                if !ghosts.is_empty() {
                    {
                        let mut search_guard = search_arc.write();
                        if let Some(search) = &mut *search_guard {
                            for path in &ghosts {
                                let _ = search.remove_document(path);
                            }
                        }
                    }
                    if let Some(search) = search_arc.read().as_ref() {
                        let _ = search.commit();
                    }
                    eprintln!(
                        "[search] purged {} ghost doc(s) deleted while closed",
                        ghosts.len()
                    );
                }
            }
            if token.is_stale() || is_cancelled.load(Ordering::Relaxed) || session_token.is_stale()
            {
                return;
            }

            crate::events::emit(
                "vault://indexing-progress",
                IndexingProgressPayload {
                    total,
                    indexed: 0,
                    percentage: 0.0,
                    phase: "indexing".into(),
                },
            );

            vault_arc.write().begin_note_batch();
            feed_tantivy(
                &paths,
                &search_arc,
                &token,
                &session_token,
                &is_cancelled,
                Path::new(&vault_path),
                |batch: &mut [PreparedNote]| {
                    let mut vault_guard = vault_arc.write();
                    basalt_vault::indexer::reduce_prepared_notes(&mut vault_guard, batch);
                },
            );

            // feed_tantivy returns early when the generation changed mid-run;
            // the tail below must not run for a cancelled run (matches the old
            // in-loop `return`).
            if is_cancelled.load(Ordering::Relaxed) || token.is_stale() || session_token.is_stale()
            {
                return;
            }

            // Prune orphan tags and stale assets under a brief write lock
            // without deep-cloning the entire Vault.
            {
                let on_disk: std::collections::HashSet<&str> = paths
                    .iter()
                    .chain(asset_paths.iter())
                    .map(String::as_str)
                    .collect();
                let mut vault_guard = vault_arc.write();
                vault_guard.end_note_batch();
                // Every note registered incrementally against the already
                // upserted assets, so the by-note index already holds every
                // resolvable edge: arm the cleanup guard without re-running a
                // full-vault relationship replay (O(N) saved on cold index).
                vault_guard.asset_index.mark_relationships_complete();
                // A rebuild must also SHRINK assets: drop indexed assets whose
                // files are gone or this reindex re-persists them via the tree.
                let stale_assets: Vec<String> = vault_guard
                    .asset_index
                    .iter()
                    .filter(|a| !on_disk.contains(a.path.as_str()))
                    .map(|a| a.path.clone())
                    .collect();
                for path in stale_assets {
                    vault_guard.remove_asset(&path);
                }
            }

            // Persist to ACID VaultDb (ADR-052) under a read lock so concurrent
            // readers are never blocked and peak RSS does not spike from a full
            // Vault clone. The slot write guard is held across the open so a
            // concurrent lane cannot open twice.
            let db_opt =
                crate::core::cache::open_vault_db_if_missing(&vault_db_arc, Path::new(&vault_path));
            if let Some(db) = db_opt {
                let vault_guard = vault_arc.read();
                if let Err(e) = db.persist_vault(&vault_guard, Path::new(&vault_path)) {
                    eprintln!("[vault-db] fused-index persist failed: {e}");
                }
            }

            if session_token.is_stale() {
                return;
            }
            crate::events::emit(
                "vault://indexing-complete",
                IndexingCompletePayload {
                    total,
                    duration_ms: start_time.elapsed().as_millis() as u64,
                },
            );
        })
        .expect("failed to spawn fused indexer thread");
}

/// Map a walker entry to its vault-relative path without per-entry filesystem
/// canonicalization: the root was canonicalized once, so stripping the known
/// prefix and validating the relative string is pure string work.
fn relative_walk_path(canonical_root: &Path, vault_root: &Path, path: &Path) -> Option<VaultPath> {
    let relative = path
        .strip_prefix(canonical_root)
        .or_else(|_| path.strip_prefix(vault_root))
        .ok()?;
    VaultPath::new(&relative.to_string_lossy()).ok()
}

/// Asynchronously reconciles disk mtimes against the cached vault in the background.
///
/// Called after a Mode-1 warm boot. Since the cached vault is already loaded in <20ms,
/// this worker checks for any changes that occurred while the app was closed.
/// If no files were modified, it exits in milliseconds with zero disk writes.
///
/// `completion`, when supplied, is the caller's settle callback (the watcher
/// resync lane): ownership transfers to the mtime thread, which invokes it
/// when the work actually ends — not when this function returns after
/// spawning. It is invoked exactly once: by the mtime thread's completion
/// guard on the handed-off path, or synchronously here on every other path
/// (stale token, spawn failure). Returns true when ownership transferred
/// (the callback has not run yet); the caller must not invoke it again
/// while work is running when handed off.
pub fn start_background_mtime_sync(
    session: &Arc<VaultSession>,
    vault_path: String,
    cached_mtimes: HashMap<String, u64>,
    token: GenerationToken,
    completion: Option<Arc<dyn Fn() + Send + Sync>>,
) -> bool {
    fn invoke_completion(completion: &Option<Arc<dyn Fn() + Send + Sync>>) {
        if let Some(callback) = completion {
            callback();
        }
    }

    if token.is_stale() || session.is_cancelled.load(Ordering::Relaxed) || session.token.is_stale()
    {
        invoke_completion(&completion);
        return false;
    }

    let vault_arc = Arc::clone(&session.vault);
    let search_arc = Arc::clone(&session.search);
    let vault_db_arc = Arc::clone(&session.vault_db);
    let change_publisher = Arc::clone(&session.change_publisher);
    let is_cancelled = Arc::clone(&session.is_cancelled);
    let session_token = session.token.clone();

    struct CompletionGuard(Option<Arc<dyn Fn() + Send + Sync>>);
    impl Drop for CompletionGuard {
        fn drop(&mut self) {
            invoke_completion(&self.0);
        }
    }

    let completion_flag = completion.clone();
    match std::thread::Builder::new()
        .name("mtime-sync".to_string())
        .spawn(move || {
            let _completion_guard = CompletionGuard(completion);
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
                local: Vec<(String, u64, FileStamp)>,
                local_dirs: Vec<String>,
                shared: Arc<std::sync::Mutex<Vec<(String, u64, FileStamp)>>>,
                shared_dirs: Arc<std::sync::Mutex<Vec<String>>>,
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
                    if !self.local_dirs.is_empty() {
                        if let Ok(mut shared_dirs) = self.shared_dirs.lock() {
                            shared_dirs.append(&mut self.local_dirs);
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
                            let vault_path =
                                relative_walk_path(&self.canonical_root, &self.vault_root, path);
                            if let Some(vp) = vault_path {
                                let stamp =
                                    basalt_vault::indexer::file_stamp(path).unwrap_or(FileStamp {
                                        mtime_ns: 0,
                                        size: 0,
                                    });
                                let current_mtime = stamp.mtime_ns / 1_000_000_000;
                                self.local.push((vp.into_inner(), current_mtime, stamp));
                            }
                        } else if entry.depth() > 0
                            && entry.file_type().is_some_and(|ft| ft.is_dir())
                        {
                            let path = entry.path();
                            let vault_path =
                                relative_walk_path(&self.canonical_root, &self.vault_root, path);
                            if let Some(vp) = vault_path {
                                self.local_dirs.push(vp.into_inner());
                            }
                        }
                    }
                    WalkState::Continue
                }
            }
            struct MtimeBuilder {
                shared: Arc<std::sync::Mutex<Vec<(String, u64, FileStamp)>>>,
                shared_dirs: Arc<std::sync::Mutex<Vec<String>>>,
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
                        local_dirs: Vec::new(),
                        shared: Arc::clone(&self.shared),
                        shared_dirs: Arc::clone(&self.shared_dirs),
                        cancelled: Arc::clone(&self.cancelled),
                        is_cancelled: Arc::clone(&self.is_cancelled),
                        token: self.token.clone(),
                        session_token: self.session_token.clone(),
                        vault_root: Arc::clone(&self.vault_root),
                        canonical_root: Arc::clone(&self.canonical_root),
                    })
                }
            }
            // Stamp baseline + cached stamps are captured BEFORE the walk:
            // the baseline is the sequence snapshot the boot-seeding merge
            // compares against, so any stamp row a commit writes after this
            // point (lane save, watcher batch) is provably newer than the
            // walk snapshot and survives the merge untouched.
            let (cached_stamps, stamp_baseline) =
                crate::core::cache::open_vault_db_if_missing(&vault_db_arc, Path::new(&vault_path))
                    .map(|db| {
                        (
                            db.get_all_stamps().unwrap_or_default(),
                            // A failed read is no guard at all: `None` runs
                            // unguarded instead of treating every row as newer.
                            db.stamp_seq_baseline().ok(),
                        )
                    })
                    .unwrap_or_default();

            let shared = Arc::new(std::sync::Mutex::new(Vec::new()));
            let shared_dirs = Arc::new(std::sync::Mutex::new(Vec::new()));
            let cancelled = Arc::new(std::sync::atomic::AtomicBool::new(false));
            WalkBuilder::new(vault_root)
                .threads(index_walk_threads())
                .filter_entry(|e| {
                    e.depth() == 0
                        || !(e.file_name().to_string_lossy() == "node_modules"
                            && e.file_type().is_some_and(|t| t.is_dir()))
                })
                .build_parallel()
                .visit(&mut MtimeBuilder {
                    shared: Arc::clone(&shared),
                    shared_dirs: Arc::clone(&shared_dirs),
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

            let use_exact = !cached_stamps.is_empty();

            let collected = std::mem::take(&mut *shared.lock().unwrap_or_else(|e| e.into_inner()));
            let count = collected.len();
            // Skip allocating `disk_mtimes` on the exact-stamp path: `disk_stamps`
            // already holds the complete disk key set.
            let mut disk_mtimes: HashMap<String, u64> = if use_exact {
                HashMap::new()
            } else {
                HashMap::with_capacity(count)
            };
            let mut disk_stamps: HashMap<String, FileStamp> = HashMap::with_capacity(count);
            let mut disk_files: std::collections::HashSet<String> =
                std::collections::HashSet::with_capacity(count);
            let mut stale_paths: Vec<String> = Vec::new();
            for (path_str, current_mtime, stamp) in collected {
                let cached_mtime = cached_mtimes.get(&path_str).copied().unwrap_or(0);
                let is_note = is_searchable_path(Path::new(&path_str));
                // Exact-stamp compare when a cached stamp exists
                // (ADR-0140/16); otherwise seconds inequality — an
                // edit moving mtime backwards is still a change.
                let stale = stamp_is_stale(
                    cached_stamps.get(&path_str),
                    &stamp,
                    current_mtime,
                    cached_mtime,
                );
                if stale || (cached_mtime == 0 && !is_note) {
                    stale_paths.push(path_str.clone());
                }
                if !use_exact {
                    disk_mtimes.insert(path_str.clone(), current_mtime);
                }
                disk_stamps.insert(path_str.clone(), stamp);
                disk_files.insert(path_str);
            }

            stale_paths.sort_unstable();

            let has_deletions = cached_mtimes.keys().any(|k| !disk_stamps.contains_key(k));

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
            let index_dir = search_index_dir(&vault_path);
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
            let dirs_changed = {
                let mut dirs = shared_dirs.lock().unwrap_or_else(|e| e.into_inner());
                let disk_dirs = std::mem::take(&mut *dirs);
                vault_arc.write().set_empty_dirs(disk_dirs)
            };

            let assets_synced = {
                let vault_guard = vault_arc.read();
                assets_in_sync(&vault_guard, &disk_files)
            };
            if mtime_sync_plan(
                use_exact,
                stale_paths.is_empty(),
                has_deletions,
                needs_tantivy_reindex,
                assets_synced,
            ) == MtimeSyncPlan::EarlyReturn
            {
                if dirs_changed
                    && !is_cancelled.load(Ordering::Relaxed)
                    && token.is_current()
                    && session_token.is_current()
                {
                    let state = crate::get_state();
                    crate::app_state::republish_tree_cache(state, &vault_path);
                    change_publisher.record_external(vec![basalt_types::VaultChange {
                        path: String::new(),
                        old_path: None,
                        kind: basalt_types::VaultChangeKind::Modified,
                        mtime: None,
                        tags_changed: false,
                        links_changed: false,
                        structural: true,
                    }]);
                }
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
                if use_exact {
                    apply_incremental_updates_exact(&mut vault_guard, &mut prepared, &disk_stamps);
                } else {
                    basalt_vault::apply_incremental_updates(
                        &mut vault_guard,
                        &mut prepared,
                        &disk_mtimes,
                        &cached_mtimes,
                    );
                }
                if !assets_synced {
                    let (added, removed) =
                        reconcile_assets(&mut vault_guard, Path::new(&vault_path), &disk_files);
                    assets_changed = !added.is_empty() || !removed.is_empty();
                }
                prepared_for_sync = prepared;
            }

            // Handle deleted files in search
            if has_deletions {
                let mut search_guard = search_arc.write();
                if let Some(search) = &mut *search_guard {
                    for cached_path in cached_mtimes.keys() {
                        if !disk_stamps.contains_key(cached_path) {
                            let _ = search.remove_document(cached_path);
                        }
                    }
                }
            }

            // Determine paths to index in Tantivy:
            // If Tantivy needs reindex, index all disk note paths.
            // Otherwise, drop `note_files` immediately and index only stale paths.
            let tantivy_paths: Vec<String> = if needs_tantivy_reindex {
                note_files
            } else {
                drop(note_files);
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
                    Path::new(&vault_path),
                    |_batch| {},
                );
            }

            // Sync updates to VaultDb (ADR-052). Runs also on the first
            // exact-stamp boot (empty stamps table) to seed the stamps.
            if (!stale_paths.is_empty() || has_deletions || !use_exact)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                let db_opt = crate::core::cache::open_vault_db_if_missing(
                    &vault_db_arc,
                    Path::new(&vault_path),
                );
                if let Some(db) = db_opt {
                    let sync_result = {
                        let vault_guard = vault_arc.read();
                        if use_exact {
                            sync_incremental_updates_to_db_exact(
                                &db,
                                &vault_guard,
                                &prepared_for_sync,
                                &disk_stamps,
                                &cached_stamps,
                                stamp_baseline.as_ref(),
                            )
                        } else {
                            sync_incremental_updates_to_db(
                                &db,
                                &vault_guard,
                                &prepared_for_sync,
                                &disk_mtimes,
                                &cached_mtimes,
                                stamp_baseline.as_ref(),
                            )
                        }
                    };
                    if let Err(e) = sync_result {
                        eprintln!("[vault-db] mtime-sync failed: {e}");
                    } else if let Err(e) =
                        db.replace_stamps_merging(&disk_stamps, stamp_baseline.as_ref())
                    {
                        eprintln!("[vault-db] stamp merge failed: {e}");
                    }
                }
            }
            if (!stale_paths.is_empty() || has_deletions || assets_changed || dirs_changed)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                let state = crate::get_state();
                crate::app_state::republish_tree_cache(state, &vault_path);
                if dirs_changed {
                    change_publisher.record_external(vec![basalt_types::VaultChange {
                        path: String::new(),
                        old_path: None,
                        kind: basalt_types::VaultChangeKind::Modified,
                        mtime: None,
                        tags_changed: false,
                        links_changed: false,
                        structural: true,
                    }]);
                }
            }

            if (!tantivy_paths.is_empty() || has_deletions)
                && !is_cancelled.load(Ordering::Relaxed)
                && token.is_current()
                && session_token.is_current()
            {
                crate::events::emit(
                    "vault://indexing-complete",
                    IndexingCompletePayload {
                        total: tantivy_paths.len(),
                        duration_ms: start_time.elapsed().as_millis() as u64,
                    },
                );
            }
        }) {
        Ok(_join) => true,
        Err(error) => {
            eprintln!("[mtime-sync] failed to spawn mtime sync thread: {error}");
            invoke_completion(&completion_flag);
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stamp(mtime_ns: u64, size: u64) -> FileStamp {
        FileStamp { mtime_ns, size }
    }

    #[test]
    fn relative_walk_path_strips_the_root_without_touching_the_filesystem() {
        let root = Path::new("/definitely/missing/vault");
        let entry = root.join("notes/a.md");
        assert_eq!(
            relative_walk_path(root, root, &entry)
                .expect("relative path")
                .as_str(),
            "notes/a.md"
        );
    }

    #[test]
    fn matching_stamp_takes_early_return_plan() {
        let cached = stamp(1_700_000_000_000_000_000, 42);
        assert!(!stamp_is_stale(
            Some(&cached),
            &cached,
            1_700_000_000,
            1_700_000_000
        ));
        assert_eq!(
            mtime_sync_plan(
                /* use_exact */ true, /* stale_paths_empty */ true,
                /* has_deletions */ false, /* needs_tantivy_reindex */ false,
                /* assets_synced */ true,
            ),
            MtimeSyncPlan::EarlyReturn
        );
    }

    #[test]
    fn absent_stamps_seed_and_sync_even_when_mtimes_match() {
        // No cached stamp row for the path: seconds compare decides, and a
        // matching mtime is not stale — but the vault has no stamps table
        // yet (use_exact=false), so the pass must seed+sync, not return early.
        assert!(!stamp_is_stale(
            None,
            &stamp(1, 1),
            1_700_000_000,
            1_700_000_000
        ));
        assert!(stamp_is_stale(
            None,
            &stamp(1, 1),
            1_700_000_001,
            1_700_000_000
        ));
        assert_eq!(
            mtime_sync_plan(
                /* use_exact */ false, /* stale_paths_empty */ true,
                /* has_deletions */ false, /* needs_tantivy_reindex */ false,
                /* assets_synced */ true,
            ),
            MtimeSyncPlan::SeedAndSync
        );
    }

    #[test]
    fn differing_stamp_is_stale_and_blocks_early_return() {
        let cached = stamp(100, 10);
        assert!(stamp_is_stale(Some(&cached), &stamp(200, 10), 0, 0));
        assert!(stamp_is_stale(Some(&cached), &stamp(100, 11), 0, 0));
        assert_eq!(
            mtime_sync_plan(true, false, false, false, true),
            MtimeSyncPlan::SeedAndSync
        );
        assert_eq!(
            mtime_sync_plan(true, true, true, false, true),
            MtimeSyncPlan::SeedAndSync
        );
        assert_eq!(
            mtime_sync_plan(true, true, false, true, true),
            MtimeSyncPlan::SeedAndSync
        );
        assert_eq!(
            mtime_sync_plan(true, true, false, false, false),
            MtimeSyncPlan::SeedAndSync
        );
    }

    /// The save-stamp seam end to end: a stamp row written by a save (the
    /// `sync_note_to_db` leg) round-trips through VaultDb and compares
    /// equal against the file on disk, so the next warm pass classifies
    /// the file fresh on the exact path instead of falling back to the
    /// seconds compare reserved for stamp-less rows.
    #[test]
    fn stamp_written_by_a_save_takes_the_exact_path() {
        let dir = tempfile::tempdir().unwrap();
        let abs = dir.path().join("note.md");
        std::fs::write(&abs, "# saved by the app").unwrap();

        let db = basalt_vault::VaultDb::open_or_create(&dir.path().join("vault.redb")).unwrap();
        let stamp = basalt_vault::indexer::file_stamp(&abs).expect("stamp for saved file");
        db.upsert_note_with_stamp(
            "note.md",
            stamp.mtime_ns / 1_000_000_000,
            Some(stamp),
            &basalt_types::FileMetadata::new(),
            None,
        )
        .unwrap();

        let cached = db.get_all_stamps().unwrap();
        let on_disk = basalt_vault::indexer::file_stamp(&abs).unwrap();
        let cached_mtime = db.get_mtime("note.md").unwrap().unwrap();
        assert!(
            !stamp_is_stale(
                cached.get("note.md"),
                &on_disk,
                on_disk.mtime_ns / 1_000_000_000,
                cached_mtime,
            ),
            "the saved file is fresh against its stamp row"
        );
        assert_eq!(
            mtime_sync_plan(!cached.is_empty(), true, false, false, true),
            MtimeSyncPlan::EarlyReturn,
            "with the stamp row present the plan is the exact early return"
        );
    }
}
