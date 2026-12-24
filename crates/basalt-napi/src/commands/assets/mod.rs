//! Asset management: list and save attachments.

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;

mod infer;
pub(crate) mod obsidian_import;
pub(crate) mod save;
pub use save::{copy_attachment_from_path, save_attachment};

pub(crate) use basalt_vault::attachment::{
    extension_of, resolve_at, vault_relative_path, Request, Settings,
};

#[derive(Serialize, ts_rs::TS)]
/// Result of saving a binary attachment to the vault.
pub struct SaveAttachmentResult {
    /// Canonical vault-relative path, e.g. `"_attachments/image.png"`.
    pub path: String,
    /// Filename written (may differ from input due to collision handling).
    pub name: String,
}

/// Return all non-markdown assets tracked in the vault.
pub fn get_assets(state: &AppState) -> AppResult<Vec<basalt_types::AssetInfo>> {
    let session = state.session()?;
    let all = session.vault.read().asset_index.all();
    Ok(all)
}
