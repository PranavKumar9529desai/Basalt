//! Attachment relocation when a note is renamed: moves assets owned by the
//! renamed note and rewrites embed targets.

use std::collections::HashMap;
use std::path::Path;

use chrono::Local;

use crate::app_state::AppState;
use crate::commands::assets::{extension_of, resolve, AttachmentSettings, NamingContext};
use crate::commands::common::{register_self_writes, rollback_self_write};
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
    use basalt_vault::asset_index::AssetInfo;

    let empty = HashMap::new();
    let raw = settings.unwrap_or(&empty);
    let rename_enabled = raw
        .get("renameAttachmentsWithNote")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if !rename_enabled {
        return Ok(());
    }
    let settings = AttachmentSettings::from_map(raw);

    let session = state.session()?;
    let vault_root = session.path.clone();
    let old_note_rel = relative_path(&vault_root, old_note_abs);
    let new_note_rel = relative_path(&vault_root, new_note_abs);

    // Collect assets the old note embeds whose resolved folder moves. The read
    // lock is held only for this scan; filesystem work happens outside it.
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
                    .any(|p| relative_path(&vault_root, Path::new(p)) == old_note_rel)
            })
            .filter_map(|asset| {
                let ext = extension_of(&asset.file_name);
                let now = Local::now();
                let old_ctx = NamingContext {
                    note_path: Some(&old_note_rel),
                    original_name: &asset.file_name,
                    extension: ext,
                    md5: &asset.content_hash,
                    attachment_folder: &settings.folder,
                    now,
                };
                let new_ctx = NamingContext {
                    note_path: Some(&new_note_rel),
                    original_name: &asset.file_name,
                    extension: ext,
                    md5: &asset.content_hash,
                    attachment_folder: &settings.folder,
                    now,
                };
                let old_dir = resolve(settings.for_note(Some(&old_note_rel), ext), &old_ctx)
                    .ok()?
                    .dir;
                let new_dir = resolve(settings.for_note(Some(&new_note_rel), ext), &new_ctx)
                    .ok()?
                    .dir;
                let parent = Path::new(&asset.path)
                    .parent()
                    .and_then(|p| p.to_str())
                    .unwrap_or("")
                    .trim_matches('/');
                (parent == old_dir && new_dir != old_dir)
                    .then(|| (asset.clone(), new_dir))
            })
            .collect()
    };

    if candidates.is_empty() {
        return Ok(());
    }

    // Move files on disk, then update the index once.
    let mut moved: Vec<(String, String, AssetInfo)> = Vec::new();
    for (asset, new_dir) in &candidates {
        let old_abs = vault_root.join(&asset.path);
        let new_abs = vault_root.join(new_dir).join(&asset.file_name);
        if let Some(parent) = new_abs.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        register_self_writes(state, std::slice::from_ref(&old_abs));
        if std::fs::rename(&old_abs, &new_abs).is_err() {
            rollback_self_write(state, &old_abs);
            continue;
        }
        moved.push((
            asset.path.clone(),
            relative_path(&vault_root, &new_abs),
            asset.clone(),
        ));
    }

    if moved.is_empty() {
        return Ok(());
    }

    let pairs: Vec<(String, String)> = moved
        .iter()
        .map(|(old, new, _)| (old.clone(), new.clone()))
        .collect();
    {
        let mut vault = session.vault.write();
        for (old, new, info) in &moved {
            vault.asset_index.remove(old);
            let mut updated = info.clone();
            updated.path = new.clone();
            vault.asset_index.upsert(updated);
        }
    }

    // Rewrite embed targets in every note referencing a moved asset.
    crate::commands::common::rewrite_moved_asset_embeds(state, &vault_root, &pairs)?;

    Ok(())
}

fn relative_path(vault_root: &Path, abs: &Path) -> String {
    abs.strip_prefix(vault_root)
        .unwrap_or(abs)
        .to_string_lossy()
        .replace('\\', "/")
}
