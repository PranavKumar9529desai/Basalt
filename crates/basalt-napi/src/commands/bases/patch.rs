use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};

use super::{query_cached_window, resolve_base_path, SaveBaseResult};
use crate::commands::args::ExpectedRev;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{CommitRequest, IndexPolicy};

/// Apply a toolbar patch to one view of a `.base` file.
///
/// The YAML edit and validation live in `basalt-bases`; the write goes through
/// the same write lane as a manual save and refreshes `BaseSessionCache`.
/// `expected` is the caller's CAS expectation (`Blind` preserves the legacy
/// unconditional patch); the check runs against the lane's single disk read
/// under the per-path write lock, and the read-modify-write runs inside
/// `prepare` on those same bytes, so the whole patch is all-or-nothing.
pub fn patch_base(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    expected: ExpectedRev,
    state: &AppState,
) -> AppResult<SaveBaseResult> {
    let (saved, _) = patch_base_and_query(path, patch, None, None, expected, state)?;
    Ok(saved)
}

/// Apply a config patch, write through the lane, and refresh `BaseSessionCache`
/// to return the updated initial query window in one call.
pub(super) fn patch_base_and_query(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    count: Option<usize>,
    search: Option<String>,
    expected: ExpectedRev,
    state: &AppState,
) -> AppResult<(SaveBaseResult, Option<basalt_bases::BaseResult>)> {
    let abs = resolve_base_path(&path, state)?;
    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let st = WriteState::from_session(&session);

    let target_view = patch.target_view();
    let outcome = st.commit(
        &lock,
        CommitRequest::new(abs, expected, false, IndexPolicy::AssetOnly)
            .recovery(crate::commands::recovery::REASON_EDITED)
            .noun("base file"),
        move |existing| {
            // Read-modify-write on the lane's single read, under its lock:
            // any refusal here leaves the file and every index untouched.
            let Some(bytes) = existing else {
                return Err(AppError::Io(format!(
                    "failed to read base file: {}",
                    std::io::Error::from(std::io::ErrorKind::NotFound)
                )));
            };
            let source = std::str::from_utf8(bytes)
                .map_err(|error| AppError::Io(format!("failed to read base file: {error}")))?;
            let config = basalt_bases::BaseConfig::parse(source)
                .map_err(|error| AppError::Validation(error.to_string()))?;
            let written = config
                .patch(&patch)
                .map_err(|error| AppError::Validation(error.to_string()))?;
            // The patched source must itself parse before anything writes
            // (the old `save_base_locked` re-validated on the way through).
            basalt_bases::BaseConfig::parse(&written)
                .map_err(|error| AppError::Validation(error.to_string()))?;
            Ok(written)
        },
    )?;
    let written = outcome.content;
    let saved = SaveBaseResult {
        path: outcome.relative_path.clone(),
        saved: true,
        rev: basalt_vault::asset_index::compute_md5(written.as_bytes()),
    };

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
