use std::path::Path;


use crate::app_state::AppState;
use crate::commands::assets::{SaveAttachmentResult, Settings};
use crate::error::AppResult;

use super::pipeline::{read_external, save_attachment_impl};

/// Save a binary attachment (pasted/dropped image, PDF, etc.) to the vault.
///
/// Placement and naming come from the attachment policy: `pathTemplate` /
/// `nameTemplate` when set, otherwise the legacy `attachmentOrganization` /
/// `attachmentNaming` keys they map onto. Tokens: `${notepath}`, `${notename}`,
/// `${parent}`, `${originalname}`, `${date}`, `${date:FORMAT}`, `${md5}`,
/// `${extension}`, `${filetype}`, `${attachmentfolder}`.
///
/// Dedup: an asset with the same content hash already in the resolved folder
/// is reused instead of writing a copy.
pub fn save_attachment(
    name: String,
    data: Vec<u8>,
    note_path: Option<String>,
    state: &AppState,
) -> AppResult<SaveAttachmentResult> {
    let session = state.session()?;
    let vault_root = session.path.to_string_lossy().to_string();
    let merged = state.effective_settings();
    let settings = Settings::from_map(&merged);
    save_attachment_impl(
        &name,
        &data,
        note_path.as_deref(),
        &settings,
        Path::new(&vault_root),
        state,
    )
}

/// Copy an external file (delivered as a `file://` URI from an OS paste) into
/// the vault. Reuses the exact `save_attachment_impl` pipeline so pasted-from-
/// disk and pasted-from-bytes files take identical organization/naming/dedup.
pub fn copy_attachment_from_path(
    source_path: String,
    note_path: Option<String>,
    state: &AppState,
) -> AppResult<SaveAttachmentResult> {
    let session = state.session()?;
    let vault_root = session.path.to_string_lossy().to_string();
    let merged = state.effective_settings();
    let settings = Settings::from_map(&merged);

    let (name, data) = read_external(&source_path)?;
    save_attachment_impl(
        &name,
        &data,
        note_path.as_deref(),
        &settings,
        Path::new(&vault_root),
        &state,
    )
}
