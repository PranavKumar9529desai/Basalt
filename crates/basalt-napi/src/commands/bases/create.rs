use crate::{
    app_state::AppState,
    error::AppResult,
};
use serde::Serialize;

use super::DEFAULT_BASE;
use crate::commands::common::{
    canonical_vault_path, first_available_untitled_name, resolve_parent_dir,
};
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{CommitRequest, IndexPolicy};

#[derive(Serialize, ts_rs::TS)]
pub struct CreateBaseResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    pub name: String,
}

/// Create a new untitled `.base` with a single default cards view, through
/// the write lane's asset-only leg (recovery capture included, like
/// `save_base`).
pub fn create_base(parent: Option<String>, state: &AppState) -> AppResult<CreateBaseResult> {
    let vault_root = canonical_vault_path(state)?;
    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;
    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(dir.join(format!("{name}.base")).exists())
    })?;
    let file_path = parent_dir.join(format!("{name}.base"));

    let session = state.session()?;
    let lock = session.note_write_lock(&file_path);
    let st = WriteState::from_session(&session);
    let outcome = st.commit(
        &lock,
        CommitRequest::new(
            file_path,
            crate::core::write_choke::ExpectedRev::Absent,
            false,
            IndexPolicy::AssetOnly,
        )
        .recovery(crate::commands::recovery::REASON_EDITED)
        .noun("base file"),
        |_existing| Ok(DEFAULT_BASE.to_string()),
    )?;

    Ok(CreateBaseResult {
        path: outcome.relative_path,
        name,
    })
}
