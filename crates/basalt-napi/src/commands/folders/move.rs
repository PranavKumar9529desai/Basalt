//! Move paths: `move_paths` (with vault cache + search index updates).

use std::path::PathBuf;


use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::RenameRequest;
use crate::error::{AppError, AppResult};

use super::common::{canonical_vault_path, ensure_inside_vault};
use basalt_types::VaultPath;
pub fn move_paths(
    source_paths: Vec<String>,
    destination_rel_path: Option<String>,
    state: &AppState,
) -> AppResult<()> {
    if source_paths.is_empty() {
        return Err(AppError::Validation("no source paths provided".to_string()));
    }

    let vault_root = canonical_vault_path(&state)?;

    let destination_path = match destination_rel_path.as_deref() {
        Some(rel) if !rel.is_empty() => vault_root.join(rel),
        _ => vault_root.clone(),
    };

    if !destination_path.exists() {
        return Err(AppError::Validation(
            "destination folder does not exist".to_string(),
        ));
    }

    if !destination_path.is_dir() {
        return Err(AppError::Validation(
            "destination must be a folder".to_string(),
        ));
    }

    let destination_path = basalt_types::path_utils::canonicalize(&destination_path)
        .map_err(|e| AppError::Io(format!("invalid destination: {e}")))?;
    ensure_inside_vault(&destination_path, &vault_root)?;

    let mut source_pairs: Vec<(PathBuf, PathBuf)> = Vec::new();
    for raw_source in &source_paths {
        let source_candidate = match VaultPath::new(raw_source) {
            Ok(vp) => vp.to_fs_path(&vault_root),
            Err(_) => PathBuf::from(raw_source),
        };
        let source = basalt_types::path_utils::canonicalize(&source_candidate)
            .map_err(|e| AppError::Io(format!("invalid source path '{raw_source}': {e}")))?;
        ensure_inside_vault(&source, &vault_root)?;
        if source == destination_path {
            return Err(AppError::Validation(
                "cannot move an item into itself".to_string(),
            ));
        }

        if source.is_dir() && destination_path.starts_with(&source) {
            return Err(AppError::Validation(
                "cannot move a folder into itself or its descendant".to_string(),
            ));
        }

        let Some(file_name) = source.file_name() else {
            return Err(AppError::Validation(format!(
                "failed to resolve file name for '{raw_source}'"
            )));
        };

        let destination_item = destination_path.join(file_name);
        if destination_item.exists() {
            return Err(AppError::Validation(format!(
                "destination already contains '{}'",
                file_name.to_string_lossy()
            )));
        }

        source_pairs.push((source, destination_item));
    }

    // Every source move commits through the write lane: file renames via
    // `commit_rename`, folder trees via `commit_tree_rename`. The lane owns
    // the sorted per-path locks, target collision/containment checks,
    // self-write markers with rollback, workspace migrations and the
    // vault/db/search/body-cache/notify tail for each moved path.
    let session = state.session()?;
    let st = WriteState::from_session(&session);
    for (source, destination_item) in &source_pairs {
        if source.is_dir() {
            st.commit_tree_rename(
                RenameRequest::new(source.clone(), destination_item.clone()).noun("folder"),
            )?;
        } else {
            let from_lock = session.note_write_lock(source);
            let to_lock = session.note_write_lock(destination_item);
            st.commit_rename(
                &from_lock,
                &to_lock,
                RenameRequest::new(source.clone(), destination_item.clone()).noun("file"),
            )?;
        }
    }
    state.invalidate_tree_cache();

    Ok(())
}
