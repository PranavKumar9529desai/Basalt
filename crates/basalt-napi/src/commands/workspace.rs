use basalt_types::WorkspaceSnapshot;
use std::path::Path;
use crate::host::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::open_workspace_db;

pub fn get_workspace_snapshot(state: State<'_, AppState>) -> AppResult<WorkspaceSnapshot> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => open_workspace_db(&vault_path)?,
    };
    Ok(db.load_snapshot_or_recover()?)
}

pub fn save_workspace_snapshot(
    snapshot: WorkspaceSnapshot,
    state: State<'_, AppState>,
) -> AppResult<()> {
    save_workspace_snapshot_with_durability(snapshot, false, state)
}

pub fn save_workspace_snapshot_with_durability(
    mut snapshot: WorkspaceSnapshot,
    immediate: bool,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;

    let vault_p = Path::new(&vault_path);
    if let Some(tabs) = &mut snapshot.tabs {
        for tab in &mut tabs.tabs {
            crate::workspace::normalize_workspace_paths(vault_p, tab);
        }
        for value in [&mut tabs.root, &mut tabs.docks].into_iter().flatten() {
            crate::workspace::normalize_workspace_paths(vault_p, value);
        }
        for value in tabs
            .panes
            .iter_mut()
            .flatten()
            .chain(tabs.groups.iter_mut().flatten())
        {
            crate::workspace::normalize_workspace_paths(vault_p, value);
        }
    }
    for graph_state in snapshot.graph_states.values_mut() {
        if let Some(local_root) = &mut graph_state.local_root {
            crate::workspace::normalize_workspace_path(vault_p, local_root);
        }
    }
    for path in &mut snapshot.recent_files {
        crate::workspace::normalize_workspace_path(vault_p, path);
    }

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => {
            state.install_workspace_db(&vault_path)?;
            state
                .current_workspace_db()
                .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?
        }
    };
    db.save_snapshot_with_durability(&snapshot, immediate)?;
    Ok(())
}

pub fn save_file_memento(
    path: String,
    memento: serde_json::Value,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;
    let mut normalized_path = path;
    crate::workspace::normalize_workspace_path(Path::new(&vault_path), &mut normalized_path);

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => {
            state.install_workspace_db(&vault_path)?;
            state
                .current_workspace_db()
                .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?
        }
    };
    let encoded =
        serde_json::to_vec(&memento).map_err(|e| AppError::Other(e.to_string()))?;
    db.save_file_memento(&normalized_path, &encoded)
        .map_err(|e| AppError::Other(e.to_string()))?;
    Ok(())
}

pub fn get_file_memento(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Option<serde_json::Value>> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;
    let mut normalized_path = path;
    crate::workspace::normalize_workspace_path(Path::new(&vault_path), &mut normalized_path);

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => open_workspace_db(&vault_path)?,
    };
    let Some(bytes) = db
        .get_file_memento(&normalized_path)
        .map_err(|e| AppError::Other(e.to_string()))?
    else {
        return Ok(None);
    };
    let val: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| AppError::Other(e.to_string()))?;
    Ok(Some(val))
}

pub fn save_named_workspace(
    name: String,
    mut value: serde_json::Value,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;
    crate::workspace::normalize_workspace_paths(Path::new(&vault_path), &mut value);
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.save_named_workspace(&name, &value)
        .map_err(|e| AppError::Other(e.to_string()))
}

pub fn load_named_workspace(
    name: String,
    state: State<'_, AppState>,
) -> AppResult<Option<serde_json::Value>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.load_named_workspace(&name)
        .map_err(|e| AppError::Other(e.to_string()))
}

pub fn list_named_workspaces(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_named_workspaces()
        .map_err(|e| AppError::Other(e.to_string()))
}

pub fn delete_named_workspace(name: String, state: State<'_, AppState>) -> AppResult<bool> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.delete_named_workspace(&name)
        .map_err(|e| AppError::Other(e.to_string()))
}

/// Close the window after the webview flushed unsaved documents.
///
/// The window's first close request is prevented by `lib.rs` and re-broadcast as
/// `app://request-close`; the UI writes its dirty documents, then calls this. The
/// flag makes the second close request pass through.
pub fn flush_and_close(window: crate::host::Window) -> AppResult<()> {
    crate::QUIT_FLUSHED.store(true, std::sync::atomic::Ordering::SeqCst);
    window
        .close()
        .map_err(|e| AppError::Io(format!("failed to close window: {e}")))
}
