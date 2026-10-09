use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_types::is_searchable_path;
use basalt_vault::watcher::VaultWatcher;
use serde::Serialize;
use tauri::Emitter;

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

    let watcher = VaultWatcher::watch(
        Path::new(vault_path),
        vault_arc,
        move |changed_path: PathBuf, needs_refresh: bool| {
            // App-initiated writes (save_note) register themselves here
            // BEFORE writing. Consume the marker and skip: the save path
            // already updated the cache and the search index, and the
            // frontend knows about its own writes. vault://file-changed
            // means "changed by something OTHER than this app session".
            if let Ok(mut set) = self_writes.lock() {
                if set.remove(&changed_path) {
                    return;
                }
            }

            if is_searchable_path(&changed_path) {
                if let Ok(mut guard) = search_arc.write() {
                    if let Some(ref mut search) = *guard {
                        let path_str = changed_path.to_string_lossy().to_string();
                        if changed_path.exists() {
                            if let Ok(content) = std::fs::read_to_string(&changed_path) {
                                let tags = content
                                    .split_whitespace()
                                    .filter(|w| w.starts_with('#') && w.len() > 1)
                                    .map(|w| w.trim_start_matches('#'))
                                    .collect::<Vec<_>>()
                                    .join(" ");
                                let _ = search.update_document(&path_str, &content, &tags);
                                let _ = search.flush_if_due();
                            }
                        } else {
                            let _ = search.remove_document(&path_str);
                            let _ = search.flush_if_due();
                        }
                    }
                }
            }

            let kind = if changed_path.exists() {
                "modified"
            } else {
                "deleted"
            };
            let _ = app_handle.emit(
                "vault://file-changed",
                FileChangeEvent {
                    path: changed_path.to_string_lossy().to_string(),
                    kind: kind.to_string(),
                    needs_tree_refresh: needs_refresh,
                },
            );

            // T1 / T10: dispatch core event to plugin bus
            let event_name = if changed_path.exists() {
                "vault:modify"
            } else {
                "vault:delete"
            };
            let payload = serde_json::json!({
                "path": changed_path.to_string_lossy()
            })
            .to_string();
            crate::core::plugins::dispatch_event_async(
                plugins_slot.clone(),
                event_name.to_string(),
                payload,
            );
        },
    )
    .map_err(|e| format!("failed to start watcher: {e}"))?;

    *state
        .watcher
        .write()
        .map_err(|_| "watcher lock poisoned".to_string())? = Some(watcher);

    Ok(())
}
