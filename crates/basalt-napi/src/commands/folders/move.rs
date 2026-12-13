//! Move paths: `move_paths` (with vault cache + search index updates).

use std::path::PathBuf;


use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, index_remove, index_upsert, register_self_writes,
};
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
            let session = state.session()?;
            let vault = session.vault.read();
            let old_rel = VaultPath::from_fs_path(&vault_root, source)
                .map(|v| v.into_inner())
                .map_err(|e| AppError::Validation(e.to_string()))?;
            let prefix_rel = format!("{old_rel}/");
            let found_paths: Vec<String> = vault.paths_under(&old_rel);
            drop(vault);

            for old_path in found_paths {
                if let Some(suffix) = old_path.strip_prefix(&prefix_rel) {
                    if let Ok(vp) = VaultPath::new(&old_path) {
                        self_write_paths.push(vp.to_fs_path(&vault_root));
                    }
                    self_write_paths.push(destination_item.join(suffix));
                }
            }
        }
    }
    register_self_writes(&state, &self_write_paths);

    for (source, destination_item) in &source_pairs {
        std::fs::rename(source, destination_item)
            .map_err(|e| AppError::Io(format!("failed to move '{}': {e}", source.display())))?;
    }

    if let Some(db) = state.current_workspace_db() {
        let mut recovery_renames: Vec<(String, String)> = Vec::new();
        for (source, destination_item) in &source_pairs {
            if let (Ok(src_rel), Ok(dst_rel)) = (
                VaultPath::from_fs_path(&vault_root, source),
                VaultPath::from_fs_path(&vault_root, destination_item),
            ) {
                let src_rel = src_rel.into_inner();
                let dst_rel = dst_rel.into_inner();
                let is_dir = destination_item.is_dir();
                if let Err(error) = db.migrate_folder_base_move(&src_rel, &dst_rel, is_dir) {
                    eprintln!("[folder_base] failed to migrate move: {error}");
                }
                if let Err(error) = db.migrate_folder_view_move(&src_rel, &dst_rel, is_dir) {
                    eprintln!("[folder_view] failed to migrate move: {error}");
                }
                let rekey_res = if is_dir {
                    db.rekey_file_view_state_prefix(&src_rel, &dst_rel)
                } else {
                    db.rekey_file_view_state(&src_rel, &dst_rel)
                };
                if let Err(error) = rekey_res {
                    eprintln!("[view_state] failed to rekey move {src_rel} -> {dst_rel}: {error}");
                }
                recovery_renames.push((src_rel, dst_rel));
            }
        }
        if !recovery_renames.is_empty() {
            if let Err(error) = db.migrate_recovery_paths(&recovery_renames) {
                eprintln!("[recovery] failed to migrate move: {error}");
            }
        }
    }

    // Non-note files are vault assets (a `.base` included). The self-write
    // markers above suppress the watcher, so their index rows must be carried
    // to the new path here — by path key, never by re-reading the bytes as a
    // note, which would put an image or a `.base` into the graph.
        if let Ok(session) = state.session() {
            let mut vault = session.vault.write();
            for (source, destination_item) in &source_pairs {
                let (Ok(src_rel), Ok(dst_rel)) = (
                    VaultPath::from_fs_path(&vault_root, source),
                    VaultPath::from_fs_path(&vault_root, destination_item),
                ) else {
                    continue;
                };
                let src_rel = src_rel.into_inner();
                let dst_rel = dst_rel.into_inner();
                if let Some(parent) = std::path::Path::new(&src_rel)
                    .parent()
                    .and_then(|p| p.to_str())
                    .filter(|p| !p.is_empty())
                {
                    if vault_root.join(parent).is_dir() {
                        vault.add_empty_dir(parent);
                    }
                }
                if destination_item.is_file() && !basalt_types::is_note_path(destination_item) {
                    if let Some(mut info) = vault.asset_index.remove(&src_rel) {
                        info.file_name = dst_rel.rsplit('/').next().unwrap_or(&dst_rel).to_string();
                        info.path = dst_rel;
                        vault.asset_index.upsert(info);
                    }
                } else if destination_item.is_dir() {
                    vault.rekey_empty_dir_prefix(&src_rel, &dst_rel);
                    let prefix_rel = format!("{src_rel}/");
                    let moved_assets: Vec<String> = vault
                        .asset_index
                        .iter()
                        .filter(|asset| asset.path.starts_with(&prefix_rel))
                        .map(|asset| asset.path.clone())
                        .collect();
                    for old_asset in moved_assets {
                        if let Some(suffix) = old_asset.strip_prefix(&prefix_rel) {
                            let new_asset = format!("{dst_rel}/{suffix}");
                            if let Some(mut info) = vault.asset_index.remove(&old_asset) {
                                info.file_name =
                                    new_asset.rsplit('/').next().unwrap_or(&new_asset).to_string();
                                info.path = new_asset;
                                vault.asset_index.upsert(info);
                            }
                        }
                    }
                }
            }
        }

    struct MovedNoteFile {
        src_rel: String,
        dst_rel: String,
        content: Option<String>,
        mtime: Option<u64>,
        ctime: Option<u64>,
    }

    // Pre-read all file content outside the vault write lock. Check `dst`
    // because `std::fs::rename` above already moved `src` -> `dst`.
    let mut file_ops: Vec<MovedNoteFile> = Vec::new();
    for (src, dst) in &source_pairs {
        let src_rel = VaultPath::from_fs_path(&vault_root, src)
            .map(|v| v.into_inner())
            .map_err(|e| AppError::Validation(e.to_string()))?;
        let dst_rel = VaultPath::from_fs_path(&vault_root, dst)
            .map(|v| v.into_inner())
            .map_err(|e| AppError::Validation(e.to_string()))?;

        if dst.is_file() {
            let content = basalt_types::is_note_path(dst)
                .then(|| std::fs::read_to_string(dst).ok())
                .flatten();
            let (mtime, ctime) = basalt_vault::tree::path_timestamps(dst);
            file_ops.push(MovedNoteFile {
                src_rel,
                dst_rel,
                content,
                mtime,
                ctime,
            });
        } else if dst.is_dir() {
            let prefix_rel = format!("{src_rel}/");
            let session = state.session()?;
            let vault = session.vault.read();
            let found_paths: Vec<String> = vault.paths_under(&src_rel);
            drop(vault);

            for old_path in found_paths {
                if let Some(suffix) = old_path.strip_prefix(&prefix_rel) {
                    let new_path = format!("{dst_rel}/{suffix}");
                    let new_fs = dst.join(suffix);
                    let content = basalt_types::is_note_path(&new_fs)
                        .then(|| std::fs::read_to_string(&new_fs).ok())
                        .flatten();
                    let (mtime, ctime) = basalt_vault::tree::path_timestamps(&new_fs);
                    file_ops.push(MovedNoteFile {
                        src_rel: old_path,
                        dst_rel: new_path,
                        content,
                        mtime,
                        ctime,
                    });
                }
            }
        }
    }

    // Single vault write lock — no disk I/O inside.
    let moved_md: Vec<(String, String, Option<String>)>;
    {
        let session = state.session()?;
        let mut vault = session.vault.write();

        for op in &file_ops {
            session.invalidate_cached_note(&op.src_rel);
            vault.remove_note(&op.src_rel);
            if let Some(c) = &op.content {
                vault.replace_path(&op.src_rel, &op.dst_rel);
                vault.add_note(&op.dst_rel, c);
                vault.set_timestamps(&op.dst_rel, op.mtime, op.ctime);
            }
        }
        moved_md = file_ops
            .into_iter()
            .map(|op| (op.src_rel, op.dst_rel, op.content))
            .collect();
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
