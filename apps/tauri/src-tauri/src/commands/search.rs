use basalt_types::{FileResult, SearchContentResult};
use tauri::State;

use crate::app_state::AppState;
use crate::error::AppError;

#[tauri::command]
pub async fn search_content(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
    options: Option<basalt_types::SearchOptions>,
) -> Result<SearchContentResult, AppError> {
    let session = state.session()?;
    let seq = session.next_content_search_seq();
    let search_arc = std::sync::Arc::clone(&session.search);
    let session_for_thread = std::sync::Arc::clone(&session);
    let limit = limit.unwrap_or(20);
    let options = options.unwrap_or_default();

    tauri::async_runtime::spawn_blocking(move || {
        if session_for_thread.is_content_search_superseded(seq) {
            return Ok(SearchContentResult {
                total_hits: 0,
                files: vec![],
            });
        }
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(search.search_content_with_options_and_predicate(
            &query,
            limit,
            options,
            || session_for_thread.is_content_search_superseded(seq),
        ))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

/// Uses shared read lock (ADR-069) — thread-local Matcher eliminates write locks.
#[tauri::command]
pub async fn search_files(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<FileResult>, AppError> {
    let session = state.session()?;
    let seq = session.next_file_search_seq();
    let search_arc = std::sync::Arc::clone(&session.search);
    let session_for_thread = std::sync::Arc::clone(&session);
    let limit = limit.unwrap_or(10);

    tauri::async_runtime::spawn_blocking(move || {
        if session_for_thread.is_file_search_superseded(seq) {
            return Ok(Vec::new());
        }
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(search.search_files_with_predicate(&query, limit, || {
            session_for_thread.is_file_search_superseded(seq)
        }))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

