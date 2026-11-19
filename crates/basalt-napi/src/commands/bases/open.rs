use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};

use super::resolve_base_path;

/// Read a `.base` file verbatim. Editing is handled by the renderer; this is
/// the raw YAML source so unknown keys and key order survive untouched.
pub fn open_base(path: String, state: State<AppState>) -> AppResult<String> {
    let abs = resolve_base_path(&path, &state)?;
    std::fs::read_to_string(&abs).map_err(|e| AppError::Io(format!("failed to read base file: {e}")))
}
