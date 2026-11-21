use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};

use super::{resolve_base_path, to_app_error};

/// Run a Base query in Rust and return one page (plus honest totals).
pub fn run_base(
    path: String,
    view: Option<String>,
    page: Option<usize>,
    page_size: Option<usize>,
    search: Option<String>,
    state: State<AppState>,
) -> AppResult<basalt_bases::BaseResult> {
    let abs = resolve_base_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let session = state.session()?;
    let vault = session.vault.read();
    basalt_bases::run_base_with_search(
        &vault,
        &content,
        view.as_deref(),
        Some(&path),
        page.unwrap_or(0),
        page_size.unwrap_or(0),
        search.as_deref(),
    )
    .map_err(to_app_error)
}
