//! Disk restore and index synchronization for non-`.md` text leaves
//! (`.canvas`, `.excalidraw`, `.base`).

use std::path::{Path, PathBuf};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::super::common::{
    atomic_write_file, canonical_vault_path, ensure_inside_vault, index_upsert,
    register_self_write, register_self_writes, relative_vault_path, resolve_vault_path,
    rollback_self_write, rollback_self_writes,
};

fn missing_restore_parents(file: &Path, vault_root: &Path) -> AppResult<Vec<PathBuf>> {
    let parent = file
        .parent()
        .ok_or_else(|| AppError::Validation("restored file has no parent directory".to_string()))?;
    let mut to_create = Vec::new();
    let mut curr = parent;
    while !curr.exists() {
        to_create.push(curr.to_path_buf());
        curr = curr.parent().ok_or_else(|| {
            AppError::Validation("restored file parent is outside the vault".to_string())
        })?;
    }
    let existing =
        basalt_types::path_utils::canonicalize(curr).map_err(AppError::InvalidVaultPath)?;
    ensure_inside_vault(&existing, vault_root)?;
    to_create.reverse();
    Ok(to_create)
}

/// Write a restored `.canvas`, `.excalidraw`, or `.base` leaf atomically and
/// synchronize vault, search, and asset indices without altering raw content.
pub(super) fn write_non_md_recovery_version(
    path: &str,
    content: &str,
    state: &AppState,
) -> AppResult<()> {
    let abs = resolve_vault_path(path, state)?;
    let vault_root = canonical_vault_path(state)?;
    ensure_inside_vault(&abs, &vault_root)?;

    let created_parents = missing_restore_parents(&abs, &vault_root)?;
    if !created_parents.is_empty() {
        register_self_writes(state, &created_parents);
        for parent in &created_parents {
            if let Err(error) = std::fs::create_dir_all(parent) {
                rollback_self_writes(state, &created_parents);
                return Err(AppError::Io(format!(
                    "failed to create recovery folder: {error}"
                )));
            }
        }
    }

    register_self_write(state, &abs);
    if let Err(error) = atomic_write_file(&abs, content) {
        rollback_self_write(state, &abs);
        return Err(AppError::Io(format!("failed to write file: {error}")));
    }

    let abs = basalt_types::path_utils::canonicalize(&abs)
        .map_err(|error| AppError::Io(format!("canonicalize failed: {error}")))?;
    let relative_path = relative_vault_path(&abs, &vault_root)?;
    let session = state.session()?;

    if basalt_types::is_note_path(&abs) {
        let saved_meta = {
            let mut vault = session.vault.write();
            vault.add_note(&relative_path, content);
            let (mtime, ctime) = basalt_vault::tree::path_timestamps(&abs);
            vault.set_timestamps(&relative_path, mtime, ctime);
            vault.metadata(&relative_path).cloned()
        };
        index_upsert(state, &relative_path, content);
        if let Some(meta) = saved_meta {
            state.sync_note_to_db(&relative_path, &abs, &meta);
        }
        session.invalidate_cached_note(&relative_path);
    } else {
        if let Some(info) = basalt_vault::build_asset_info(&abs, &vault_root) {
            session.vault.write().upsert_asset(info);
        }
        state.invalidate_tree_cache();
    }

    Ok(())
}
