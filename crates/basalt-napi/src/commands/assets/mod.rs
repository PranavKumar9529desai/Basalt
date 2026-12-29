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

/// Return non-markdown assets that would become unreferenced after deleting
/// `paths` (vault-relative notes or folders).
///
/// Fails closed (empty list) when asset relationships have not finished
/// rebuilding after warm boot. Assets already located inside a deleted folder
/// or listed directly in `paths` are excluded because the deletion already
/// removes them.
pub fn get_orphaned_attachments(
    paths: Vec<String>,
    state: &AppState,
) -> AppResult<Vec<basalt_types::AssetInfo>> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let session = state.session()?;
    let vault = session.vault.read();

    let mut note_paths: Vec<String> = Vec::new();
    let mut deleting_exact: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut deleting_prefixes: Vec<String> = Vec::new();

    for raw in paths {
        let normalized = raw.replace('\\', "/");
        let trimmed = normalized.trim_matches('/');
        if trimmed.is_empty() {
            continue;
        }
        deleting_exact.insert(trimmed.to_string());
        let under = vault.paths_under(trimmed);
        if !under.is_empty() {
            let prefix = format!("{trimmed}/");
            let is_folder = under.iter().any(|p| p.starts_with(&prefix));
            if is_folder {
                deleting_prefixes.push(prefix);
            }
            note_paths.extend(under);
        } else {
            deleting_prefixes.push(format!("{trimmed}/"));
        }
    }

    note_paths.sort();
    note_paths.dedup();

    let orphans = vault
        .asset_index
        .orphans_after_removing_notes(&note_paths)
        .into_iter()
        .filter(|asset| {
            !deleting_exact.contains(asset.path.as_str())
                && !deleting_prefixes
                    .iter()
                    .any(|prefix| asset.path.starts_with(prefix))
        })
        .collect();
    Ok(orphans)
}
