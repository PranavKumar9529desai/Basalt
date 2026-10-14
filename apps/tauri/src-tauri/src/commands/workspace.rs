use std::collections::HashMap;
use std::path::Path;
use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::load_workspace;

#[tauri::command]
pub fn get_workspace(
    state: State<'_, AppState>,
) -> HashMap<String, serde_json::Value> {
    let vault_path = state
        .vault_path
        .read()
        .ok()
        .and_then(|guard| guard.clone());
    let Some(vault_path) = vault_path else {
        return HashMap::new();
    };

    if let Some(db) = state.current_workspace_db() {
        return db.load_or_recover().unwrap_or_default();
    }
    load_workspace(&vault_path)
}

#[tauri::command]
pub fn set_workspace_key(
    key: String,
    mut value: serde_json::Value,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    crate::workspace::normalize_workspace_paths(Path::new(&vault_path), &mut value);
    let db = match state.current_workspace_db() {
        Some(db) => db,
        None => {
            state.install_workspace_db(&vault_path)?;
            state
                .current_workspace_db()
                .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?
        }
    };
    db.set(&key, &value).map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn save_named_workspace(
    name: String,
    mut value: serde_json::Value,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;
    crate::workspace::normalize_workspace_paths(Path::new(&vault_path), &mut value);
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.save_named_workspace(&name, &value)
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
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

#[tauri::command]
pub fn list_named_workspaces(
    state: State<'_, AppState>,
) -> AppResult<Vec<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_named_workspaces()
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn delete_named_workspace(
    name: String,
    state: State<'_, AppState>,
) -> AppResult<bool> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.delete_named_workspace(&name)
        .map_err(|e| AppError::Other(e.to_string()))
}
