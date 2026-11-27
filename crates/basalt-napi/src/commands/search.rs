use basalt_types::{FileResult, SearchContentResult};

use crate::app_state::AppState;
use crate::error::AppError;

pub async fn search_content(
    state: &AppState,
    query: String,
    limit: Option<usize>,
    options: Option<basalt_types::SearchOptions>,
) -> Result<SearchContentResult, AppError> {
    let session = state.session()?;
    let seq = session.content_search.next();
    let search_arc = std::sync::Arc::clone(&session.search);
    let session_for_thread = std::sync::Arc::clone(&session);
    let limit = limit.unwrap_or(20);
    let options = options.unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        if session_for_thread.content_search.is_superseded(seq) {
            return Ok(SearchContentResult {
                total_hits: 0,
                files: vec![],
            });
        }
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(
            search.search_content_with_options_and_predicate(&query, limit, options, || {
                session_for_thread.content_search.is_superseded(seq)
            }),
        )
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

/// Uses shared read lock (ADR-069) — thread-local Matcher eliminates write locks.
pub async fn search_files(
    state: &AppState,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<FileResult>, AppError> {
    let session = state.session()?;
    let seq = session.file_search.next();
    let search_arc = std::sync::Arc::clone(&session.search);
    let session_for_thread = std::sync::Arc::clone(&session);
    let limit = limit.unwrap_or(10);

    tokio::task::spawn_blocking(move || {
        if session_for_thread.file_search.is_superseded(seq) {
            return Ok(Vec::new());
        }
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(search.search_files_with_predicate(&query, limit, || {
            session_for_thread.file_search.is_superseded(seq)
        }))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

pub fn suggest(
    state: &AppState,
    args: crate::commands::args::SuggestArgs,
) -> Result<Vec<basalt_search::Suggestion>, AppError> {
    let limit = args.limit.unwrap_or(20).clamp(1, 100);
    let mode = match args.mode.as_deref() {
        Some("open") => basalt_search::SuggestMode::OpenFile,
        _ => basalt_search::SuggestMode::InsertLink,
    };

    let session = state.session()?;
    let vault_root = session.path.clone();
    let revision = session.vault.read().graph_revision().note_revision;

    let cached = state
        .link_suggest
        .read()
        .as_ref()
        .filter(|(cached_root, cached_rev, _)| cached_root == &vault_root && *cached_rev == revision)
        .map(|(_, _, index)| std::sync::Arc::clone(index));

    let index = match cached {
        Some(index) => index,
        None => {
            let built = {
                let vault = session.vault.read();
                build_suggest_index(&vault)
            };
            let built = std::sync::Arc::new(built);
            *state.link_suggest.write() = Some((vault_root, revision, std::sync::Arc::clone(&built)));
            built
        }
    };

    Ok(index.suggest(&args.query, mode, limit))
}

fn build_suggest_index(vault: &basalt_vault::Vault) -> basalt_search::SuggestIndex {
    let mut entries = Vec::new();
    let mut folders = std::collections::BTreeSet::new();

    for (id, path, _meta) in vault.notes() {
        let backlinks = vault.note_backlinks(id);
        entries.push(basalt_search::SuggestEntry::from_path(
            path,
            basalt_search::SuggestKind::Note,
            backlinks,
        ));

        let mut current = path;
        while let Some(index) = current.rfind('/') {
            current = &current[..index];
            folders.insert(current.to_string());
        }
    }

    entries.extend(folders.into_iter().map(|folder| {
        basalt_search::SuggestEntry::from_path(&folder, basalt_search::SuggestKind::Folder, 0)
    }));

    basalt_search::SuggestIndex::new(entries)
}
