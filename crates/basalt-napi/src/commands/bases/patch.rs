use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};

use super::{query_cached_window, resolve_base_path, save_base, SaveBaseResult};

/// Apply a toolbar patch to one view of a `.base` file.
///
/// The YAML edit and validation live in `basalt-bases`; the write goes through
/// the same `save_base` choke point as a manual save and refreshes `BaseSessionCache`.
pub fn patch_base(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    state: &AppState,
) -> AppResult<SaveBaseResult> {
    let (saved, _) = patch_base_and_query(path, patch, None, None, state)?;
    Ok(saved)
}

/// Apply a config patch, write through `save_base`, and refresh `BaseSessionCache`
/// to return the updated initial query window in one call.
pub(super) fn patch_base_and_query(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    count: Option<usize>,
    search: Option<String>,
    state: &AppState,
) -> AppResult<(SaveBaseResult, Option<basalt_bases::BaseResult>)> {
    let abs = resolve_base_path(&path, state)?;
    let source = std::fs::read_to_string(&abs)
        .map_err(|error| AppError::Io(format!("failed to read base file: {error}")))?;
    let config = basalt_bases::BaseConfig::parse(&source)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    let written = config
        .patch(&patch)
        .map_err(|error| AppError::Validation(error.to_string()))?;

    let target_view = patch.target_view();
    let saved = save_base(path, written.clone(), state)?;

    let window = if let Ok(session) = state.session() {
        let vault = session.vault.read();
        let effective_count = count.unwrap_or(basalt_bases::DEFAULT_PAGE_LIMIT);
        Some(query_cached_window(
            &session.token,
            &vault,
            &saved.path,
            &written,
            target_view.as_deref(),
            search.as_deref(),
            0,
            effective_count,
        )?)
    } else {
        None
    };

    Ok((saved, window))
}
