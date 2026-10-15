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
    let terms = {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.unlinked_mention_terms(&path)
    };
    if terms.is_empty() {
        return Ok(Vec::new());
    }

    let candidate_paths = if let Ok(mut search_guard) = state.search.write() {
        if let Some(search) = search_guard.as_mut() {
            search
                .unlinked_candidate_paths(&terms)
                .unwrap_or_else(|_| {
                    let vault = state.vault.read().ok();
                    vault.map(|v| v.note_paths()).unwrap_or_default()
                })
        } else {
            let vault = state.vault.read().ok();
            vault.map(|v| v.note_paths()).unwrap_or_default()
        }
    } else {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.note_paths()
    };

    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;
    Ok(vault.unlinked_mentions(&path, &candidate_paths))
}
