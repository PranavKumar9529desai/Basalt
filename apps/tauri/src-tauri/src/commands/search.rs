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
    let search_arc = std::sync::Arc::clone(&state.search);
    let limit = limit.unwrap_or(20);
    let options = options.unwrap_or_default();

    tauri::async_runtime::spawn_blocking(move || {
        let mut search = search_arc
            .write()
            .map_err(|_| AppError::LockPoisoned("search"))?;
        let search = search
            .as_mut()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(search.search_content_with_options(&query, limit, options))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

/// Uses write lock because nucleo-matcher's Matcher::score takes &mut self.
#[tauri::command]
pub async fn search_files(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<FileResult>, AppError> {
    let search_arc = std::sync::Arc::clone(&state.search);
    let limit = limit.unwrap_or(10);

    tauri::async_runtime::spawn_blocking(move || {
        let mut search = search_arc
            .write()
            .map_err(|_| AppError::LockPoisoned("search"))?;
        let search = search
            .as_mut()
            .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
        Ok(search.search_files(&query, limit))
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}
