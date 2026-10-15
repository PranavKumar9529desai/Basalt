use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_types::is_searchable_path;
use basalt_vault::watcher::VaultWatcher;
use serde::Serialize;
use tauri::{Emitter, Manager};

use crate::app_state::AppState;

#[derive(Serialize, Clone)]
pub struct FileChangeEvent {
    pub path: String,
    pub kind: String,
    pub needs_tree_refresh: bool,
}

/// Background loop that applies the search layer's commit policy:
/// pending index updates are committed once they have been idle for
/// `IDLE_COMMIT_DELAY`. Runs for the lifetime of the app; each tick is
/// a cheap no-op while nothing is pending.
///
/// One process-wide loop: every tick re-reads the shared `state.search`
/// slot, so a single flusher covers every vault install and switch.
/// (Spawning per caller leaked an unjoinable thread per boot/set_vault.)
pub fn start_search_flusher(state: &AppState) {
    static FLUSHER: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    FLUSHER.get_or_init(|| {
        let search_arc = Arc::clone(&state.search);
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            if let Ok(mut guard) = search_arc.write() {
                if let Some(ref mut search) = *guard {
                    let _ = search.flush_if_due();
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
    let vault_arc = Arc::clone(&state.vault);
    let search_arc = Arc::clone(&state.search);
    let self_writes = Arc::clone(&state.self_writes);
    let plugins_slot = Arc::clone(&state.plugins);
    let app_handle = app.clone();
    let vault_db_arc = Arc::clone(&state.vault_db);
    let app_handle_slot = Arc::clone(&state.app_handle);
    let vault_path_slot = Arc::clone(&state.vault_path);

    // One folder-walk at a time: a bulk change flushes a batch every 100 ms,
    // and a walk per batch would accumulate unbounded (the P2 shape again).
    let folder_refresh_active = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let vault_path_owned = vault_path.to_string();
    let watcher = VaultWatcher::watch(
        Path::new(vault_path),
        vault_arc.clone(),
        move |batch: &[(PathBuf, bool)]| {
            // One pass over the batch: contents are read without the search
            // lock, then applied under a single write guard. Per-file, this
            // used to mean N spawn_blocking tasks (each locking the plugin
            // host in turn) plus N events emitted under the vault write lock.
            let mut upserts: Vec<(String, String, String)> = Vec::new();
            let mut removals: Vec<String> = Vec::new();
            let mut plugin_events: Vec<(String, String)> = Vec::new();

            for (changed_path, needs_tree_refresh) in batch {
                // App-initiated writes (save_note) register themselves BEFORE
                // writing. Consume the marker and skip: the save path already
                // updated the cache and the search index, and the frontend
                // knows about its own writes. vault://file-changed means
                // "changed by something OTHER than this app session".
                if let Ok(mut set) = self_writes.lock() {
                    if set.remove(changed_path) {
                        continue;
                    }
                }

                let path_str = changed_path.to_string_lossy().to_string();
                let exists = changed_path.exists();

                if is_searchable_path(changed_path) {
                    if exists {
                        for prepared in
                            basalt_vault::prepare_note_batch(std::slice::from_ref(&path_str))
                        {
                            upserts.push((prepared.path, prepared.content, prepared.tags));
                        }
                    } else {
                        removals.push(path_str.clone());
                    }
                }

                let kind = if exists { "modified" } else { "deleted" };
                let _ = app_handle.emit(
                    "vault://file-changed",
                    FileChangeEvent {
                        path: path_str.clone(),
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
                if let Ok(mut guard) = search_arc.write() {
                    if let Some(ref mut search) = *guard {
                        for (path, content, tags) in &upserts {
                            let _ = search.update_document(path, content, tags);
                        }
                        for path in &removals {
                            let _ = search.remove_document(path);
                        }
                        let _ = search.flush_if_due();
                    }
                }
            }
            if !upserts.is_empty() || !removals.is_empty() {
                let db_opt = crate::core::write_choke::resolve_or_open_vault_db(
                    &vault_db_arc,
                    &app_handle_slot,
                    &vault_path_slot,
                );
                if let Some(db) = &db_opt {
                    if !upserts.is_empty() {
                        if let Ok(v_guard) = vault_arc.read() {
                            for (p, _, _) in &upserts {
                                if let Some(meta) = v_guard.metadata(p) {
                                    let mtime = basalt_types::mtime_secs(Path::new(p)).unwrap_or(0);
                                    let _ = db.upsert_note(p, mtime, meta);
                                }
                            }
                        }
                    }
                    if !removals.is_empty() {
                        let rem_refs: Vec<&str> = removals.iter().map(|s| s.as_str()).collect();
                        let _ = db.delete_notes(&rem_refs);
                    }
                }
            }

            // T1 / T10: dispatch core events to the plugin bus — one task per
            // batch, not per file.
            crate::core::plugins::dispatch_events_async(plugins_slot.clone(), plugin_events);

            // The tree cache and folder suggestions are projections of the
            // vault index: refresh them off this thread (a 25k walk must never
            // sit between the event above and the next batch).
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

    *state
        .watcher
        .write()
        .map_err(|_| "watcher lock poisoned".to_string())? = Some(watcher);

    Ok(())
}
