use std::collections::HashMap;
use tauri::State;

use crate::app_state::AppState;
use crate::error::AppResult;

#[tauri::command]
pub fn get_unresolved_links(
    state: State<'_, AppState>,
) -> AppResult<HashMap<String, HashMap<String, usize>>> {
    let session = state.session()?;
    let links = session.vault.read().unresolved_links();
    Ok(links)
}

#[tauri::command]
pub fn get_unlinked_mentions(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<basalt_vault::BacklinkContext>> {
    let session = state.session()?;
    let seq = session.next_unlinked_search_seq();
    let vault_root = session.path.clone();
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
        let vault = session.vault.read();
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

    if session.is_unlinked_search_superseded(seq) {
        return Ok(Vec::new());
    }

    let candidate_paths = {
        let search_guard = session.search.read();
        if let Some(search) = search_guard.as_ref() {
            search
                .unlinked_candidate_paths(&terms)
                .unwrap_or_else(|_| session.vault.read().note_paths())
        } else {
            session.vault.read().note_paths()
        }
    };

    if session.is_unlinked_search_superseded(seq) {
        return Ok(Vec::new());
    }

    let vault = session.vault.read();
    Ok(vault.unlinked_mentions_with_root(&rel_path, &candidate_paths, Some(&vault_root)))
}
