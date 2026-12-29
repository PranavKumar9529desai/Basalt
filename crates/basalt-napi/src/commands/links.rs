use std::collections::HashMap;

use crate::app_state::AppState;
use crate::error::AppResult;

pub fn get_unresolved_links(
    state: &AppState,
) -> AppResult<HashMap<String, HashMap<String, usize>>> {
    let session = state.session()?;
    let links = session.vault.read().unresolved_links();
    Ok(links)
}

pub fn get_unlinked_mentions(
    path: String,
    state: &AppState,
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

    let searched = {
        let search_guard = session.search.read();
        search_guard
            .as_ref()
            .and_then(|search| search.unlinked_candidate_paths(&terms).ok())
    };
    let candidate_paths = match searched {
        Some(paths) => paths,
        None => session.vault.read().note_paths(),
    };

    if session.unlinked_search.is_superseded(seq) {
        return Ok(Vec::new());
    }

    let (inner_terms, candidates) = {
        let vault = session.vault.read();
        let inner_terms = vault.unlinked_mention_terms(&rel_path);
        if inner_terms.is_empty() {
            (inner_terms, Vec::new())
        } else {
            let candidates = vault.unlinked_mention_candidates(&rel_path, &candidate_paths);
            (inner_terms, candidates)
        }
    };
    if inner_terms.is_empty() || candidates.is_empty() {
        return Ok(Vec::new());
    }

    Ok(basalt_vault::Vault::compute_unlinked_mentions_with_root(
        &rel_path,
        &inner_terms,
        &candidates,
        Some(&vault_root),
    ))
}

/// Vault-relative form of a renderer path, accepting already-relative paths
/// and absolute ones alike (the dock passes whatever the tab stores).
fn normalize_vault_path(path: &str, state: &AppState) -> AppResult<String> {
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

pub fn get_outgoing_links_with_session(
    rel_path: String,
    session: &std::sync::Arc<crate::core::session::VaultSession>,
) -> AppResult<Vec<basalt_vault::OutgoingLink>> {
    let (link_revision, plan) = {
        let vault = session.vault.read();
        (
            vault.graph_revision().link_revision,
            vault.prepare_outgoing_links(&rel_path),
        )
    };
    // Per-note revision: editing an unrelated note does not invalidate this
    // entry. Dependencies are the queried note plus every resolved target
    // whose headings/blocks anchor rows point into.
    let mut deps = vec![rel_path.clone()];
    if let Some(plan) = &plan {
        deps.extend(
            plan.resolved_edges
                .values()
                .filter_map(|(path, _)| path.clone()),
        );
    }
    let cache_key = (link_revision, session.link_cache_revision(deps), rel_path);
    if let Some(cached) = session.outgoing_links_cache.get(&cache_key) {
        return Ok(cached);
    }
    let links = match plan {
        Some(plan) => basalt_vault::Vault::resolve_outgoing_links_plan(plan, &mut |p| {
            session.read_note_cached_or_disk(p)
        }),
        None => Vec::new(),
    };
    session
        .outgoing_links_cache
        .insert(cache_key, links.clone());
    Ok(links)
}

pub fn get_outgoing_links_async(
    path: String,
    state: &AppState,
) -> impl std::future::Future<Output = AppResult<Vec<basalt_vault::OutgoingLink>>> + 'static {
    let prepared = if path.starts_with("view://") {
        Ok(None)
    } else {
        normalize_vault_path(&path, state)
            .and_then(|rel_path| state.session().map(|session| Some((rel_path, session))))
    };
    async move {
        let Some((rel_path, session)) = prepared? else {
            return Ok(Vec::new());
        };
        tokio::task::spawn_blocking(move || get_outgoing_links_with_session(rel_path, &session))
            .await
            .map_err(|e| crate::error::AppError::Io(e.to_string()))?
    }
}

pub fn get_outgoing_links(
    path: String,
    state: &AppState,
) -> AppResult<Vec<basalt_vault::OutgoingLink>> {
    if path.starts_with("view://") {
        return Ok(Vec::new());
    }
    let rel_path = normalize_vault_path(&path, state)?;
    let session = state.session()?;
    get_outgoing_links_with_session(rel_path, &session)
}

/// Plain-text occurrences of other notes' names or aliases in a note — the
/// outgoing panel's "Unlinked mentions" section.
pub fn get_outgoing_unlinked_mentions(
    path: String,
    state: &AppState,
) -> AppResult<Vec<basalt_vault::OutgoingUnlinkedMatch>> {
    if path.starts_with("view://") {
        return Ok(Vec::new());
    }
    let rel_path = normalize_vault_path(&path, &state)?;
    let session = state.session()?;
    let vault_root = session.path.clone();
    let fs_path = match basalt_types::VaultPath::new(&rel_path) {
        Ok(vp) => vp.to_fs_path(&vault_root),
        Err(_) => std::path::PathBuf::from(&rel_path),
    };
    let Some(content) = std::fs::read_to_string(&fs_path)
        .or_else(|_| std::fs::read_to_string(&rel_path))
        .ok()
    else {
        return Ok(Vec::new());
    };
    let terms = session.vault.read().outgoing_unlinked_terms(&rel_path);
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    Ok(basalt_vault::Vault::outgoing_unlinked_mentions_from_terms(
        &rel_path, &content, &terms,
    ))
}
