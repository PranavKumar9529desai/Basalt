use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::DeletedFileMeta;

#[tauri::command]
pub fn list_deleted_files(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<DeletedFileMeta>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_deleted_files(&path)
        .map_err(|error| AppError::Other(error.to_string()))
}

#[tauri::command]
pub fn get_deleted_file(
    path: String,
    timestamp: u64,
    state: State<'_, AppState>,
) -> AppResult<Option<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.get_deleted_file(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))
}

#[tauri::command]
pub fn restore_deleted_file(
    app: tauri::AppHandle,
    path: String,
    timestamp: u64,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    let content = db
        .get_deleted_file(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("deleted file recovery entry not found".to_string()))?;

    super::files::write_note(&app, &path, &content, &state, true)?;
    db.remove_deleted_file(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))
}

#[tauri::command]
pub fn list_all_deleted_file_paths(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_all_deleted_file_paths()
        .map_err(|error| AppError::Other(error.to_string()))
}

#[tauri::command]
pub fn purge_expired_deleted_files(
    max_age_secs: Option<u64>,
    state: State<'_, AppState>,
) -> AppResult<usize> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.purge_expired_deleted_files(max_age_secs.unwrap_or(7 * 86400))
        .map_err(|error| AppError::Other(error.to_string()))
}
