//! Move paths: `move_paths` (with vault cache + search index updates).

use std::path::PathBuf;

use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, index_remove, index_upsert, register_self_writes,
};
use basalt_types::VaultPath;
#[tauri::command]
pub fn move_paths(
    source_paths: Vec<String>,
    destination_rel_path: Option<String>,
    state: State<AppState>,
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

    // Choke point: a move is a batch of rename syscalls, and without markers
    // the watcher would emit a create/remove pair (plus descendant pairs) for
    // every file in the move — the frontend would reconcile each, producing
    // O(n) UI refreshes from one user action. Markers suppress those events;
    // the vault cache above still holds the pre-move paths while we re-index
    // under the write lock, and the tree is re-derived once afterward.
    let mut self_write_paths: Vec<PathBuf> = Vec::new();
    for (source, destination_item) in &source_pairs {
        self_write_paths.push(source.clone());
        self_write_paths.push(destination_item.clone());
        if source.is_dir() {
            let vault = state
                .vault
                .read()
                .map_err(|_| AppError::LockPoisoned("vault"))?;
            let old_rel = VaultPath::from_fs_path(&vault_root, source)
                .map(|v| v.into_inner())
                .unwrap_or_else(|_| source.to_string_lossy().to_string());
            let prefix_rel = format!("{old_rel}/");
            let prefix_abs = format!("{}/", source.to_string_lossy());
            let found_paths: Vec<String> = vault
                .paths_under(&old_rel)
                .into_iter()
                .chain(vault.paths_under(&source.to_string_lossy()))
                .collect();
            drop(vault);

            for old_path in found_paths {
                let suffix = if old_path.starts_with(&prefix_rel) {
                    old_path.trim_start_matches(&prefix_rel).to_string()
                } else {
                    old_path.trim_start_matches(&prefix_abs).to_string()
                };
                let old_fs = match VaultPath::new(&old_path) {
                    Ok(vp) => vp.to_fs_path(&vault_root),
                    Err(_) => PathBuf::from(&old_path),
                };
                self_write_paths.push(old_fs);
                self_write_paths.push(destination_item.join(&suffix));
            }
        }
    }
    register_self_writes(&state, &self_write_paths);

    for (source, destination_item) in &source_pairs {
        std::fs::rename(source, destination_item)
            .map_err(|e| AppError::Io(format!("failed to move '{}': {e}", source.display())))?;
    }

    // Pre-read all file content outside the vault write lock.
    let mut file_ops: Vec<(String, String, Option<String>)> = Vec::new();
    for (src, dst) in &source_pairs {
        let src_rel = VaultPath::from_fs_path(&vault_root, src)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| src.to_string_lossy().to_string());
        let dst_rel = VaultPath::from_fs_path(&vault_root, dst)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| dst.to_string_lossy().to_string());

        if src.is_file() {
            let content = std::fs::read_to_string(dst).ok();
            file_ops.push((src_rel, dst_rel, content));
        } else if src.is_dir() {
            let prefix_rel = format!("{src_rel}/");
            let prefix_abs = format!("{}/", src.to_string_lossy());
            let vault = state
                .vault
                .read()
                .map_err(|_| AppError::LockPoisoned("vault"))?;
            let found_paths: Vec<String> = vault
                .paths_under(&src_rel)
                .into_iter()
                .chain(vault.paths_under(&src.to_string_lossy()))
                .collect();
            drop(vault);

            for old_path in found_paths {
                let suffix = if old_path.starts_with(&prefix_rel) {
                    old_path.trim_start_matches(&prefix_rel).to_string()
                } else {
                    old_path.trim_start_matches(&prefix_abs).to_string()
                };
                let new_path = format!("{dst_rel}/{suffix}");
                let new_fs = dst.join(&suffix);
                let content = std::fs::read_to_string(&new_fs).ok();
                file_ops.push((old_path, new_path, content));
            }
        }
    }

    // Single vault write lock — no disk I/O inside.
    let moved_md: Vec<(String, String, Option<String>)>;
    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;

        for (source_str, destination_str, content) in &file_ops {
            vault.remove_note(source_str);
            if let Some(c) = content {
                vault.add_note(destination_str, c);
            }
        }
        moved_md = file_ops; // all file_ops entries are .md by construction
    }

    // The watcher is suppressed for self-moves — take over its index duty:
    // remove old paths, upsert moved content at new paths.
    for (source_str, destination_str, content) in &moved_md {
        index_remove(&state, source_str);
        if let Some(c) = content {
            index_upsert(&state, destination_str, c);
        }
    }

    Ok(())
}
