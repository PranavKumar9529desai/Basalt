use std::collections::HashMap;
use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

#[tauri::command]
pub fn get_unresolved_links(
    state: State<'_, AppState>,
) -> AppResult<HashMap<String, HashMap<String, usize>>> {
    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;
    Ok(vault.unresolved_links())
}

#[tauri::command]
pub fn get_unlinked_mentions(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<basalt_vault::BacklinkContext>> {
    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;
    Ok(vault.unlinked_mentions(&path))
}
