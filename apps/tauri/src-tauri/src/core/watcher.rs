use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_types::{is_searchable_path, VaultPath};
use basalt_vault::watcher::VaultWatcher;
use serde::Serialize;
use tauri::{Emitter, Manager};

use crate::app_state::AppState;
use crate::core::session::VaultSession;

#[derive(Serialize, Clone)]
struct FileChangeEvent {
    path: String,
    kind: String,
    needs_tree_refresh: bool,
}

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
pub fn start_search_flusher(state: &AppState) {
    static FLUSHER: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    let state_session = Arc::clone(&state.app_handle);
    let _ = state_session;
    // We clone the state pointer or read through app_handle
    FLUSHER.get_or_init(|| {
        let app_handle_slot = Arc::clone(&state.app_handle);
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            if let Some(app) = app_handle_slot.read().as_ref() {
                let state = app.state::<AppState>();
                if let Ok(session) = state.session() {
                    if !session.is_cancelled.load(Ordering::Relaxed)
                        && session.generation == state.current_generation()
                    {
                        let mut guard = session.search.write();
                        if let Some(search) = &mut *guard {
                            let _ = search.flush_if_due();
                        }
                    }
                }
            }
        });
    });
}

pub fn start_watcher(
    state: &AppState,
    vault_path: &str,
    app: &tauri::AppHandle,
) -> Result<(), String> {
    let session = state.session().map_err(|e| e.to_string())?;
    start_watcher_for_session(&session, state, vault_path, app)
}

pub fn start_watcher_for_session(
    session: &Arc<VaultSession>,
    state: &AppState,
    vault_path: &str,
    app: &tauri::AppHandle,
) -> Result<(), String> {
    let vault_arc = Arc::clone(&session.vault);
    let search_arc = Arc::clone(&session.search);
    let self_writes = Arc::clone(&session.self_writes);
    let vault_db_arc = Arc::clone(&session.vault_db);
    let is_cancelled = Arc::clone(&session.is_cancelled);
    let session_generation = session.generation;
    let generation_arc = Arc::clone(&state.indexing_generation);
    let plugins_slot = Arc::clone(&state.plugins);
    let app_handle = app.clone();
    let app_handle_slot = Arc::clone(&state.app_handle);
    let session_path = session.path.clone();

    // One folder-walk at a time: a bulk change flushes a batch every 100 ms,
    // and a walk per batch would accumulate unbounded.
    let folder_refresh_active = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let vault_path_owned = vault_path.to_string();
    let watcher = VaultWatcher::watch(
        Path::new(vault_path),
        vault_arc.clone(),
        move |batch: &[(PathBuf, bool)]| {
            // Discard batch in 0µs if the session was cancelled or superseded.
            if is_cancelled.load(Ordering::Relaxed)
                || generation_arc.load(Ordering::Relaxed) != session_generation
            {
                return;
            }

            let mut upserts: Vec<(String, String, String)> = Vec::new();
            let mut removals: Vec<String> = Vec::new();
            let mut plugin_events: Vec<(String, String)> = Vec::new();
            let vault_root = Path::new(&vault_path_owned);

            for (changed_path, needs_tree_refresh) in batch {
                let Ok(path_id) = VaultPath::new(&changed_path.to_string_lossy()) else {
                    continue;
                };
                let path_str = path_id.as_str();
                let abs_path = path_id.to_fs_path(vault_root);

                // App-initiated writes register absolute paths before touching disk.
                if self_writes.lock().remove(&abs_path) {
                    continue;
                }

                let exists = abs_path.exists();
                if is_searchable_path(Path::new(path_str)) {
                    if exists {
                        let path_string = path_str.to_string();
                        for prepared in basalt_vault::prepare_note_batch(
                            std::slice::from_ref(&path_string),
                            Path::new(&vault_path_owned),
                        ) {
                            upserts.push((path_str.to_string(), prepared.content, prepared.tags));
                        }
                    } else {
                        removals.push(path_str.to_string());
                    }
                }

                let kind = if exists { "modified" } else { "deleted" };
                let _ = app_handle.emit(
                    "vault://file-changed",
                    FileChangeEvent {
                        path: path_str.to_string(),
                        kind: kind.to_string(),
                        needs_tree_refresh: *needs_tree_refresh,
                    },
                );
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

            if !upserts.is_empty() || !removals.is_empty() {
                let mut guard = search_arc.write();
                if let Some(search) = &mut *guard {
                    for (path, content, tags) in &upserts {
                        let _ = search.update_document(path, content, tags);
                    }
                    for path in &removals {
                        let _ = search.remove_document(path);
                    }
                    let _ = search.flush_if_due();
                }
            }
            if !upserts.is_empty() || !removals.is_empty() {
                let db_opt = crate::core::write_choke::resolve_or_open_vault_db(
                    &vault_db_arc,
                    &app_handle_slot,
                    &session_path,
                );
                if let Some(db) = &db_opt {
                    if !upserts.is_empty() {
                        let v_guard = vault_arc.read();
                        for (path, _, _) in &upserts {
                            if let Some(meta) = v_guard.metadata(path) {
                                let abs = vault_root.join(path);
                                let mtime = basalt_types::mtime_secs(&abs).unwrap_or(0);
                                let _ = db.upsert_note(path, mtime, meta);
                            }
                        }
                    }
                    if !removals.is_empty() {
                        let refs: Vec<&str> = removals.iter().map(String::as_str).collect();
                        let _ = db.delete_notes(&refs);
                    }
                }
            }

            crate::core::plugins::dispatch_events_async(plugins_slot.clone(), plugin_events);

            if batch.iter().any(|(_, needs_refresh)| *needs_refresh)
                && !folder_refresh_active.swap(true, std::sync::atomic::Ordering::SeqCst)
            {
                let app_for_refresh = app_handle.clone();
                let vault_path_for_refresh = vault_path_owned.clone();
                let done = Arc::clone(&folder_refresh_active);
                std::thread::spawn(move || {
                    let state = app_for_refresh.state::<AppState>();
                    crate::app_state::republish_tree_cache(&state, &vault_path_for_refresh);
                    done.store(false, std::sync::atomic::Ordering::SeqCst);
                });
            }
        },
    )
    .map_err(|e| format!("failed to start watcher: {e}"))?;

    *session.watcher.write() = Some(watcher);

    Ok(())
}
