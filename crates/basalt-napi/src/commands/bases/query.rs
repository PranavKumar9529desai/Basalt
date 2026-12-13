use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};

use super::{query_cached_window, resolve_base_path};

/// Run a Base query in Rust and return one page (plus honest totals).
///
/// Querying is read-only: it never writes to the `.base` file on disk.
pub fn run_base(
    path: String,
    view: Option<String>,
    page: Option<usize>,
    page_size: Option<usize>,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    let abs = resolve_base_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let session = state.session()?;
    let vault = session.vault.read();
    let requested_size = page_size.unwrap_or(0);
    let effective_size = if requested_size == 0 {
        basalt_bases::DEFAULT_PAGE_LIMIT
    } else {
        requested_size.min(basalt_bases::MAX_PAGE_LIMIT)
    };
    let offset = page.unwrap_or(0).saturating_mul(effective_size);
    query_cached_window(
        &session.token,
        &vault,
        &path,
        &content,
        view.as_deref(),
        search.as_deref(),
        offset,
        effective_size,
    )
}

/// Run a Base query with continuous `(offset, count)` viewport windowing and no
/// 200/500-row page cap.
///
/// Querying is read-only: it never writes to the `.base` file on disk.
pub fn run_base_window(
    path: String,
    view: Option<String>,
    offset: usize,
    count: usize,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    let abs = resolve_base_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let session = state.session()?;
    let vault = session.vault.read();
    query_cached_window(
        &session.token,
        &vault,
        &path,
        &content,
        view.as_deref(),
        search.as_deref(),
        offset,
        count,
    )
}
