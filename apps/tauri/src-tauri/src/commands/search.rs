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
    let search_arc = std::sync::Arc::clone(&session.search);
    let limit = limit.unwrap_or(20);
    let options = options.unwrap_or_default();

    tauri::async_runtime::spawn_blocking(move || {
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        let seq = search.next_search_seq();
        Ok(search.search_content_with_options_and_seq(&query, limit, options, seq))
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
    let search_arc = std::sync::Arc::clone(&session.search);
    let limit = limit.unwrap_or(10);

    tauri::async_runtime::spawn_blocking(move || {
        let search = search_arc.read();
        let search = search
            .as_ref()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        let seq = search.next_search_seq();
        Ok(search.search_files_with_seq(&query, limit, seq))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

