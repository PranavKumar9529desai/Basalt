use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};

use super::{resolve_base_path, save_base, SaveBaseResult};

/// Apply a toolbar patch to one view of a `.base` file.
///
/// The YAML edit and validation live in `basalt-bases`; the write goes through
/// the same `save_base` choke point as a manual save.
pub fn patch_base(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    state: State<AppState>,
) -> AppResult<SaveBaseResult> {
    let abs = resolve_base_path(&path, &state)?;
    let source = std::fs::read_to_string(&abs)
        .map_err(|error| AppError::Io(format!("failed to read base file: {error}")))?;
    let config = basalt_bases::BaseConfig::parse(&source)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    let written = config
        .patch(&patch)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    save_base(path, written, crate::State(state.inner()))
}
