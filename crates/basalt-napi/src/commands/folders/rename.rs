//! Rename folders and attachments: `rename_path` (with wikilink path
//! rewriting).

use std::path::PathBuf;


use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, index_remove, index_upsert, register_self_writes,
    rel_prefix, resolve_rename_target_name,
};
use super::RenamePathResult;
use basalt_parser::{rewrite_wikilinks_path, PathRename};
use basalt_types::VaultPath;

#[path = "move_rename_tests.rs"]
#[cfg(test)]
mod tests;

/// Rename a folder or attachment (non-`.md`) in place (same parent) and keep
/// the vault consistent with itself. Notes must use [`rename_note`]; this
/// path exists for the tree's "Rename" on folders and non-note files.
///
/// Follows the write choke point contract (see the module header):
///   1. Self-write markers for the item, its new path, and every descendant
///      (both sides) BEFORE touching disk.
///   2. `fs::rename`; for folders, wikilinks pointing inside the old folder
///      are rewritten across the vault (content-diffed, only changed files
///      written back).
///   3. Vault cache + search index follow every moved document.
///   4. Emits NOTHING — the frontend refreshes its own tree.
pub fn rename_path(
    path: String,
    new_name: String,
    state: &AppState,
) -> AppResult<RenamePathResult> {
    rename_path_impl(&path, &new_name, &state)
}

/// Testable core of [`rename_path`] — see the wrapper for the contract.
fn rename_path_impl(path: &str, new_name: &str, state: &AppState) -> AppResult<RenamePathResult> {
    let vault_root = canonical_vault_path(state)?;

    let old_candidate = match VaultPath::new(path) {
        Ok(vp) => vp.to_fs_path(&vault_root),
        Err(_) => PathBuf::from(path),
    };
    let old_abs = basalt_types::path_utils::canonicalize(&old_candidate)
        .map_err(|e| AppError::Io(format!("invalid path '{path}': {e}")))?;
    ensure_inside_vault(&old_abs, &vault_root)?;
    if !old_abs.exists() {
        return Err(AppError::Validation(format!(
            "path does not exist: {}",
            old_abs.display()
        )));
    }

    let is_folder = old_abs.is_dir();
    let old_name = old_abs
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| AppError::Validation("invalid path name".to_string()))?;

    // Notes are renamed via rename_note (wikilink rewrite by stem). Guard the
    // generic entry so an accidental call never silently skips link rewriting.
    if !is_folder && old_name.to_ascii_lowercase().ends_with(".md") {
        return Err(AppError::Validation(
            "notes must be renamed with rename_note".to_string(),
        ));
    }

    let target = resolve_rename_target_name(old_name, new_name, is_folder)?;
    let parent = old_abs
        .parent()
        .ok_or_else(|| AppError::Validation("invalid parent directory".to_string()))?;
    let new_abs = parent.join(&target);

    if new_abs == old_abs {
        return Err(AppError::Validation(
            "the item already has that name".to_string(),
        ));
    }
    if new_abs.exists() {
        return Err(AppError::Validation(format!(
            "an item named '{target}' already exists"
        )));
    }

    let old_rel = VaultPath::from_fs_path(&vault_root, &old_abs)
        .map(|v| v.into_inner())
        .map_err(|e| AppError::Validation(e.to_string()))?;
    let new_rel = VaultPath::from_fs_path(&vault_root, &new_abs)
        .map(|v| v.into_inner())
        .map_err(|e| AppError::Validation(e.to_string()))?;

    // Every moved `.md` document (old → new pair).
    let mut descendants: Vec<(String, String)> = Vec::new();
    // Every moved asset-index row under a renamed folder (old → new pair).
    let mut asset_descendants: Vec<(String, String)> = Vec::new();
    if is_folder {
        let prefix_rel = format!("{old_rel}/");
        let session = state.session()?;
        let vault = session.vault.read();
        for p in vault.paths_under(&old_rel) {
            if let Some(suffix) = p.strip_prefix(&prefix_rel) {
                let target = format!("{new_rel}/{suffix}");
                descendants.push((p, target));
            }
        }
        for asset in vault.asset_index.iter() {
            if let Some(suffix) = asset.path.strip_prefix(&prefix_rel) {
                asset_descendants.push((asset.path.clone(), format!("{new_rel}/{suffix}")));
            }
        }
    }

    // 1. Self-writes BEFORE disk: the item, its new path, and both sides of
    //    every descendant transition.
    let mut self_write_paths: Vec<PathBuf> = vec![old_abs.clone(), new_abs.clone()];
    for (old_d, new_d) in descendants.iter().chain(asset_descendants.iter()) {
        let old_fs = match VaultPath::new(old_d) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(old_d),
        };
        let new_fs = match VaultPath::new(new_d) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(new_d),
        };
        self_write_paths.push(old_fs);
        self_write_paths.push(new_fs);
    }
    register_self_writes(state, &self_write_paths);

    // 2. Move the item.
    std::fs::rename(&old_abs, &new_abs)
        .map_err(|e| AppError::Io(format!("failed to rename '{}': {e}", old_abs.display())))?;
    if let Some(db) = state.current_workspace_db() {
        if let Err(error) = db.migrate_folder_view_move(&old_rel, &new_rel, is_folder) {
            eprintln!("[folder_view] failed to migrate rename {old_rel} -> {new_rel}: {error}");
        }
        if let Err(error) = db.migrate_recovery_paths(&[(old_rel.clone(), new_rel.clone())]) {
            eprintln!("[recovery] failed to migrate rename {old_rel} -> {new_rel}: {error}");
        }
        let rekey_res = if is_folder {
            db.rekey_file_view_state_prefix(&old_rel, &new_rel)
        } else {
            db.rekey_file_view_state(&old_rel, &new_rel)
        };
        if let Err(error) = rekey_res {
            eprintln!("[view_state] failed to rekey rename {old_rel} -> {new_rel}: {error}");
        }
    }
    if let Ok(session) = state.session() {
        session.invalidate_cached_note(&old_rel);
        for (old_d, _) in &descendants {
            session.invalidate_cached_note(old_d);
        }
    }

    if is_folder {
        if let Ok(session) = state.session() {
            session.vault.write().rekey_empty_dir_prefix(&old_rel, &new_rel);
        }
        state.invalidate_tree_cache();
    }

    if !is_folder {
        // The self-write markers above suppress the watcher, so indices must
        // be carried to the new path here (mirroring move/delete): the asset
        // row by path key, and searchable files (PDF/Office, canvas, …)
        // additionally in graph metadata + the search index.
        let searchable = basalt_types::is_searchable_path(&new_abs);
        if let Ok(session) = state.session() {
            let mut vault = session.vault.write();
            if let Some(mut info) = vault.asset_index.remove(&old_rel) {
                info.file_name = target.clone();
                info.path = new_rel.clone();
                vault.asset_index.upsert(info);
            }
            if searchable {
                if let Some(meta) = vault.metadata(&old_rel).cloned() {
                    vault.replace_path(&old_rel, &new_rel);
                    vault.remove_note(&old_rel);
                    vault.add_note_metadata(&new_rel, meta);
                }
            }
        }
        if searchable {
            index_remove(state, &old_rel);
            if basalt_types::is_note_path(&new_abs) {
                if let Ok(content) = std::fs::read_to_string(&new_abs) {
                    index_upsert(state, &new_rel, &content);
                }
            }
        }
        state.invalidate_tree_cache();
        return Ok(RenamePathResult {
            path: new_rel,
            name: target,
            moved: Vec::new(),
            updated_files: Vec::new(),
        });
    }

    // 3. Folder: find every note (anywhere) whose wikilinks point inside the
    //    old folder, then rewrite them at their (possibly new) on-disk path.
    let path_rename = PathRename::new(
        &rel_prefix(&old_abs, &vault_root),
        &rel_prefix(&new_abs, &vault_root),
    );
    let mut candidates: Vec<String> = Vec::new();
    {
        let session = state.session()?;
        let vault = session.vault.read();
        for p in vault.note_paths() {
            if !p.ends_with(".md") {
                continue;
            }
            let has_link = vault
                .metadata(&p)
                .map(|meta| meta.links.iter().any(|t| path_rename.matches(t)))
                .unwrap_or(false);
            if has_link {
                candidates.push(p);
            }
        }
    }

    let mut updated_files: Vec<String> = Vec::new();
    let mut rewritten: Vec<(String, String)> = Vec::new();
    let session = state.session()?;
    let st = crate::core::write_choke::WriteState::from_session(&session);
    for c in &candidates {
        // A candidate that moved is read/rewritten at its NEW path.
        let disk = descendants
            .iter()
            .find(|(old_d, _)| old_d == c)
            .map(|(_, new_d)| new_d.clone())
            .unwrap_or_else(|| c.clone());
        let disk_fs = match VaultPath::new(&disk) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(&disk),
        };
        let Ok(content) = std::fs::read_to_string(&disk_fs) else {
            continue;
        };
        let next = rewrite_wikilinks_path(&content, &path_rename);
        if next != content {
            // The rewrite goes through the write lane: per-path lock, atomic
            // write, vault + search indexes and the VaultDb note+stamp row.
            let lock = session.note_write_lock(&disk_fs);
            st.commit(
                &lock,
                crate::core::write_lane::CommitRequest::new(
                    disk_fs.clone(),
                    crate::core::write_choke::ExpectedRev::Blind,
                    false,
                    crate::core::write_lane::IndexPolicy::Note,
                ),
                |_existing| Ok(next.clone()),
            )
            .map_err(|e| AppError::Io(format!("failed to update '{disk}': {e}")))?;
            updated_files.push(disk.clone());
            rewritten.push((disk, next));
        }
    }

    // 4. Cache: drop every old document, re-add at its new path. Content for
    //    rewritten candidates comes from the rewrite pass; everything else is
    //    read fresh (moved members unchanged by a rewrite).
    let mut contents: Vec<(String, String, String)> = Vec::new();
    for (old_d, new_d) in &descendants {
        let content = if let Some((_, next)) = rewritten.iter().find(|(p, _)| p == new_d) {
            next.clone()
        } else {
            let new_fs = match VaultPath::new(new_d) {
                Ok(vp) => vp.to_fs_path(&vault_root),
                Err(_) => PathBuf::from(new_d),
            };
            std::fs::read_to_string(&new_fs).unwrap_or_default()
        };
        contents.push((old_d.clone(), new_d.clone(), content));
    }
    {
        let session = state.session()?;
        let mut vault = session.vault.write();
        for (old_d, _, _) in &contents {
            vault.remove_note(old_d);
        }
        for (_, new_d, content) in &contents {
            vault.add_note(new_d, content);
        }
        // Descendant assets (.base, media, plugin files) are not graph
        // documents, so `contents` never sees them; rekey their rows by
        // path prefix like `move_paths` does.
        let prefix_rel = format!("{old_rel}/");
        let moved_assets: Vec<String> = vault
            .asset_index
            .iter()
            .filter(|asset| asset.path.starts_with(&prefix_rel))
            .map(|asset| asset.path.clone())
            .collect();
        for old_asset in moved_assets {
            if let Some(suffix) = old_asset.strip_prefix(&prefix_rel) {
                let new_asset = format!("{new_rel}/{suffix}");
                if let Some(mut info) = vault.asset_index.remove(&old_asset) {
                    info.file_name =
                        new_asset.rsplit('/').next().unwrap_or(&new_asset).to_string();
                    info.path = new_asset;
                    vault.asset_index.upsert(info);
                }
            }
        }
        for (disk, next) in &rewritten {
            session.invalidate_cached_note(disk);
            if !descendants.iter().any(|(_, d)| d == disk) {
                vault.add_note(disk, next);
            }
        }
    }

    // 5. Search index follows every moved document and rewritten external note.
    for (old_d, new_d, content) in &contents {
        index_remove(state, old_d);
        index_upsert(state, new_d, content);
    }
    for (disk, next) in &rewritten {
        if !descendants.iter().any(|(_, d)| d == disk) {
            index_upsert(state, disk, next);
        }
    }

    // 6. Sync updated notes to VaultDb: moved documents change key, so drop
    //    the old one and upsert the new; external rewrites keep their key.
    //    Metadata is collected under the read guard so the redb fsync below
    //    does not hold the vault lock.
    if let Ok(session) = state.session() {
        let abs_of = |rel: &str| match VaultPath::new(rel) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(rel),
        };
        let sync_plan: Vec<(Option<String>, String, PathBuf, basalt_types::FileMetadata)> = {
            let vault = session.vault.read();
            let mut plan = Vec::new();
            for (old_d, new_d, _) in &contents {
                if let Some(meta) = vault.metadata(new_d).cloned() {
                    plan.push((Some(old_d.clone()), new_d.clone(), abs_of(new_d), meta));
                }
            }
            for (disk, _) in &rewritten {
                if descendants.iter().any(|(_, d)| d == disk) {
                    continue;
                }
                if let Some(meta) = vault.metadata(disk).cloned() {
                    plan.push((None, disk.clone(), abs_of(disk), meta));
                }
            }
            plan
        };
        for (old_d, new_d, abs, meta) in &sync_plan {
            if let Some(old_d) = old_d {
                state.remove_note_from_db(old_d);
            }
            state.sync_note_to_db(new_d, abs, meta);
        }
    }

    Ok(RenamePathResult {
        path: new_rel,
        name: target,
        moved: descendants,
        updated_files,
    })
}
