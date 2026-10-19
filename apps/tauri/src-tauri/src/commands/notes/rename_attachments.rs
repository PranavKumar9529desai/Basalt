//! Attachment relocation when a note is renamed: moves assets owned by the
//! renamed note and rewrites embed targets.

use crate::app_state::AppState;
use crate::commands::common::{
    index_upsert, register_self_writes, rollback_self_write, strip_asset_ext,
};
use crate::error::{AppError, AppResult};

/// Move assets owned by the renamed note when organization is `by_note` and
/// `renameAttachmentsWithNote` is enabled; rewrite `![[...]]` embed targets in
/// every note that references a moved asset.
///
/// `settings` is the config settings map (may be `None` in tests → defaults:
/// enabled, org `flat`, folder `_attachments`).
pub(super) fn rename_attachments_for_note(
    state: &AppState,
    settings: Option<&std::collections::HashMap<String, serde_json::Value>>,
    old_note_abs: &std::path::Path,
    _new_note_abs: &std::path::Path,
    old_stem: &str,
    new_stem: &str,
) -> AppResult<()> {
    use basalt_vault::asset_index::AssetInfo;

    let get = |key: &str| settings.and_then(|s| s.get(key)).and_then(|v| v.as_str());

    let rename_enabled = settings
        .and_then(|s| s.get("renameAttachmentsWithNote"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if !rename_enabled {
        return Ok(());
    }

    let organization = get("attachmentOrganization").unwrap_or("flat");
    if organization != "by_note" {
        // Only by_note organization moves assets on note rename.
        return Ok(());
    }

    let attachments_dir = get("attachmentFolder").unwrap_or("_attachments");
    let session = state.session()?;
    let vault_root = session.path.clone();
    let old_note_rel = old_note_abs
        .strip_prefix(&vault_root)
        .unwrap_or(old_note_abs)
        .to_string_lossy()
        .replace('\\', "/");
    let old_dir = vault_root.join(attachments_dir).join(old_stem);
    let new_dir = vault_root.join(attachments_dir).join(new_stem);

    // Collect assets embedded by the old note, located under its by_note dir.
    let assets_to_move: Vec<AssetInfo> = {
        let vault = session.vault.read();
        vault
            .asset_index
            .all()
            .into_iter()
            .filter(|a| {
                a.embeds_by.iter().any(|p| p == &old_note_rel)
                    && vault_root.join(&a.path).starts_with(&old_dir)
            })
            .collect()
    };

    if assets_to_move.is_empty() {
        return Ok(());
    }

    // Actually move files + update index; collect relative old/new path pairs.
    let mut moved: Vec<(String, String)> = Vec::new();
    {
        let mut vault = session.vault.write();

        for asset in &assets_to_move {
            let asset_abs = vault_root.join(&asset.path);
            let asset_path = asset_abs.as_path();
            let rel = asset_path
                .strip_prefix(&old_dir)
                .unwrap_or(std::path::Path::new(&asset.file_name));
            let new_abs = new_dir.join(rel);
            if let Some(parent) = new_abs.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            register_self_writes(state, std::slice::from_ref(&asset_abs));
            if std::fs::rename(&asset_abs, &new_abs).is_err() {
                continue;
            }
            let new_rel = new_abs
                .strip_prefix(&vault_root)
                .unwrap_or(&new_abs)
                .to_string_lossy()
                .replace('\\', "/");

            vault.asset_index.remove(&asset.path);
            let mut updated = asset.clone();
            updated.path = new_rel.clone();
            vault.asset_index.upsert(updated);

            moved.push((asset.path.clone(), new_rel));
        }
    }

    // Rewrite embed targets in every note referencing a moved asset.
    if !moved.is_empty() {
        let candidates: Vec<String> = {
            let vault = session.vault.read();
            vault
                .note_paths()
                .into_iter()
                .filter(|p| p.ends_with(".md"))
                .collect()
        };

        // (relative path, new content) for every note whose embeds changed.
        let mut rewritten: Vec<(String, String)> = Vec::new();
        for (old_path, new_path) in &moved {
            // Compute embed target: relative path without extension.
            // ![[old_target]] → ![[new_target]] preserves alias/anchor.
            let old_target = strip_asset_ext(std::path::Path::new(old_path));
            let new_target = strip_asset_ext(std::path::Path::new(new_path));

            let needle = format!("![[{}", old_target);
            let replacement = format!("![[{}", new_target);

            for note_path in &candidates {
                let note_fs = match basalt_types::VaultPath::new(note_path) {
                    Ok(vp) => vp.to_fs_path(&vault_root),
                    Err(_) => std::path::PathBuf::from(note_path),
                };
                let Ok(content) = std::fs::read_to_string(&note_fs) else {
                    continue;
                };
                if !content.contains(&needle) {
                    continue;
                }
                let next = content.replace(&needle, &replacement);
                if next == content {
                    continue;
                }
                // A note referencing several moved assets is rewritten once
                // per asset; keep only the latest content for cache/index.
                if let Some(entry) = rewritten.iter_mut().find(|(p, _)| p == note_path) {
                    entry.1 = next;
                } else {
                    rewritten.push((note_path.clone(), next));
                }
            }
        }

        if !rewritten.is_empty() {
            let rewrite_paths: Vec<std::path::PathBuf> = rewritten
                .iter()
                .map(|(p, _)| match basalt_types::VaultPath::new(p) {
                    Ok(vp) => vp.to_fs_path(&vault_root),
                    Err(_) => std::path::PathBuf::from(p),
                })
                .collect();
            // 1. Self-write markers BEFORE the disk I/O.
            register_self_writes(state, &rewrite_paths);

            // 2. Disk writes; roll back markers on any failure.
            for (idx, (note_path, next)) in rewritten.iter().enumerate() {
                if let Err(e) = std::fs::write(&rewrite_paths[idx], next) {
                    for p in &rewrite_paths {
                        rollback_self_write(state, p);
                    }
                    return Err(AppError::Io(format!(
                        "failed to update embeds in '{note_path}': {e}"
                    )));
                }
            }

            // 3. Vault cache + search index + VaultDb for every rewritten note.
            {
                let mut vault = session.vault.write();
                for (note_path, next) in &rewritten {
                    vault.add_note(note_path, next);
                }
            }
            for (note_path, next) in &rewritten {
                index_upsert(state, note_path, next);
            }
            let vault = session.vault.read();
            for (idx, (note_path, _)) in rewritten.iter().enumerate() {
                if let Some(meta) = vault.metadata(note_path).cloned() {
                    state.sync_note_to_db(note_path, &rewrite_paths[idx], &meta);
                }
            }
        }
    }

    Ok(())
}
