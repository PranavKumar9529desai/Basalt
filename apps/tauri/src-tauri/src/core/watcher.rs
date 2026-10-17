use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_types::{is_searchable_path, FileMetadata, VaultPath};
use basalt_vault::watcher::VaultWatcher;
use serde::Serialize;
use tauri::{Emitter, Manager};

use crate::app_state::AppState;
use crate::core::session::VaultSession;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FileChangeEvent {
    path: String,
    kind: String,
    needs_tree_refresh: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BatchFileChangeEvent {
    changes: Vec<FileChangeEvent>,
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
                    if !session.is_cancelled.load(Ordering::Relaxed) && session.token.is_current() {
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
    let session_token = session.token.clone();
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
            if is_cancelled.load(Ordering::Relaxed) || session_token.is_stale() {
                return;
            }

            let vault_root = Path::new(&vault_path_owned);

            // 1. Collect & Classify All Paths into Vectors
            let mut upsert_paths: Vec<String> = Vec::new();
            let mut removals: Vec<String> = Vec::new();
            let mut plugin_events: Vec<(String, String)> = Vec::new();
            let mut file_change_events: Vec<FileChangeEvent> = Vec::new();
            let mut any_needs_tree_refresh = false;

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
                        upsert_paths.push(path_str.to_string());
                    } else {
                        removals.push(path_str.to_string());
                    }
                }

                let kind = if exists { "modified" } else { "deleted" };
                if *needs_tree_refresh {
                    any_needs_tree_refresh = true;
                }

                file_change_events.push(FileChangeEvent {
                    path: path_str.to_string(),
                    kind: kind.to_string(),
                    needs_tree_refresh: *needs_tree_refresh,
                });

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

            // 2. Single-Pass Parallel Rayon Parse (ADR-070)
            let prepared_notes = if !upsert_paths.is_empty() {
                basalt_vault::prepare_note_batch(&upsert_paths, vault_root)
            } else {
                Vec::new()
            };

            // 3. Search Index (Tantivy) Batch Update
            if !prepared_notes.is_empty() || !removals.is_empty() {
                let mut guard = search_arc.write();
                if let Some(search) = &mut *guard {
                    for note in &prepared_notes {
                        let _ = search.update_document(&note.path, &note.content, &note.tags);
                    }
                    for path in &removals {
                        let _ = search.remove_document(path);
                    }
                    let _ = search.flush_if_due();
                }
            }

            // 4. Single-Transaction ACID Flush to VaultDb (redb) (ADR-070)
            if !prepared_notes.is_empty() || !removals.is_empty() {
                let db_opt = crate::core::write_choke::resolve_or_open_vault_db(
                    &vault_db_arc,
                    &app_handle_slot,
                    &session_path,
                );
                if let Some(db) = &db_opt {
                    if !prepared_notes.is_empty() {
                        let v_guard = vault_arc.read();
                        let mut mtimes: Vec<u64> = Vec::with_capacity(prepared_notes.len());
                        for note in &prepared_notes {
                            let abs = vault_root.join(&note.path);
                            mtimes.push(basalt_types::mtime_secs(&abs).unwrap_or(0));
                        }
                        let mut batch_tuples: Vec<(&str, u64, &FileMetadata)> =
                            Vec::with_capacity(prepared_notes.len());
                        for (i, note) in prepared_notes.iter().enumerate() {
                            if let Some(meta) = v_guard.metadata(&note.path) {
                                batch_tuples.push((note.path.as_str(), mtimes[i], meta));
                            }
                        }
                        if !batch_tuples.is_empty() {
                            let _ = db.batch_upsert_notes(&batch_tuples);
                        }
                    }
                    if !removals.is_empty() {
                        let refs: Vec<&str> = removals.iter().map(String::as_str).collect();
                        let _ = db.delete_notes(&refs);
                    }
                }
            }

            // 5. IPC Notification (ADR-070 batch + backward-compatible individual emits)
            if !file_change_events.is_empty() {
                let _ = app_handle.emit(
                    "vault://batch-file-changed",
                    BatchFileChangeEvent {
                        changes: file_change_events.clone(),
                        needs_tree_refresh: any_needs_tree_refresh,
                    },
                );
                for event in file_change_events {
                    let _ = app_handle.emit("vault://file-changed", event);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_batch_file_change_event_serialization() {
        let event = BatchFileChangeEvent {
            changes: vec![
                FileChangeEvent {
                    path: "notes/one.md".to_string(),
                    kind: "modified".to_string(),
                    needs_tree_refresh: false,
                },
                FileChangeEvent {
                    path: "notes/two.md".to_string(),
                    kind: "deleted".to_string(),
                    needs_tree_refresh: true,
                },
            ],
            needs_tree_refresh: true,
        };

        let json = serde_json::to_string(&event).expect("serialize batch event");
        assert!(json.contains("\"needsTreeRefresh\":true"));
        assert!(json.contains("\"needsTreeRefresh\":false"));
        assert!(json.contains("\"path\":\"notes/one.md\""));
        assert!(json.contains("\"kind\":\"deleted\""));
    }
}
