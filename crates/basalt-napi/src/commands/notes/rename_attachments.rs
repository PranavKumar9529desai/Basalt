//! Attachment relocation when a note is renamed: moves assets owned by the
//! renamed note and rewrites embed targets.

use std::collections::HashMap;
use std::path::Path;

use chrono::Local;

use crate::app_state::AppState;
use crate::commands::assets::{extension_of, resolve_at, vault_relative_path, Request, Settings};
use crate::core::write_choke::WriteState;
use crate::core::write_lane::RenameRequest;
use crate::error::AppResult;

/// Move assets that the renamed note owns and that the policy now files
/// elsewhere, then rewrite `![[...]]` embed targets in every note referencing a
/// moved asset.
///
/// `settings` is the config settings map (may be `None` in tests → defaults).
pub(super) fn rename_attachments_for_note(
    state: &AppState,
    settings: Option<&HashMap<String, serde_json::Value>>,
    old_note_abs: &Path,
    new_note_abs: &Path,
) -> AppResult<()> {
    use basalt_types::AssetInfo;

    let empty = HashMap::new();
    let raw = settings.unwrap_or(&empty);
    let rename_enabled = raw
        .get("renameAttachmentsWithNote")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if !rename_enabled {
        return Ok(());
    }
    let settings = Settings::from_map(raw);

    let session = state.session()?;
    let vault_root = session.path.clone();
    let old_note_rel =
        vault_relative_path(&vault_root, &old_note_abs.to_string_lossy()).to_string();
    let new_note_rel =
        vault_relative_path(&vault_root, &new_note_abs.to_string_lossy()).to_string();

    // Collect assets the old note embeds whose resolved folder moves. The read
    // lock is held only for this scan; filesystem work happens outside it.
    let now = Local::now();
    let candidates: Vec<(AssetInfo, String)> = {
        let vault = session.vault.read();
        vault
            .asset_index
            .iter()
            .filter(|asset| {
                // `embeds_by` may hold absolute paths; normalise before
                // comparing so the owning-note check cannot miss.
                asset
                    .embeds_by
                    .iter()
                    .any(|p| vault_relative_path(&vault_root, p) == old_note_rel)
            })
            .filter_map(|asset| {
                let ext = extension_of(asset.file_name());
                let md5 = asset
                    .content_hash
                    .as_ref()
                    .map(basalt_types::asset::content_hash_to_hex)
                    .unwrap_or_default();
                let old_dir = resolve_at(
                    &settings,
                    &Request {
                        note_path: Some(&old_note_rel),
                        original_name: asset.file_name(),
                        extension: ext,
                        md5: &md5,
                    },
                    now,
                )
                .ok()?
                .dir;
                let new_dir = resolve_at(
                    &settings,
                    &Request {
                        note_path: Some(&new_note_rel),
                        original_name: asset.file_name(),
                        extension: ext,
                        md5: &md5,
                    },
                    now,
                )
                .ok()?
                .dir;
                let parent = Path::new(asset.path.as_str())
                    .parent()
                    .and_then(|p| p.to_str())
                    .unwrap_or("")
                    .trim_matches('/');
                (parent == old_dir && new_dir != old_dir).then(|| (asset.clone(), new_dir))
            })
            .collect()
    };

    if candidates.is_empty() {
        return Ok(());
    }

    // Move files on disk through the write lane (which rekeys the asset index,
    // VaultDb stamps and workspace view state), then rewrite their embeds.
    let st = WriteState::from_session(&session);
    let mut moved: Vec<(String, String)> = Vec::new();
    for (asset, new_dir) in &candidates {
        let old_abs = vault_root.join(asset.path.as_str());
        let new_abs = vault_root.join(new_dir).join(asset.file_name());
        let from_lock = session.note_write_lock(&old_abs);
        let to_lock = session.note_write_lock(&new_abs);
        let outcome = st.commit_rename(
            &from_lock,
            &to_lock,
            RenameRequest::new(old_abs, new_abs).noun("attachment"),
        );
        if let Ok(outcome) = outcome {
            moved.push((asset.path.to_string(), outcome.to_relative_path));
        }
    }

    if moved.is_empty() {
        return Ok(());
    }

    // Rewrite embed targets in every note referencing a moved asset.
    crate::commands::common::rewrite_moved_asset_embeds(state, &vault_root, &moved)?;

    Ok(())
}
