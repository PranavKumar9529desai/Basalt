use basalt_types::WorkspaceSnapshot;
use std::path::Path;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::open_workspace_db;

pub fn get_workspace_snapshot(state: &AppState) -> AppResult<WorkspaceSnapshot> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => open_workspace_db(&vault_path)?,
    };
    Ok(db.load_snapshot_or_recover()?)
}

fn resolve_workspace_db_for_write(state: &AppState) -> AppResult<(String, crate::workspace::WorkspaceDb)> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;
    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => {
            state.install_workspace_db(&vault_path)?;
            state
                .current_workspace_db()
                .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?
        }
    };
    Ok((vault_path, db))
}

pub async fn save_workspace_state(
    state: &AppState,
    args: crate::commands::args::SaveWorkspaceStateArgs,
) -> AppResult<crate::commands::args::SuccessResult> {
    let (vault_path, db) = resolve_workspace_db_for_write(state)?;
    tokio::task::spawn_blocking(move || {
        save_workspace_state_impl(
            &vault_path,
            &db,
            args.snapshot,
            args.file_view_states,
            args.immediate,
        )
    })
    .await
    .map_err(|e| AppError::Other(format!("save_workspace_state task failed: {e}")))??;
    Ok(crate::commands::args::SuccessResult { success: true })
}

pub fn save_workspace_state_impl(
    vault_path: &str,
    db: &crate::workspace::WorkspaceDb,
    mut snapshot: WorkspaceSnapshot,
    file_view_states: Vec<crate::commands::args::FileViewStateEntry>,
    immediate: bool,
) -> AppResult<()> {
    let vault_p = Path::new(vault_path);

    // ADR-0152: v5 snapshots carry folder expansion in `tabs.root.openFolders`
    // and recent files in `tabs.root.recentFiles`; migrate legacy outer recents
    // into the canonical home before clearing the duplicate field.
    crate::core::workspace::migrate_v5_legacy_recent_files(&mut snapshot);
    if let Some(tabs) = &mut snapshot.tabs {
        if tabs.version >= 5 {
            snapshot.tree_expanded_folders.clear();
        }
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
    for path in &mut snapshot.recent_files {
        crate::workspace::normalize_workspace_path(vault_p, path);
    }

    let mut normalized_view_states = Vec::with_capacity(file_view_states.len());
    for mut entry in file_view_states {
        crate::workspace::normalize_workspace_path(vault_p, &mut entry.path);
        normalized_view_states.push((entry.path, entry.state.into_bytes()));
    }

    db.save_workspace_state(&snapshot, &normalized_view_states, immediate)?;
    Ok(())
}

pub async fn save_file_view_state(
    path: String,
    view_state: String,
    state: &AppState,
) -> AppResult<()> {
    let (vault_path, db) = resolve_workspace_db_for_write(state)?;
    tokio::task::spawn_blocking(move || {
        let mut normalized_path = path;
        crate::workspace::normalize_workspace_path(Path::new(&vault_path), &mut normalized_path);
        db.save_file_view_state(&normalized_path, view_state.as_bytes())
            .map_err(|e| AppError::Other(e.to_string()))
    })
    .await
    .map_err(|e| AppError::Other(format!("save_file_view_state task failed: {e}")))?
}

pub fn get_file_view_state(path: String, state: &AppState) -> AppResult<Option<String>> {
    let vault_path = state.vault_path_str().ok_or(AppError::NoVault)?;
    let mut normalized_path = path;
    crate::workspace::normalize_workspace_path(Path::new(&vault_path), &mut normalized_path);

    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => open_workspace_db(&vault_path)?,
    };
    let Some(bytes) = db
        .get_file_view_state(&normalized_path)
        .map_err(|e| AppError::Other(e.to_string()))?
    else {
        return Ok(None);
    };
    let raw = String::from_utf8(bytes.to_vec())
        .map_err(|e| AppError::Other(format!("invalid UTF-8 in file view state: {e}")))?;
    Ok(Some(raw))
}

pub fn save_named_workspace(
    name: String,
    mut value: serde_json::Value,
    state: &AppState,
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
    state: &AppState,
) -> AppResult<Option<serde_json::Value>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.load_named_workspace(&name)
        .map_err(|e| AppError::Other(e.to_string()))
}

pub fn list_named_workspaces(state: &AppState) -> AppResult<Vec<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_named_workspaces()
        .map_err(|e| AppError::Other(e.to_string()))
}

pub fn delete_named_workspace(name: String, state: &AppState) -> AppResult<bool> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.delete_named_workspace(&name)
        .map_err(|e| AppError::Other(e.to_string()))
}
