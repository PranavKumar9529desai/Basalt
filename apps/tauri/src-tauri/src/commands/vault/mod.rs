use std::path::Path;
use std::sync::atomic::Ordering;

use basalt_vault::fast_scan_flat_tree;
use tauri::{Manager, State};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

/// Full rebuild: walk the vault, then hand the paths to the fused indexer
/// (parse once → NoteGraph + Tantivy), which owns the generation, the redb
/// persist and the progress events.
///
/// The generation is bumped HERE, first: any in-flight fused indexer or mtime
/// sync for this vault stops before the walk starts, so its completion tail
/// can no longer persist over this run (and this run's tail cannot overwrite
/// it either).
///
/// The walk runs on its own thread, never the command thread: on the CEF
/// runtime the IPC handler runs inline on the main thread, so a synchronous
/// 25k walk here would freeze the webview. Progress is emitted as events
/// (`vault://indexing-progress` / `vault://indexing-complete`) so the frontend
/// can drive its progress banner on a separate channel — the command layer
/// must never block the main thread to push UI progress, and the frontend
/// reads the same generation counter to know which run's progress it is
/// looking at. This is what makes a mid-reindex vault switch safe.
#[tauri::command]
pub fn reindex_vault(state: State<AppState>, app: tauri::AppHandle) -> AppResult<()> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    state.indexing_generation.fetch_add(1, Ordering::SeqCst);

    std::thread::Builder::new()
        .name("reindex".into())
        .spawn(move || {
            let state = app.state::<AppState>();
            let tree = fast_scan_flat_tree(Path::new(&vault_path));
            let paths: Vec<String> = tree
                .iter()
                .filter(|n| n.kind == basalt_vault::NodeKind::File)
                .map(|n| n.path.clone())
                .collect();
            if paths.is_empty() {
                return;
            }
            // A rebuild must also SHRINK: drop the notes that are no longer
            // on disk (renamed/deleted while the app was closed) before
            // feeding the walk, or the reindex re-persists them into redb.
            // The search index purges its own ghosts — see start_fused_indexing.
            if let Ok(mut vault_guard) = state.vault.write() {
                let on_disk: std::collections::HashSet<String> =
                    paths.iter().cloned().collect();
                let stale: Vec<String> = vault_guard
                    .note_paths()
                    .into_iter()
                    .filter(|path| !on_disk.contains(path))
                    .collect();
                for path in &stale {
                    vault_guard.remove_note(path);
                }
            }
            crate::core::indexing::start_fused_indexing(&state, &app, vault_path, paths);
        })
        .map_err(|e| AppError::Other(format!("reindex thread spawn failed: {e}")))?;

    Ok(())
}

/// Return the current vault's flat tree encoded as compact binary IPC bytes (ADR-038 Tier 1).
///
/// ADR-054: serves the generation-keyed bytes the boot / cache-loader / watcher
/// lanes published for the CURRENT generation. The bytes are a cache, not a
/// one-shot handoff — repeat calls are served, and a stale generation's bytes
/// are structurally not served. Falls back to deriving rows from the in-memory
/// index (repeat calls, structural changes) and walks disk only while the
/// index is still empty (cold vault indexing in flight); every fallback
/// republishes so the next call is served from the cache.
#[tauri::command]
pub fn get_vault_tree(state: State<AppState>) -> AppResult<tauri::ipc::Response> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    let generation = state.indexing_generation.load(Ordering::SeqCst);

    if let Some(bytes) = state.cached_tree_bytes(&vault_path) {
        return Ok(tauri::ipc::Response::new(bytes));
    }

    let tree = match state.vault.read() {
        // Populated index: rebuild in memory — the same tree the boot loader
        // serves. The walk below measured 340-450ms on 25k once the published
        // bytes were consumed, and every note create/rename/move/delete
        // refreshes the sidebar through here.
        Ok(vault) if vault.note_count() > 0 => {
            basalt_vault::build_flat_tree(&vault, Path::new(&vault_path))
        }
        // Cold vault: the index is empty, the filesystem is the only source.
        _ => {
            let mut tree = fast_scan_flat_tree(Path::new(&vault_path));
            if let Ok(vault) = state.vault.read() {
                for node in &mut tree {
                    if node.kind == basalt_vault::NodeKind::File && node.leaf_kind.is_none() {
                        node.leaf_kind =
                            vault.metadata(&node.path).and_then(|m| m.leaf_kind.clone());
                    }
                }
            }
            tree
        }
    };

    let bytes = basalt_vault::encode_flat_tree_binary(&vault_path, &tree);
    // Republish so the next refresh serves bytes instead of re-deriving rows
    // (ADR-054 invariant 5). Guarded inside: a vault switch mid-derive must
    // not poison the cache with the old vault's bytes.
    state.publish_tree_bytes(generation, &vault_path, bytes.clone());
    Ok(tauri::ipc::Response::new(bytes))
}


/// Open the native folder-picker dialog and return the chosen path (or null).
#[tauri::command]
pub async fn open_vault_dialog(app: tauri::AppHandle, title: Option<String>) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;

    let dialog_title = title.unwrap_or_else(|| "Choose your Basalt vault folder".to_string());
    app.dialog()
        .file()
        .set_title(dialog_title)
        .blocking_pick_folder()
        .map(|p| p.to_string())
}

#[tauri::command]
pub fn get_graph(state: State<AppState>) -> AppResult<tauri::ipc::Response> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;
    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;
    let snapshot = basalt_vault::build_graph_snapshot(&vault, Path::new(&vault_path))?;
    let bytes = basalt_vault::encode_graph_snapshot_binary(&snapshot)?;
    Ok(tauri::ipc::Response::new(bytes))
}
