use basalt_vault::asset_index::compute_md5;
use serde::Serialize;

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};

use super::resolve_base_path;

/// `.base` source plus the MD5 revision its save/patch CAS compares against.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct OpenBaseWithRevResult {
    pub content: String,
    pub rev: String,
}

/// Read a `.base` file verbatim. Editing is handled by the renderer; this is
/// the raw YAML source so unknown keys and key order survive untouched.
pub fn open_base(path: String, state: &AppState) -> AppResult<String> {
    let abs = resolve_base_path(&path, &state)?;
    std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))
}

/// Read a `.base` file together with the MD5 revision of its disk bytes, in
/// one read, so the revision always describes the returned source.
#[must_use]
pub fn open_base_with_rev(path: String, state: &AppState) -> AppResult<OpenBaseWithRevResult> {
    let abs = resolve_base_path(&path, &state)?;
    let bytes = std::fs::read(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let rev = compute_md5(&bytes);
    let content = String::from_utf8(bytes)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    Ok(OpenBaseWithRevResult { content, rev })
}
