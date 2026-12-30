use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_types::{is_searchable_path, VaultPath};
use basalt_vault::watcher::VaultWatcher;

use crate::app_state::AppState;
use crate::core::session::VaultSession;

/// Periodically flushes pending search index updates (Tantivy commits).
///
/// Tantivy commits are expensive (~10-50ms), so writes to the index via
/// the typed `update`/`remove_document` seam are buffered in memory and marked
/// pending. This flusher runs on a background thread and ensures that
/// pending index updates are committed once they have been idle for
/// `IDLE_COMMIT_DELAY`. Runs for the lifetime of the app; each tick is
/// a cheap no-op while nothing is pending.
///
/// One process-wide loop: every tick re-reads the active `session.search`
/// slot, so a single flusher covers every vault install and switch.
pub fn start_search_flusher(_state: &AppState) {
    static FLUSHER: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    FLUSHER.get_or_init(|| {
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            // A panic here used to end the flusher thread for the rest of the
            // session with no signal. Keep the loop alive and report it.
            let tick = std::panic::AssertUnwindSafe(|| {
                let state = crate::get_state();
                if let Ok(session) = state.session() {
                    if !session.is_cancelled.load(Ordering::Relaxed) && session.token.is_current() {
                        // Flush is interior-synchronized on SearchState: a read
                        // lock lets concurrent queries continue while pending
                        // updates commit instead of blocking every reader.
                        let guard = session.search.read();
                        if let Some(search) = guard.as_ref() {
                            let _ = search.flush_if_due();
                        }
                    }
                }
            });
            if std::panic::catch_unwind(tick).is_err() {
                eprintln!("[search] flusher tick panicked; continuing");
            }
        });
    });
}

struct WatcherContext {
    write_state: crate::core::write_choke::WriteState,
    plugins_slot: Arc<parking_lot::Mutex<Option<(String, basalt_plugin_host::PluginHost)>>>,
    plugins_active: Arc<std::sync::atomic::AtomicBool>,
    change_publisher: Arc<crate::core::change::ChangePublisher>,
}

/// Single-flight lane with a pending bit: a kick during a run schedules
/// exactly one rerun instead of being dropped, and repeated kicks during
/// the run collapse into that one pending rerun.
struct PendingLane {
    state: parking_lot::Mutex<PendingLaneState>,
}

#[derive(Default)]
struct PendingLaneState {
    running: bool,
    pending: bool,
}

impl PendingLane {
    fn new() -> Self {
        Self {
            state: parking_lot::Mutex::new(PendingLaneState::default()),
        }
    }

    /// Claim the run, or mark pending if a run is already in flight.
    /// Returns `true` when the caller owns the run and should start it.
    fn kick(&self) -> bool {
        let mut state = self.state.lock();
        if state.running {
            state.pending = true;
            false
        } else {
            state.running = true;
            true
        }
    }

    /// End a run. Returns `true` when a kick arrived during the run and
    /// one rerun is claimed (the lane stays running); `false` when the
    /// lane goes idle.
    fn finish(&self) -> bool {
        let mut state = self.state.lock();
        if state.pending {
            state.pending = false;
            true
        } else {
            state.running = false;
            false
        }
    }

    /// Drop running and pending state (spawn failure): the lane goes idle
    /// so a later kick can claim a fresh run.
    fn clear(&self) {
        let mut state = self.state.lock();
        state.running = false;
        state.pending = false;
    }
}

/// Ingests an external watcher change batch: parses modified notes across Rayon worker
/// threads, updates Tantivy search, flushes to VaultDb in a single ACID transaction,
/// and emits a consolidated batch event to the renderer.
type WatcherUpsert = (
    usize,
    u64,
    Option<u64>,
    Option<basalt_vault::indexer::FileStamp>,
    basalt_types::FileMetadata,
);

struct ClassifiedBatch {
    upsert_paths: Vec<String>,
    removals: Vec<String>,
    asset_upserts: Vec<(String, PathBuf)>,
    asset_removals: Vec<String>,
    dir_upserts: Vec<String>,
    plugin_events: Vec<(String, String)>,
    needs_tree_refresh: bool,
}

fn classify_batch_paths(
    write_state: &crate::core::write_choke::WriteState,
    batch: &[(PathBuf, bool)],
) -> ClassifiedBatch {
    let mut upsert_paths = Vec::new();
    let mut removals = Vec::new();
    let mut asset_upserts = Vec::new();
    let mut asset_removals = Vec::new();
    let mut dir_upserts = Vec::new();
    let mut plugin_events = Vec::new();
    let mut needs_tree_refresh = false;

    let session = write_state.session.upgrade();
    if let Some(session) = session.as_ref() {
        session.prune_self_writes();
    }
    for (changed_path, refresh) in batch {
        let Ok(path_id) = VaultPath::new(&changed_path.to_string_lossy()) else {
            continue;
        };
        let path_str = path_id.as_str();
        let abs_path = path_id.to_fs_path(&write_state.vault_path);

        // Suppress notifications for app-initiated writes tracked in the
        // bounded TTL map (exact path or renamed-folder prefix). Detached
        // plugin handles without a session fall back to the legacy set.
        let suppressed = match session.as_ref() {
            Some(session) => session.take_self_write_path(&abs_path),
            None => write_state.self_writes.lock().remove(&abs_path),
        };
        if suppressed {
            continue;
        }

        let exists = abs_path.exists();
        if exists && abs_path.is_dir() {
            dir_upserts.push(path_str.to_string());
        } else if is_searchable_path(Path::new(path_str)) {
            if exists {
                upsert_paths.push(path_str.to_string());
            } else {
                removals.push(path_str.to_string());
            }
        } else if exists {
            asset_upserts.push((path_str.to_string(), abs_path));
        } else {
            asset_removals.push(path_str.to_string());
        }

        if *refresh {
            needs_tree_refresh = true;
        }

        let event_name = if exists {
            "vault:modify"
        } else {
            "vault:delete"
        };
        plugin_events.push((
            event_name.to_string(),
            serde_json::json!({ "path": path_str }).to_string(),
        ));
    }

    ClassifiedBatch {
        upsert_paths,
        removals,
        asset_upserts,
        asset_removals,
        dir_upserts,
        plugin_events,
        needs_tree_refresh,
    }
}

fn apply_watcher_batch(ctx: &WatcherContext, batch: &[(PathBuf, bool)]) {
    let mut classified = classify_batch_paths(&ctx.write_state, batch);
    classified.upsert_paths.sort_unstable();
    let mut prepared_notes = if !classified.upsert_paths.is_empty() {
        basalt_vault::prepare_note_batch(&classified.upsert_paths, &ctx.write_state.vault_path)
            .notes
    } else {
        Vec::new()
    };

    let has_notes = !prepared_notes.is_empty() || !classified.removals.is_empty();
    let has_assets = !classified.asset_upserts.is_empty() || !classified.asset_removals.is_empty();
    let has_dirs = !classified.dir_upserts.is_empty();

    // Per-note relevance, captured before the vault is mutated. A batch-wide
    // flag would mark every note as a tag/link change when one note changed.
    // The same pre-mutation read captures which removals are real (metadata /
    // asset-index members) so ghost removals emit nothing downstream
    // (ADR-0140 §17), and whether asset relationships were complete before
    // the batch (incremental maintenance preserves completeness).
    let mut note_deltas: Vec<(bool, bool, bool)> = Vec::new();
    let mut live_removals: std::collections::HashSet<&str> = std::collections::HashSet::new();
    let mut live_asset_removals: std::collections::HashSet<&str> = std::collections::HashSet::new();
    let mut relationships_complete = false;
    if has_notes || has_assets || has_dirs {
        let vault = ctx.write_state.vault.read();
        relationships_complete = vault.asset_index.relationships_rebuilt();
        if has_notes {
            note_deltas = prepared_notes
                .iter()
                .map(|note| match (&note.meta, vault.metadata(&note.path)) {
                    (Some(meta), Some(old)) => (
                        true,
                        old.tags() != meta.tags,
                        old.links() != meta.links || old.embeds() != meta.embeds,
                    ),
                    (Some(_), None) => (false, true, true),
                    (None, _) => (false, false, false),
                })
                .collect();
        }
        for path in &classified.removals {
            if vault.metadata(path).is_some() {
                live_removals.insert(path.as_str());
            }
        }
        for path in &classified.asset_removals {
            if vault.asset_index.get(path).is_some() {
                live_asset_removals.insert(path.as_str());
            }
        }
    }
    let links_changed = note_deltas.iter().any(|delta| delta.2);
    // A batch of only ghost removals changes nothing live: no body-cache
    // invalidation storm, no body-revision bump, no DB transaction.
    let has_live_note_changes = !prepared_notes.is_empty() || !live_removals.is_empty();

    if has_notes || has_assets || has_dirs {
        {
            let mut vault = ctx.write_state.vault.write();
            let _app_guard = ctx.change_publisher.suspend_app();
            vault.begin_note_batch();
            for dir in &classified.dir_upserts {
                vault.add_empty_dir(dir);
            }
            basalt_vault::indexer::reduce_prepared_notes(&mut vault, &mut prepared_notes);
            for path in &classified.removals {
                vault.remove_note(path);
                if let Some(parent) = std::path::Path::new(path)
                    .parent()
                    .and_then(|p| p.to_str())
                    .filter(|p| !p.is_empty())
                {
                    if ctx.write_state.vault_path.join(parent).is_dir() {
                        vault.add_empty_dir(parent);
                    }
                }
            }
            for (_rel_path, abs_path) in &classified.asset_upserts {
                if let Some(info) =
                    basalt_vault::build_asset_info(abs_path, &ctx.write_state.vault_path)
                {
                    vault.upsert_asset(info);
                }
            }
            for path in &classified.asset_removals {
                vault.remove_asset(path);
                vault.remove_empty_dir_prefix(path);
                if let Some(parent) = std::path::Path::new(path)
                    .parent()
                    .and_then(|p| p.to_str())
                    .filter(|p| !p.is_empty())
                {
                    if ctx.write_state.vault_path.join(parent).is_dir() {
                        vault.add_empty_dir(parent);
                    }
                }
            }
            vault.end_note_batch();
            // Asset edges are maintained incrementally (ADR-0140 §53): note
            // registration replaces the note's embed/link set in the by-note
            // index (dropping stale reverse refs), and an asset arriving in
            // this same batch flushes the pending refs that resolve to it
            // at upsert. No whole-vault replay runs here; when the index
            // was complete before the batch, incremental maintenance keeps
            // it complete (asset upserts clear the marker, so restore it).
            if (has_assets || links_changed) && relationships_complete {
                vault.asset_index.mark_relationships_complete();
            }
        }
        if has_live_note_changes {
            let session = ctx.write_state.session.upgrade();
            for note in &prepared_notes {
                ctx.write_state.body_cache.invalidate(&note.path);
                if let Some(session) = session.as_ref() {
                    session.bump_note_revision(&note.path);
                }
            }
            for path in &classified.removals {
                if live_removals.contains(path.as_str()) {
                    ctx.write_state.body_cache.invalidate(path);
                    if let Some(session) = session.as_ref() {
                        session.bump_note_revision(path);
                    }
                }
            }
            ctx.write_state
                .body_revision
                .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
        }
        if !live_removals.is_empty() || !live_asset_removals.is_empty() {
            if let Some(db) = ctx.write_state.workspace_db.read().clone() {
                let mut removed_paths =
                    Vec::with_capacity(live_removals.len() + live_asset_removals.len());
                removed_paths.extend(
                    classified
                        .removals
                        .iter()
                        .filter(|p| live_removals.contains(p.as_str()))
                        .cloned(),
                );
                removed_paths.extend(
                    classified
                        .asset_removals
                        .iter()
                        .filter(|p| live_asset_removals.contains(p.as_str()))
                        .cloned(),
                );
                if let Err(error) = db.delete_file_view_states(&removed_paths) {
                    eprintln!("[view_state] failed to evict watcher removals: {error}");
                }
                for path in &classified.asset_removals {
                    if !live_asset_removals.contains(path.as_str()) {
                        continue;
                    }
                    if let Err(error) = db.delete_file_view_state_prefix(path) {
                        eprintln!("[view_state] failed to evict removed prefix {path}: {error}");
                    }
                }
            }
        }
        if has_notes {
            {
                let mut guard = ctx.write_state.search.write();
                if let Some(search) = &mut *guard {
                    // Typed seam (ADR-0140 §14): `prepare_note_batch` output
                    // is already projected (canvas/drawing/kanban bodies
                    // extracted, leaf kind authoritative) — pass Prepared
                    // verbatim through the batch entry point.
                    let _ = search.update_batch(prepared_notes.iter().map(|note| {
                        (
                            note.path.as_str(),
                            basalt_search::SearchUpdate::Prepared {
                                body: &note.content,
                                kind: note.leaf_kind,
                                tags: &note.tags,
                            },
                        )
                    }));
                    for path in &classified.removals {
                        if live_removals.contains(path.as_str()) {
                            let _ = search.remove_document(path);
                        }
                    }
                }
            }
            // Pending flush only needs &self; take a read lock so queries and
            // other read-lock flushes are never blocked behind this commit.
            let guard = ctx.write_state.search.read();
            if let Some(search) = guard.as_ref() {
                let _ = search.flush_if_due();
            }
        }
    }

    // Atomically commit all upserts and deletions to VaultDb in exactly 1 write transaction / 1 fsync.
    if has_live_note_changes {
        let db_opt = crate::core::write_choke::resolve_or_open_vault_db(
            &ctx.write_state.vault_db,
            &ctx.write_state.vault_path,
        );
        if let Some(db) = &db_opt {
            // Snapshot the metadata and frontmatter pool under one short read
            // lock, then drop it BEFORE the redb write transaction so readers
            // are never blocked on disk/database I/O.
            let (owned_upserts, pool_delta, pool_len, arena_len) = {
                let upserts: Vec<WatcherUpsert> = {
                    let vault = ctx.write_state.vault.read();
                    prepared_notes
                        .iter()
                        .enumerate()
                        .filter_map(|(index, note)| {
                            let meta = vault.file_metadata(&note.path)?;
                            let abs = ctx.write_state.vault_path.join(&note.path);
                            let (mtime, ctime) =
                                if let Some((m, c)) = vault.get_timestamps(&note.path) {
                                    (m.unwrap_or(0), c)
                                } else {
                                    let (m, c) = basalt_vault::tree::path_timestamps(&abs);
                                    (m.unwrap_or(0), c)
                                };
                            // Exact stamp from disk, written in the same transaction
                            // as the note rows (watcher-observed writes stamp
                            // identically to app saves).
                            let stamp = basalt_vault::indexer::file_stamp(&abs);
                            Some((index, mtime, ctime, stamp, meta))
                        })
                        .collect()
                };
                let (delta, pool_len, arena_len) = ctx
                    .write_state
                    .frontmatter_pool_delta(upserts.iter().map(|(_, _, _, _, meta)| meta));
                (upserts, delta, pool_len, arena_len)
            };
            let batch_tuples: Vec<basalt_vault::db::StampedUpsert<'_>> = owned_upserts
                .iter()
                .map(|(index, mtime, ctime, stamp, meta)| {
                    (
                        prepared_notes[*index].path.as_str(),
                        *mtime,
                        *ctime,
                        *stamp,
                        meta,
                    )
                })
                .collect();
            let refs: Vec<&str> = classified
                .removals
                .iter()
                .filter(|p| live_removals.contains(p.as_str()))
                .map(String::as_str)
                .collect();
            if let Err(e) =
                db.apply_batch_changes_with_pool_delta(&batch_tuples, &refs, &pool_delta)
            {
                eprintln!("[watcher] failed to commit batch changes to VaultDb: {e}");
            } else {
                ctx.write_state.mark_vault_strings_persisted(pool_len, arena_len);
            }
        }
    }
    if has_assets || !live_removals.is_empty() {
        let asset_upserts: Vec<(&str, basalt_vault::FileStamp)> = classified
            .asset_upserts
            .iter()
            .filter_map(|(rel_path, abs_path)| {
                basalt_vault::indexer::file_stamp(abs_path)
                    .map(|stamp| (rel_path.as_str(), stamp))
            })
            .collect();
        let asset_removals: Vec<&str> = classified
            .asset_removals
            .iter()
            .map(String::as_str)
            .collect();
        crate::core::write_choke::sync_assets_and_empty_dirs_to_vault_db(
            &ctx.write_state.vault_db,
            &ctx.write_state.vault_path,
            &ctx.write_state.vault,
            &asset_upserts,
            &asset_removals,
        );
    }

    let mut changes = Vec::new();
    for (note, delta) in prepared_notes.iter().zip(&note_deltas) {
        let (existed, tags_changed, links_changed) = *delta;
        changes.push(
            basalt_types::VaultChange::new(
                note.path.clone(),
                if existed {
                    basalt_types::VaultChangeKind::Modified
                } else {
                    basalt_types::VaultChangeKind::Created
                },
            )
            .with_mtime(note.mtime)
            .with_flags(
                tags_changed,
                links_changed,
                !existed || classified.needs_tree_refresh,
            ),
        );
    }
    for path in &classified.removals {
        if !live_removals.contains(path.as_str()) {
            continue;
        }
        changes.push(
            basalt_types::VaultChange::new(path.clone(), basalt_types::VaultChangeKind::Removed)
                .with_flags(true, true, true),
        );
    }
    for (path, _) in &classified.asset_upserts {
        changes.push(basalt_types::VaultChange::new(
            path.clone(),
            basalt_types::VaultChangeKind::Modified,
        ));
    }
    for dir in &classified.dir_upserts {
        changes.push(
            basalt_types::VaultChange::new(dir.clone(), basalt_types::VaultChangeKind::Created)
                .with_flags(false, false, true),
        );
    }
    for path in &classified.asset_removals {
        if !live_asset_removals.contains(path.as_str()) {
            continue;
        }
        changes.push(
            basalt_types::VaultChange::new(path.clone(), basalt_types::VaultChangeKind::Removed)
                .with_flags(false, false, true),
        );
    }
    ctx.change_publisher.record_external(changes);

    crate::core::plugins::dispatch_events_async(
        ctx.plugins_slot.clone(),
        Arc::clone(&ctx.plugins_active),
        classified.plugin_events,
    );
}

fn watcher_session_is_current(session: &VaultSession, vault_path: &str) -> bool {
    if session.is_cancelled.load(Ordering::Relaxed) || !session.token.is_current() {
        return false;
    }
    // `session.path` is canonical by construction: boot and set_vault both
    // canonicalize the vault root before creating the session. Only the
    // requested path can arrive in a different spelling, so only it is
    // resolved (falling back to the raw path when resolution fails).
    let wanted = basalt_types::path_utils::canonicalize(std::path::Path::new(vault_path))
        .unwrap_or_else(|_| std::path::PathBuf::from(vault_path));
    session.path == wanted
}

/// Spawn one resync pass for a lane run that has already been claimed
/// (by `PendingLane::kick` or by a pending rerun in `finish`).
///
/// The lane stays running across the handoff into the mtime-sync thread:
/// `start_background_mtime_sync` only spawns that thread and returns, so
/// finishing the lane here would idle it (and allow a concurrent pass)
/// while the walk is still running. Instead the completion callback is
/// invoked by the mtime thread's completion guard when its work actually
/// ends, and `finish` runs there — a notify error that arrived mid-pass
/// has marked the lane pending, so exactly one rerun spawns from the
/// guard drop. On every non-handed-off path (stale session, no handoff,
/// panic before handoff) the settled-guarded callback settles the lane
/// exactly once from this thread. Returns false only when the spawn
/// itself failed (already logged); the caller clears the lane.
fn spawn_resync_thread(lane: Arc<PendingLane>, session: Arc<VaultSession>, path: String) -> bool {
    let settled = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let finish_once: Arc<dyn Fn() + Send + Sync> = {
        let lane = Arc::clone(&lane);
        let session = Arc::clone(&session);
        let path = path.clone();
        let settled = Arc::clone(&settled);
        Arc::new(move || {
            if settled.swap(true, Ordering::SeqCst) {
                return;
            }
            if lane.finish()
                && !spawn_resync_thread(Arc::clone(&lane), Arc::clone(&session), path.clone())
            {
                lane.clear();
            }
        })
    };

    let thread_session = Arc::clone(&session);
    let spawned = std::thread::Builder::new()
        .name("watcher-resync".to_string())
        .spawn(move || {
            let mut handed_off = false;
            let work = std::panic::AssertUnwindSafe(|| {
                if !watcher_session_is_current(&thread_session, &path) {
                    return;
                }
                let write_state =
                    crate::core::write_choke::WriteState::from_session(&thread_session);
                let cached_mtimes = crate::core::write_choke::resolve_or_open_vault_db(
                    &write_state.vault_db,
                    &write_state.vault_path,
                )
                .and_then(|db| db.get_all_mtimes().ok())
                .unwrap_or_default();
                handed_off = crate::core::indexing::start_background_mtime_sync(
                    &thread_session,
                    path.clone(),
                    cached_mtimes,
                    thread_session.token.clone(),
                    Some(Arc::clone(&finish_once)),
                );
            });
            if std::panic::catch_unwind(work).is_err() {
                eprintln!("[watcher] resync panicked; continuing");
            }
            if !handed_off {
                // No mtime thread owns the settle callback (stale session,
                // early return, or a panic before handoff): settle the lane
                // here. The settled guard makes this a no-op when the callee
                // already invoked it on its failure paths.
                finish_once();
            }
        });
    match spawned {
        Ok(_) => true,
        Err(error) => {
            eprintln!("[watcher] failed to spawn resync: {error}");
            false
        }
    }
}

pub fn start_watcher_for_session(
    session: &Arc<VaultSession>,
    state: &AppState,
    vault_path: &str,
) -> Result<(), String> {
    // The caller spawns this onto its own thread, so by the time it runs the
    // vault may already have switched. Pin to the session that requested the
    // watch instead of re-resolving `state.session()`: the old path installed
    // vault A's watcher into session B when the start was delayed.
    if !watcher_session_is_current(session, vault_path) {
        return Err("watcher start superseded".to_string());
    }

    let vault_arc = Arc::clone(&session.vault);
    let is_cancelled = Arc::clone(&session.is_cancelled);
    let session_token = session.token.clone();
    let vault_path_owned = vault_path.to_string();
    let folder_refresh = Arc::new(PendingLane::new());

    let ctx = WatcherContext {
        write_state: crate::core::write_choke::WriteState::from_session(session),
        plugins_slot: Arc::clone(&state.plugins),
        plugins_active: Arc::clone(&state.plugins_active),
        change_publisher: Arc::clone(&session.change_publisher),
    };

    // Notify backend errors mean events were missed (ADR-0140 §18): run
    // the existing mtime-reconcile path against disk instead of silently
    // desyncing. Pending-lane single-flighted like the folder refresh
    // below: an error arriving mid-pass queues exactly one rerun, which
    // re-reads the cached mtimes at its own start.
    let resync_session = Arc::clone(session);
    let resync_path = vault_path_owned.clone();
    let resync_lane = Arc::new(PendingLane::new());

    let watcher = VaultWatcher::watch(
        Path::new(vault_path),
        vault_arc,
        move |batch: &[(PathBuf, bool)]| {
            if is_cancelled.load(Ordering::Relaxed) || session_token.is_stale() {
                return;
            }

            // The watcher callback runs on the notify worker; a panic must not
            // take that worker down for the rest of the session.
            let applied = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                apply_watcher_batch(&ctx, batch);
            }));
            if applied.is_err() {
                eprintln!("[watcher] batch panicked; continuing");
                return;
            }

            if batch.iter().any(|(_, needs_refresh)| *needs_refresh) && folder_refresh.kick() {
                let vault_path_for_refresh = vault_path_owned.clone();
                let lane = Arc::clone(&folder_refresh);
                let spawned = std::thread::Builder::new()
                    .name("watcher-folder-refresh".to_string())
                    .spawn(move || loop {
                        let refresh = std::panic::AssertUnwindSafe(|| {
                            let state = crate::get_state();
                            crate::app_state::republish_tree_cache(state, &vault_path_for_refresh);
                        });
                        if std::panic::catch_unwind(refresh).is_err() {
                            eprintln!("[watcher] folder refresh panicked; continuing");
                        }
                        if !lane.finish() {
                            break;
                        }
                    });
                if let Err(error) = spawned {
                    eprintln!("[watcher] failed to spawn folder refresh: {error}");
                    folder_refresh.clear();
                }
            }
        },
        move || {
            if resync_lane.kick()
                && !spawn_resync_thread(
                    Arc::clone(&resync_lane),
                    Arc::clone(&resync_session),
                    resync_path.clone(),
                )
            {
                resync_lane.clear();
            }
        },
    )
    .map_err(|e| format!("failed to start watcher: {e}"))?;

    // The recursive registration above is slow (557ms at 25k notes); a switch
    // during it cancels this session. Do not install a dead watcher.
    if !watcher_session_is_current(session, vault_path) {
        return Err("watcher start superseded".to_string());
    }

    *session.watcher.write() = Some(watcher);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_lane_reruns_exactly_once_for_kicks_during_a_run() {
        let lane = PendingLane::new();

        assert!(lane.kick(), "first kick claims the run");
        assert!(!lane.kick(), "kick during a run only marks pending");
        assert!(
            !lane.kick(),
            "further kicks collapse into the same pending bit"
        );
        assert!(lane.finish(), "pending reruns exactly once");
        assert!(!lane.finish(), "no pending bit left: lane goes idle");
        assert!(lane.kick(), "idle lane can be claimed again");
    }

    #[test]
    fn pending_lane_finish_without_pending_goes_idle() {
        let lane = PendingLane::new();

        assert!(lane.kick());
        assert!(!lane.finish(), "nothing pending: finish goes idle");
        assert!(lane.kick(), "idle lane claims a fresh run on the next kick");
        assert!(!lane.finish());
    }

    #[test]
    fn pending_lane_clear_drops_running_and_pending() {
        let lane = PendingLane::new();

        assert!(lane.kick());
        assert!(!lane.kick());
        lane.clear();

        assert!(
            !lane.finish(),
            "clear drops pending so finish does not rerun"
        );
        assert!(lane.kick(), "clear returns the lane to idle");
    }

    #[test]
    fn watcher_start_guard_rejects_stale_or_mismatched_sessions() {
        let source = basalt_types::GenerationSource::new(3);
        let session = crate::core::session::VaultSession::new(
            std::path::PathBuf::from("/vault-a"),
            source.token(),
        );

        assert!(watcher_session_is_current(&session, "/vault-a"));
        assert!(!watcher_session_is_current(&session, "/vault-b"));

        source.bump();
        assert!(
            !watcher_session_is_current(&session, "/vault-a"),
            "a superseded generation must not install a watcher"
        );
    }

    #[test]
    fn watcher_start_guard_rejects_a_cancelled_session() {
        let source = basalt_types::GenerationSource::new(1);
        let session = crate::core::session::VaultSession::new(
            std::path::PathBuf::from("/vault-a"),
            source.token(),
        );
        session.cancel();

        assert!(!watcher_session_is_current(&session, "/vault-a"));
    }

    /// Drive the real entry point: a captured session for dir A asked to watch
    /// dir B must not install a watcher; the matching path must.
    #[test]
    fn watcher_start_installs_only_for_the_captured_session_path() {
        let vault_a = tempfile::tempdir().unwrap();
        let vault_b = tempfile::tempdir().unwrap();
        let path_a = vault_a.path().to_str().unwrap();
        let path_b = vault_b.path().to_str().unwrap();

        let source = basalt_types::GenerationSource::new(1);
        // Sessions are created from a canonicalized root; mirror that here so
        // the guard's one-sided canonicalization is exercised faithfully.
        let session = Arc::new(crate::core::session::VaultSession::new(
            std::fs::canonicalize(vault_a.path()).unwrap(),
            source.token(),
        ));
        let state = crate::app_state::AppState::default();

        let result = start_watcher_for_session(&session, &state, path_b);
        assert!(result.is_err(), "a mismatched vault path must be rejected");
        assert!(
            session.watcher.read().is_none(),
            "no watcher may be installed for the wrong vault"
        );

        start_watcher_for_session(&session, &state, path_a)
            .expect("matching session and path start the watcher");
        assert!(
            session.watcher.read().is_some(),
            "the matching path installs the watcher into the captured session"
        );
    }

    /// A note and the attachment it embeds arriving in one watcher batch used
    /// to register the embed against an absent asset; the post-batch replay
    /// must leave no asset looking orphaned.
    #[test]
    fn watcher_batch_with_note_and_attachment_replays_relationships() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        std::fs::write(root.join("note.md"), "![[photo.png]]").unwrap();
        std::fs::write(root.join("photo.png"), b"png").unwrap();

        let session = state.session().unwrap();
        let ctx = WatcherContext {
            write_state: crate::core::write_choke::WriteState::from_session(&session),
            plugins_slot: Arc::clone(&state.plugins),
            plugins_active: Arc::clone(&state.plugins_active),
            change_publisher: Arc::clone(&session.change_publisher),
        };

        // `apply_watcher_batch` dispatches plugin events on a blocking task,
        // so it needs a tokio runtime in scope.
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            apply_watcher_batch(
                &ctx,
                &[
                    (std::path::PathBuf::from("note.md"), true),
                    (std::path::PathBuf::from("photo.png"), true),
                ],
            );
        });

        {
            let vault = session.vault.read();
            assert_eq!(
                vault.asset_index.get("photo.png").unwrap().embeds_by,
                vec!["note.md"],
                "the embed must resolve to the attachment from the same batch"
            );
            assert_eq!(vault.asset_index.audit().orphan_count, 0);
        }

        // Dropping the embed in a later batch must drop the reverse reference;
        // the replay is the only remover (`register_*` only adds).
        std::fs::write(root.join("note.md"), "no embeds left").unwrap();
        runtime.block_on(async {
            apply_watcher_batch(&ctx, &[(std::path::PathBuf::from("note.md"), true)]);
        });
        let vault = session.vault.read();
        assert!(
            vault
                .asset_index
                .get("photo.png")
                .unwrap()
                .embeds_by
                .is_empty(),
            "a dropped embed must not leave a stale reference"
        );
    }

    /// Editing prose without touching links/embeds must not replay asset
    /// relationships (the ADR-107 gate); the replay costs a full 25k-note
    /// pass and its result is identical.
    #[test]
    fn prose_only_batch_skips_the_asset_relationship_replay() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        std::fs::write(root.join("note.md"), "![[photo.png]]").unwrap();
        std::fs::write(root.join("photo.png"), b"png").unwrap();

        let session = state.session().unwrap();
        let ctx = WatcherContext {
            write_state: crate::core::write_choke::WriteState::from_session(&session),
            plugins_slot: Arc::clone(&state.plugins),
            plugins_active: Arc::clone(&state.plugins_active),
            change_publisher: Arc::clone(&session.change_publisher),
        };
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            apply_watcher_batch(
                &ctx,
                &[
                    (std::path::PathBuf::from("note.md"), true),
                    (std::path::PathBuf::from("photo.png"), true),
                ],
            );
        });

        let asset_revision_before = session.vault.read().graph_revision().asset_revision;

        std::fs::write(root.join("note.md"), "![[photo.png]]\n\nmore prose").unwrap();
        runtime.block_on(async {
            apply_watcher_batch(&ctx, &[(std::path::PathBuf::from("note.md"), true)]);
        });

        let vault = session.vault.read();
        assert_eq!(
            vault.graph_revision().asset_revision,
            asset_revision_before,
            "a prose edit leaves the asset relationships untouched"
        );
        assert_eq!(
            vault.asset_index.get("photo.png").unwrap().embeds_by,
            vec!["note.md"],
            "the existing embed survives the prose edit"
        );
    }

    fn watcher_ctx(
        state: &crate::app_state::AppState,
    ) -> (
        std::sync::Arc<crate::core::session::VaultSession>,
        WatcherContext,
    ) {
        let session = state.session().unwrap();
        let ctx = WatcherContext {
            write_state: crate::core::write_choke::WriteState::from_session(&session),
            plugins_slot: Arc::clone(&state.plugins),
            plugins_active: Arc::clone(&state.plugins_active),
            change_publisher: Arc::clone(&session.change_publisher),
        };
        (session, ctx)
    }

    fn search_hits(
        session: &crate::core::session::VaultSession,
        token: &str,
    ) -> basalt_types::SearchContentResult {
        let guard = session.search.read();
        guard
            .as_ref()
            .expect("search installed")
            .search_content_with_options(token, 10, basalt_types::SearchOptions::default())
    }

    /// End-to-end through the watcher batch (ADR-0140 §14): external
    /// canvas/drawing/kanban edits must reach search with their prepared
    /// bodies and leaf kinds intact — the old Raw adapter re-projected
    /// prepared text, emptying canvas bodies and downgrading kinds.
    #[test]
    fn external_canvas_drawing_kanban_edits_reach_search_with_kinds_intact() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let (session, ctx) = watcher_ctx(&state);
        let search =
            basalt_search::SearchState::open_fast(&root.join("search-index"), &root, vec![])
                .unwrap();
        *session.search.write() = Some(search);
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let apply = |ctx: &WatcherContext, runtime: &tokio::runtime::Runtime, path: &str| {
            runtime.block_on(async {
                apply_watcher_batch(ctx, &[(std::path::PathBuf::from(path), true)]);
            });
        };

        std::fs::write(
            root.join("board.canvas"),
            r#"{"nodes":[{"id":"1","type":"text","text":"CanvasTokenAlpha"}]}"#,
        )
        .unwrap();
        apply(&ctx, &runtime, "board.canvas");
        let found = search_hits(&session, "CanvasTokenAlpha");
        assert_eq!(found.total_hits, 1, "prepared canvas body is searchable");
        assert_eq!(found.files[0].path, "board.canvas");

        // External re-edit of the same canvas: new text found, old gone.
        std::fs::write(
            root.join("board.canvas"),
            r#"{"nodes":[{"id":"1","type":"text","text":"CanvasTokenBeta"}]}"#,
        )
        .unwrap();
        apply(&ctx, &runtime, "board.canvas");
        assert_eq!(search_hits(&session, "CanvasTokenBeta").total_hits, 1);
        assert_eq!(search_hits(&session, "CanvasTokenAlpha").total_hits, 0);

        std::fs::write(
            root.join("diagram.excalidraw.md"),
            "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\nDrawingTokenAlpha ^t1\n\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"elements\":[{\"type\":\"text\",\"text\":\"DrawingTokenAlpha\"}]}\n```\n",
        )
        .unwrap();
        apply(&ctx, &runtime, "diagram.excalidraw.md");
        {
            let vault = session.vault.read();
            assert_eq!(
                vault
                    .metadata("diagram.excalidraw.md")
                    .and_then(|meta| meta.leaf_kind()),
                Some(basalt_types::DocumentKind::Drawing),
                "drawing kind survives the external edit"
            );
        }
        let found = search_hits(&session, "DrawingTokenAlpha");
        assert_eq!(found.total_hits, 1);
        assert_eq!(found.files[0].path, "diagram.excalidraw.md");

        std::fs::write(
            root.join("board.kanban.md"),
            "---\nkanban-plugin: board\n---\n## To Do\n\n- [ ] KanbanTokenAlpha\n",
        )
        .unwrap();
        apply(&ctx, &runtime, "board.kanban.md");
        {
            let vault = session.vault.read();
            assert_eq!(
                vault
                    .metadata("board.kanban.md")
                    .and_then(|meta| meta.leaf_kind()),
                Some(basalt_types::DocumentKind::Kanban),
                "kanban kind survives the external edit"
            );
        }
        assert_eq!(search_hits(&session, "KanbanTokenAlpha").total_hits, 1);
    }


    #[test]
    fn folder_marker_covers_rename_batch_then_expires_for_external_edit() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        std::fs::create_dir_all(root.join("renamed")).unwrap();
        std::fs::write(root.join("renamed/note.md"), "# external").unwrap();
        let (session, ctx) = watcher_ctx(&state);
        let folder = basalt_types::path_utils::canonicalize(root.join("renamed"))
            .unwrap_or_else(|_| root.join("renamed"));
        session.register_self_write_path(&folder);

        let suppressed = classify_batch_paths(
            &ctx.write_state,
            &[(PathBuf::from("renamed/note.md"), true)],
        );
        assert!(suppressed.upsert_paths.is_empty());
        assert!(suppressed.plugin_events.is_empty());

        session.expire_self_writes_for_test();
        let external = classify_batch_paths(
            &ctx.write_state,
            &[(PathBuf::from("renamed/note.md"), true)],
        );
        assert_eq!(external.upsert_paths, vec!["renamed/note.md".to_string()]);
        assert!(!external.plugin_events.is_empty());
    }

    #[test]
    fn ghost_removal_batch_leaves_vault_revisions_untouched() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let (session, ctx) = watcher_ctx(&state);
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();

        std::fs::write(root.join("note.md"), "# hi").unwrap();
        runtime.block_on(async {
            apply_watcher_batch(&ctx, &[(std::path::PathBuf::from("note.md"), true)]);
        });
        let revision_before = session.vault.read().graph_revision();
        let body_revision_before = ctx.write_state.body_revision.load(Ordering::SeqCst);

        // Neither path exists on disk or in the vault: a watcher ghost.
        runtime.block_on(async {
            apply_watcher_batch(
                &ctx,
                &[
                    (std::path::PathBuf::from("ghost.md"), true),
                    (std::path::PathBuf::from("ghost.png"), true),
                ],
            );
        });

        assert_eq!(
            session.vault.read().graph_revision(),
            revision_before,
            "ghost removals cause no vault revision bumps"
        );
        assert_eq!(
            ctx.write_state.body_revision.load(Ordering::SeqCst),
            body_revision_before,
            "ghost removals cause no body revision bump"
        );
        assert!(
            session.vault.read().metadata("note.md").is_some(),
            "the live note survives"
        );
    }

    /// A watcher-observed external edit commits its exact stamp row in the
    /// same VaultDb transaction as the note upsert, so the warm-boot gate
    /// is exact for externally written files too.
    #[test]
    fn watcher_batch_writes_file_stamp_rows() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let (session, ctx) = watcher_ctx(&state);
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();

        std::fs::write(root.join("note.md"), "# externally edited").unwrap();
        runtime.block_on(async {
            apply_watcher_batch(&ctx, &[(std::path::PathBuf::from("note.md"), true)]);
        });

        let db = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
            .expect("vault db opens");
        assert!(
            db.get_note_metadata("note.md").unwrap().is_some(),
            "the note row is committed"
        );
        let stamps = db.get_all_stamps().unwrap();
        assert_eq!(
            stamps.get("note.md"),
            basalt_vault::indexer::file_stamp(&root.join("note.md")).as_ref(),
            "the stamp row matches the externally written file exactly"
        );
    }
}
