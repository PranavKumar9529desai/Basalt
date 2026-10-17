use std::path::Path;
use std::sync::Arc;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_vault::fast_scan_flat_tree;
use tauri::State;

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
    let session = state.session()?;
    let vault_path = session.path.to_string_lossy().to_string();
    let token = session.indexing_source.bump();
    let session_for_thread = Arc::clone(&session);

    std::thread::Builder::new()
        .name("reindex".into())
        .spawn(move || {
            let session = session_for_thread;
            if token.is_stale()
                || session
                    .is_cancelled
                    .load(std::sync::atomic::Ordering::Relaxed)
                || session.token.is_stale()
            {
                return;
            }
            let tree = fast_scan_flat_tree(Path::new(&vault_path));
            let paths: Vec<String> = tree
                .iter()
                .filter(|n| n.kind == basalt_vault::NodeKind::File)
                .map(|n| n.path.clone())
                .collect();
            if paths.is_empty() {
                return;
            }
            if token.is_stale()
                || session
                    .is_cancelled
                    .load(std::sync::atomic::Ordering::Relaxed)
                || session.token.is_stale()
            {
                return;
            }
            // A rebuild must also SHRINK: drop the notes that are no longer
            // on disk (renamed/deleted while the app was closed) before
            // feeding the walk, or the reindex re-persists them into redb.
            // The search index purges its own ghosts — see start_fused_indexing.
            {
                let mut vault_guard = session.vault.write();
                let on_disk: std::collections::HashSet<String> = paths.iter().cloned().collect();
                let stale: Vec<String> = vault_guard
                    .note_paths()
                    .into_iter()
                    .filter(|path| !on_disk.contains(path))
                    .collect();
                for path in &stale {
                    vault_guard.remove_note(path);
                }
            }
            crate::core::indexing::start_fused_indexing(&session, &app, vault_path, paths, token);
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
    let session = state.session()?;
    let vault_path = session.path.to_string_lossy().to_string();

    if let Some(bytes) = state.cached_tree_bytes(&vault_path) {
        return Ok(tauri::ipc::Response::new(bytes));
    }

    let vault = session.vault.read();
    let tree = if vault.note_count() > 0 {
        basalt_vault::build_flat_tree(&vault, Path::new(&vault_path))
    } else {
        let mut tree = fast_scan_flat_tree(Path::new(&vault_path));
        for node in &mut tree {
            if node.kind == basalt_vault::NodeKind::File && node.leaf_kind.is_none() {
                node.leaf_kind = vault.metadata(&node.path).and_then(|m| m.leaf_kind.clone());
            }
        }
        tree
    };
    let source_graph_revision = vault.graph_revision();
    drop(vault);

    let bytes = basalt_vault::encode_flat_tree_binary(&tree);
    // Republish so the next refresh serves bytes instead of re-deriving rows
    // (ADR-054 invariant 5). Guarded inside: a vault switch mid-derive must
    // not poison the cache with the old vault's bytes.
    state.publish_tree_bytes(
        &session.token,
        &vault_path,
        bytes.clone(),
        source_graph_revision,
    );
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
pub async fn get_graph(state: State<'_, AppState>) -> AppResult<tauri::ipc::Response> {
    let session = state.session()?;
    let tree_cache = Arc::clone(&state.cached_tree);

    tauri::async_runtime::spawn_blocking(move || {
        if session.token.is_stale() {
            return Err(AppError::Other("vault changed while loading graph".into()));
        }
        let _build = session.graph_snapshot_build.lock();
        {
            let vault = session.vault.read();
            let revision = session.graph_snapshot_revision(&vault);
            if let Some(bytes) = session.cached_graph_snapshot(revision) {
                return Ok(tauri::ipc::Response::new(bytes));
            }
        }

        let tree = AppState::cached_tree_for_session_from(&tree_cache, &session);
        let vault = session.vault.read();
        let revision = session.graph_snapshot_revision(&vault);
        if let Some(bytes) = session.cached_graph_snapshot(revision) {
            return Ok(tauri::ipc::Response::new(bytes));
        }

        let flat_tree = tree
            .filter(|(tree_revision, _)| *tree_revision == revision.2)
            .and_then(|(_, bytes)| basalt_vault::decode_flat_tree_binary(&bytes))
            .unwrap_or_else(|| basalt_vault::build_flat_tree(&vault, &session.path));
        let snapshot = basalt_vault::build_graph_snapshot(&vault, &session.path, &flat_tree)?;
        let bytes = basalt_vault::encode_graph_snapshot_binary(&snapshot)?;
        if !session.token.is_stale() && session.graph_snapshot_revision(&vault) == revision {
            session.cache_graph_snapshot(revision, bytes.clone());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| AppError::Io(format!("graph snapshot task failed: {e}")))?
}
