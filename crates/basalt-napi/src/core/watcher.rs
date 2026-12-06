use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_types::{is_searchable_path, FileMetadata, VaultPath};
use basalt_vault::watcher::VaultWatcher;

use crate::app_state::AppState;
use crate::core::session::VaultSession;

/// Periodically flushes pending search index updates (Tantivy commits).
///
/// Tantivy commits are expensive (~10-50ms), so writes to the index via
/// `update_document`/`remove_document` are buffered in memory and marked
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
                    if !session.is_cancelled.load(Ordering::Relaxed)
                        && session.token.is_current()
                    {
                        let mut guard = session.search.write();
                        if let Some(search) = &mut *guard {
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
    change_publisher: Arc<crate::core::change::ChangePublisher>,
}

/// Ingests an external watcher change batch: parses modified notes across Rayon worker
/// threads, updates Tantivy search, flushes to VaultDb in a single ACID transaction,
/// and emits a consolidated batch event to the renderer.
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

    let mut self_writes = write_state.self_writes.lock();
    for (changed_path, refresh) in batch {
        let Ok(path_id) = VaultPath::new(&changed_path.to_string_lossy()) else {
            continue;
        };
        let path_str = path_id.as_str();
        let abs_path = path_id.to_fs_path(&write_state.vault_path);

        // Suppress notifications for app-initiated writes already tracked in the choke point.
        if self_writes.remove(&abs_path) {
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
    let note_deltas: Vec<(bool, bool, bool, bool)> = if has_notes {
        let vault = ctx.write_state.vault.read();
        prepared_notes
            .iter()
            .map(|note| match (&note.meta, vault.metadata(&note.path)) {
                (Some(meta), Some(old)) => (
                    true,
                    old.tags != meta.tags,
                    old.links != meta.links || old.embeds != meta.embeds,
                    old.embeds != meta.embeds,
                ),
                (Some(_), None) => (false, true, true, true),
                (None, _) => (false, false, false, false),
            })
            .collect()
    } else {
        Vec::new()
    };
    let links_changed = note_deltas.iter().any(|delta| delta.2);

    if has_notes || has_assets || has_dirs {
        {
            let mut vault = ctx.write_state.vault.write();
            let _app_guard = ctx.change_publisher.suspend_app();
            vault.begin_note_batch();
            for dir in &classified.dir_upserts {
                vault.add_empty_dir(dir);
            }
            for note in &mut prepared_notes {
                let meta = note.take_resolved_metadata(vault.frontmatter_pool_mut());
                if note.mtime.is_some() || note.ctime.is_some() {
                    vault.set_timestamps(&note.path, note.mtime, note.ctime);
                }
                vault.add_note_metadata(&note.path, meta);
            }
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
            // Late replay. Notes are applied before asset rows in this batch,
            // so an embed for an attachment that also arrived here resolved
            // against nothing. Replaying after the batch also removes reverse
            // references for embeds the note just dropped — per-note
            // registration only adds. The whole batch runs under this write
            // guard, so no reader sees assets without their relationships.
            // Only a links/embeds/asset change can alter relationships.
            if has_assets || links_changed {
                vault.rebuild_asset_relationships();
            }
        }
        if has_notes {
            for note in &prepared_notes {
                ctx.write_state.body_cache.invalidate(&note.path);
            }
            for path in &classified.removals {
                ctx.write_state.body_cache.invalidate(path);
            }
            ctx.write_state
                .body_revision
                .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
        }
        if !classified.removals.is_empty() || !classified.asset_removals.is_empty() {
            if let Some(db) = ctx.write_state.workspace_db.read().clone() {
                let mut removed_paths =
                    Vec::with_capacity(classified.removals.len() + classified.asset_removals.len());
                removed_paths.extend(classified.removals.iter().cloned());
                removed_paths.extend(classified.asset_removals.iter().cloned());
                if let Err(error) = db.delete_file_view_states(&removed_paths) {
                    eprintln!("[view_state] failed to evict watcher removals: {error}");
                }
                for path in &classified.asset_removals {
                    if let Err(error) = db.delete_file_view_state_prefix(path) {
                        eprintln!("[view_state] failed to evict removed prefix {path}: {error}");
                    }
                }
            }
        }
        if has_notes {
            let mut guard = ctx.write_state.search.write();
            if let Some(search) = &mut *guard {
                for note in &prepared_notes {
                    let _ = search.update_document(&note.path, &note.content, &note.tags);
                }
                for path in &classified.removals {
                    let _ = search.remove_document(path);
                }
                let _ = search.flush_if_due();
            }
        }
    }

    // Atomically commit all upserts and deletions to VaultDb in exactly 1 write transaction / 1 fsync.
    if has_notes {
        let db_opt = crate::core::write_choke::resolve_or_open_vault_db(
            &ctx.write_state.vault_db,
            &ctx.write_state.vault_path,
        );
        if let Some(db) = &db_opt {
            let vault = ctx.write_state.vault.read();
            let batch_tuples: Vec<(&str, u64, Option<u64>, &FileMetadata)> = prepared_notes
                .iter()
                .filter_map(|note| {
                    let meta = vault.metadata(&note.path)?;
                    let (mtime, ctime) = if let Some((m, c)) = vault.get_timestamps(&note.path) {
                        (m.unwrap_or(0), c)
                    } else {
                        let abs = ctx.write_state.vault_path.join(&note.path);
                        let (m, c) = basalt_vault::tree::path_timestamps(&abs);
                        (m.unwrap_or(0), c)
                    };
                    Some((note.path.as_str(), mtime, ctime, meta))
                })
                .collect();
            let refs: Vec<&str> = classified.removals.iter().map(String::as_str).collect();
            if let Err(e) = db.apply_batch_changes_with_ctimes(
                &batch_tuples,
                &refs,
                Some(vault.frontmatter_pool()),
            ) {
                eprintln!("[watcher] failed to commit batch changes to VaultDb: {e}");
            }
        }
    }

    let mut changes = Vec::new();
    for (note, delta) in prepared_notes.iter().zip(&note_deltas) {
        let (existed, tags_changed, links_changed, assets_changed) = *delta;
        changes.push(basalt_types::VaultChange {
            path: note.path.clone(),
            old_path: None,
            kind: if existed {
                basalt_types::VaultChangeKind::Modified
            } else {
                basalt_types::VaultChangeKind::Created
            },
            mtime: note.mtime,
            tags_changed,
            links_changed,
            assets_changed,
            structural: !existed || classified.needs_tree_refresh,
        });
    }
    for path in &classified.removals {
        changes.push(basalt_types::VaultChange {
            path: path.clone(),
            old_path: None,
            kind: basalt_types::VaultChangeKind::Removed,
            mtime: None,
            tags_changed: true,
            links_changed: true,
            assets_changed: true,
            structural: true,
        });
    }
    for (path, _) in &classified.asset_upserts {
        changes.push(basalt_types::VaultChange {
            path: path.clone(),
            old_path: None,
            kind: basalt_types::VaultChangeKind::Modified,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            assets_changed: true,
            structural: false,
        });
    }
    for dir in &classified.dir_upserts {
        changes.push(basalt_types::VaultChange {
            path: dir.clone(),
            old_path: None,
            kind: basalt_types::VaultChangeKind::Created,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            assets_changed: false,
            structural: true,
        });
    }
    for path in &classified.asset_removals {
        changes.push(basalt_types::VaultChange {
            path: path.clone(),
            old_path: None,
            kind: basalt_types::VaultChangeKind::Removed,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            assets_changed: true,
            structural: true,
        });
    }
    ctx.change_publisher.record_external(changes);

    crate::core::plugins::dispatch_events_async(ctx.plugins_slot.clone(), classified.plugin_events);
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
    let folder_refresh_active = Arc::new(std::sync::atomic::AtomicBool::new(false));

    let ctx = WatcherContext {
        write_state: crate::core::write_choke::WriteState::from_session(session),
        plugins_slot: Arc::clone(&state.plugins),
        change_publisher: Arc::clone(&session.change_publisher),
    };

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

            if batch.iter().any(|(_, needs_refresh)| *needs_refresh)
                && !folder_refresh_active.swap(true, Ordering::SeqCst)
            {
                let vault_path_for_refresh = vault_path_owned.clone();
                let done = Arc::clone(&folder_refresh_active);
                std::thread::spawn(move || {
                    let refresh = std::panic::AssertUnwindSafe(|| {
                        let state = crate::get_state();
                        crate::app_state::republish_tree_cache(state, &vault_path_for_refresh);
                    });
                    let refreshed = std::panic::catch_unwind(refresh);
                    // Reset even on panic: a stuck `true` would disable folder
                    // refreshes for the rest of the session.
                    done.store(false, Ordering::SeqCst);
                    if refreshed.is_err() {
                        eprintln!("[watcher] folder refresh panicked; continuing");
                    }
                });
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
}
