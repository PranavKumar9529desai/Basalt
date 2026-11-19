use crate::host::State;
use std::collections::HashMap;

use crate::app_state::AppState;
use crate::error::AppResult;

pub fn get_unresolved_links(
    state: State<'_, AppState>,
) -> AppResult<HashMap<String, HashMap<String, usize>>> {
    let session = state.session()?;
    let links = session.vault.read().unresolved_links();
    Ok(links)
}

pub fn get_unlinked_mentions(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<basalt_vault::BacklinkContext>> {
    let session = state.session()?;
    let seq = session.unlinked_search.next();
    let vault_root = session.path.clone();
    let rel_path = normalize_vault_path(&path, &state)?;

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

    if session.unlinked_search.is_superseded(seq) {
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

    if session.unlinked_search.is_superseded(seq) {
        return Ok(Vec::new());
    }

    let vault = session.vault.read();
    Ok(vault.unlinked_mentions_with_root(&rel_path, &candidate_paths, Some(&vault_root)))
}

/// Vault-relative form of a renderer path, accepting already-relative paths
/// and absolute ones alike (the dock passes whatever the tab stores).
fn normalize_vault_path(path: &str, state: &State<'_, AppState>) -> AppResult<String> {
    let session = state.session()?;
    let vault_root = session.path.clone();
    match basalt_types::VaultPath::new(path) {
        Ok(v) => Ok(v.into_inner()),
        Err(_) => {
            let abs = crate::commands::common::resolve_md_path(path, state)?;
            Ok(basalt_types::VaultPath::from_fs_path(&vault_root, &abs)
                .map(|v| v.into_inner())
                .unwrap_or_else(|_| path.to_string()))
        }
    }
}

/// Unique outgoing links of a note, resolved, in first-occurrence order —
/// the outgoing-links dock panel's "Links" section.
pub fn get_outgoing_links(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<basalt_vault::OutgoingLink>> {
    if path.starts_with("view://") {
        return Ok(Vec::new());
    }
    let rel_path = normalize_vault_path(&path, &state)?;
    let session = state.session()?;
    let vault_root = session.path.clone();
    let vault = session.vault.read();
    Ok(vault.outgoing_links_with_root(&rel_path, Some(&vault_root)))
}

/// Plain-text occurrences of other notes' names or aliases in a note — the
/// outgoing panel's "Unlinked mentions" section.
pub fn get_outgoing_unlinked_mentions(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<Vec<basalt_vault::OutgoingUnlinkedMatch>> {
    if path.starts_with("view://") {
        return Ok(Vec::new());
    }
    let rel_path = normalize_vault_path(&path, &state)?;
    let session = state.session()?;
    let vault_root = session.path.clone();
    let vault = session.vault.read();
    Ok(vault.outgoing_unlinked_mentions_with_root(&rel_path, Some(&vault_root)))
}
