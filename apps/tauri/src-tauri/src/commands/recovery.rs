use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::FileRecoveryMeta;

#[tauri::command]
pub fn save_file_recovery_snapshot(
    path: String,
    content: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<u64> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.save_file_recovery_snapshot(&path, &content, reason.as_deref().unwrap_or("manual"))
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn list_file_recovery_snapshots(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<FileRecoveryMeta>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_file_recovery_snapshots(&path)
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn get_file_recovery_snapshot(
    path: String,
    timestamp: u64,
    state: State<'_, AppState>,
) -> AppResult<Option<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.get_file_recovery_snapshot(&path, timestamp)
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn list_all_file_recovery_paths(
    state: State<'_, AppState>,
) -> AppResult<Vec<String>> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    db.list_all_file_recovery_paths()
        .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub fn purge_expired_file_recovery_snapshots(
    max_age_secs: Option<u64>,
    state: State<'_, AppState>,
) -> AppResult<usize> {
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))?;
    let ttl = max_age_secs.unwrap_or(7 * 86400);
    db.purge_expired_file_recovery_snapshots(ttl)
        .map_err(|e| AppError::Other(e.to_string()))
}
