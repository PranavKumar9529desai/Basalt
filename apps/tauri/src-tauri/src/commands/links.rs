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
    let vault_root = crate::commands::common::canonical_vault_path(&state)?;
    let rel_path = match basalt_types::VaultPath::new(&path) {
        Ok(v) => v.into_inner(),
        Err(_) => {
            let abs = crate::commands::common::resolve_md_path(&path, &state)?;
            basalt_types::VaultPath::from_fs_path(&vault_root, &abs)
                .map(|v| v.into_inner())
                .unwrap_or(path.clone())
        }
    };

    let terms = {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        let t = vault.unlinked_mention_terms(&rel_path);
        if t.is_empty() && rel_path != path {
            vault.unlinked_mention_terms(&path)
        } else {
            t
        }
    };
    if terms.is_empty() {
        return Ok(Vec::new());
    }

    let candidate_paths = if let Ok(mut search_guard) = state.search.write() {
        if let Some(search) = search_guard.as_mut() {
            search.unlinked_candidate_paths(&terms).unwrap_or_else(|_| {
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
    Ok(vault.unlinked_mentions_with_root(&rel_path, &candidate_paths, Some(&vault_root)))
}
