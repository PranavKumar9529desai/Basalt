//! Rename folders and attachments: `rename_path` (with wikilink path
//! rewriting).

use std::path::PathBuf;

use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitItem, BatchCommitOptions, BatchCommitRequest, PrepareOutcome, RenameRequest,
};
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, rel_prefix, resolve_rename_target_name,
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
/// 1. The structural move goes through the write lane: file renames via
///    [`WriteState::commit_rename`], folder trees via
///    [`WriteState::commit_tree_rename`] (per-path locks, collision/containment
///    checks, self-write markers + rollback, workspace migrations and the
///    vault/db/search/body-cache/notify tail).
/// 2. For folders, wikilinks pointing inside the old folder are rewritten
///    across the vault through one write-lane content batch.
/// 3. Emits NOTHING — the frontend refreshes its own tree.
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

    let session = state.session()?;
    let st = WriteState::from_session(&session);
    let req = RenameRequest::new(old_abs.clone(), new_abs.clone());

    if !is_folder {
        let from_lock = session.note_write_lock(&old_abs);
        let to_lock = session.note_write_lock(&new_abs);
        let outcome = st.commit_rename(&from_lock, &to_lock, req.noun("file"))?;
        state.invalidate_tree_cache();
        return Ok(RenamePathResult {
            path: outcome.to_relative_path,
            name: target,
            moved: Vec::new(),
            updated_files: Vec::new(),
        });
    }

    // 1. Move the folder tree through the lane. The outcome reports every
    //    moved document pair derived from the pre-move vault cache.
    let outcome = st.commit_tree_rename(req.noun("folder"))?;
    state.invalidate_tree_cache();

    // 2. Find every note (anywhere) whose wikilinks point inside the old
    //    folder; vault paths now carry their post-move keys, so candidates are
    //    read and rewritten at their new on-disk paths.
    let path_rename = PathRename::new(
        &rel_prefix(&old_abs, &vault_root),
        &rel_prefix(&new_abs, &vault_root),
    );
    let mut candidates: Vec<String> = Vec::new();
    {
        let vault = session.vault.read();
        for p in vault.note_paths() {
            if !p.ends_with(".md") {
                continue;
            }
            let has_link = vault
                .metadata(&p)
                .map(|meta| meta.links().iter().any(|t| path_rename.matches(t)))
                .unwrap_or(false);
            if has_link {
                candidates.push(p);
            }
        }
    }

    let mut updated_files: Vec<String> = Vec::new();
    let mut disks: Vec<String> = Vec::with_capacity(candidates.len());
    let mut requests: Vec<BatchCommitRequest> = Vec::with_capacity(candidates.len());
    for c in &candidates {
        let disk_fs = match VaultPath::new(c) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(c),
        };
        disks.push(c.clone());
        requests.push(BatchCommitRequest::new(disk_fs));
    }
    // Every rewrite commits in one batch: sorted per-path locks, one atomic
    // write per changed note, and one batched vault/search/VaultDb/cache tail
    // instead of a per-note commit.
    let outcomes = st.commit_batch(requests, BatchCommitOptions::default(), |_req, existing| {
        let Some(bytes) = existing else {
            return Ok(PrepareOutcome::Skip);
        };
        let Ok(content) = std::str::from_utf8(bytes) else {
            return Ok(PrepareOutcome::Skip);
        };
        let next = rewrite_wikilinks_path(content, &path_rename);
        if next == content {
            Ok(PrepareOutcome::Skip)
        } else {
            Ok(PrepareOutcome::Apply(next))
        }
    })?;
    for (disk, item) in disks.into_iter().zip(outcomes) {
        if let BatchCommitItem::Applied(_) = item {
            updated_files.push(disk);
        }
    }
    state.invalidate_tree_cache();

    Ok(RenamePathResult {
        path: outcome.to_relative_path,
        name: target,
        moved: outcome.moved,
        updated_files,
    })
}
