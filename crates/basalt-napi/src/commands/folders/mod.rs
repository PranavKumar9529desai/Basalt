//! Folder lifecycle commands: create, delete, move, and rename (with wikilink
//! path rewriting).

use std::path::PathBuf;

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, index_remove, prune_nested_paths,
    register_self_writes, relative_vault_path, resolve_parent_dir, resolve_vault_path,
};
use basalt_types::path_utils::resolve_creation_path;

mod common;
#[path = "move.rs"]
mod mv;
mod rename;
pub use mv::move_paths;
pub use rename::rename_path;

/// Result of renaming a folder or attachment. The `.moved` pairs cover every
/// document that relocated, so the frontend can repoint any open tab tracking
/// a moved note (tabs are keyed by path for this purpose).
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct RenamePathResult {
    /// Vault-relative path of the renamed file/folder.
    pub path: String,
    /// New file/folder name (extension preserved for files).
    pub name: String,
    /// Vault-relative path pairs (old → new) of every moved `.md` document.
    pub moved: Vec<(String, String)>,
    /// Vault-relative paths of notes whose wikilinks were rewritten.
    pub updated_files: Vec<String>,
}

pub fn create_folder(
    name: String,
    parent: Option<String>, // relative folder path inside vault
    state: &AppState,
) -> AppResult<String> {
    let vault_root = canonical_vault_path(&state)?;
    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;
    let (_, folder_path, _) = resolve_creation_path(&parent_dir, None, &name, true)?;

    ensure_inside_vault(&folder_path, &vault_root)?;

    if folder_path.exists() {
        let clean_name = name.trim();
        let components: Vec<&str> = clean_name
            .split(['/', '\\'])
            .filter(|s| !s.is_empty())
            .collect();
        let last = components.last().unwrap_or(&clean_name);
        return Err(AppError::Validation(format!("'{last}' already exists")));
    }

    // Choke point: without a self-write marker the inotify watcher would emit
    // a mkdir event the frontend would have to reconcile on its next tree
    // refresh, duplicating the refresh the getter already performs. The marker
    // keeps the watcher silent, and the frontend re-derives the tree from the
    // generation-keyed redb bytes (ADR-038), so this call emits nothing and
    // the tree update is one cache-consistent read.
    register_self_writes(&state, std::slice::from_ref(&folder_path));
    std::fs::create_dir_all(&folder_path)
        .map_err(|e| AppError::Io(format!("failed to create folder: {e}")))?;

    relative_vault_path(&folder_path, &vault_root)
}
fn is_target_dir(abs: &std::path::Path, rel: &str, vault: &basalt_vault::Vault) -> bool {
    if abs.is_dir() {
        return true;
    }
    let prefix = format!("{rel}/");
    vault.note_paths().iter().any(|p| p.starts_with(&prefix))
        || vault
            .asset_index
            .all()
            .iter()
            .any(|a| a.path.starts_with(&prefix))
}

pub fn delete_file(path: String, state: &AppState) -> AppResult<()> {
    apply_delete_paths(vec![path], &state)
}

fn apply_delete_paths(raw_paths: Vec<String>, state: &AppState) -> AppResult<()> {
    if raw_paths.is_empty() {
        return Err(AppError::Validation("no paths provided".to_string()));
    }

    let vault_root = canonical_vault_path(state)?;

    let mut canonical: Vec<PathBuf> = Vec::new();
    for raw in raw_paths {
        let abs = resolve_vault_path(&raw, state)
            .map_err(|e| AppError::Io(format!("invalid path '{raw}': {e}")))?;
        canonical.push(abs);
    }

    let targets = prune_nested_paths(canonical);

    // Choke point: without markers the watcher would emit one delete event per
    // path, and the frontend would reconcile each against its generation-keyed
    // tree cache — N reconciliations for an N-item delete. Markers keep the
    // watcher silent and the tree is re-derived once via get_vault_tree
    // (ADR-038), so this call emits nothing.
    let mut self_write_paths: Vec<PathBuf> = Vec::new();
    let mut deleted_md_paths: Vec<String> = Vec::new();
    let mut deleted_notes: Vec<(String, String)> = Vec::new();
    let mut deleted_entries: Vec<(String, bool)> = Vec::new();
    {
        let session = state.session()?;
        let vault = session.vault.read();
        for abs in &targets {
            let rel = relative_vault_path(abs, &vault_root)?;
            let is_dir = is_target_dir(abs, &rel, &vault);
            deleted_entries.push((rel.clone(), is_dir));
            let mut note_paths = if is_dir {
                vault.paths_under(&rel)
            } else if abs.extension().and_then(|ext| ext.to_str()) == Some("md") {
                vec![rel.clone()]
            } else {
                Vec::new()
            };
            if is_dir {
                let prefix = format!("{rel}/");
                for asset in vault.asset_index.all() {
                    if asset.path == rel || asset.path.starts_with(&prefix) {
                        let asset_abs = vault_root.join(&asset.path);
                        if asset_abs.symlink_metadata().is_ok() {
                            self_write_paths.push(asset_abs);
                        }
                    }
                }
            }
            if abs.symlink_metadata().is_ok() {
                self_write_paths.push(abs.clone());
            }
            for path in &note_paths {
                let note_abs = vault_root.join(path);
                if note_abs.symlink_metadata().is_ok() {
                    self_write_paths.push(note_abs);
                }
            }
            note_paths.retain(|path| path.ends_with(".md"));
            for path in note_paths {
                deleted_md_paths.push(path.clone());
                if let Ok(content) = std::fs::read_to_string(vault_root.join(&path)) {
                    deleted_notes.push((path, content));
                }
            }
        }
    }
    if !self_write_paths.is_empty() {
        register_self_writes(state, &self_write_paths);
    }

    let mut delete_order = targets.clone();
    delete_order.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for abs in &delete_order {
        if abs.symlink_metadata().is_ok() {
            let res = if abs.is_dir() {
                std::fs::remove_dir_all(abs)
            } else {
                std::fs::remove_file(abs)
            };
            if let Err(e) = res {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err(AppError::Io(format!(
                        "failed to delete '{}': {e}",
                        abs.display()
                    )));
                }
            }
        }
    }

    // Record only after the files are actually gone: a recovery-store failure
    // costs history, but a failed delete with a recorded "deleted" row would
    // lie about what happened. The contents were read before the removals.
    if !deleted_notes.is_empty() {
        if let Some(db) = state.current_workspace_db() {
            if let Err(error) = db.record_deleted_files(&deleted_notes) {
                eprintln!("[recovery] failed to record deletions: {error}");
            }
        }
    }
    if let Some(db) = state.current_workspace_db() {
        for (rel, is_dir) in &deleted_entries {
            if let Err(error) = db.prune_deleted_folder_base_entry(rel, *is_dir) {
                eprintln!("[folder_base] failed to prune deleted {rel}: {error}");
            }
        }
    }

    {
        let session = state.session()?;
        let mut vault = session.vault.write();

        for abs in &targets {
            let rel = relative_vault_path(abs, &vault_root)?;
            if is_target_dir(abs, &rel, &vault) {
                for path in vault.paths_under(&rel) {
                    vault.remove_note(&path);
                }
                let prefix = format!("{rel}/");
                let assets: Vec<String> = vault
                    .asset_index
                    .all()
                    .into_iter()
                    .filter(|asset| asset.path == rel || asset.path.starts_with(&prefix))
                    .map(|asset| asset.path)
                    .collect();
                for path in assets {
                    vault.remove_asset(&path);
                }
            } else {
                vault.remove_note(&rel);
                vault.remove_asset(&rel);
            }
        }
    }

    // The watcher is suppressed for self-deletes — take over its index duty.
    for path in &deleted_md_paths {
        index_remove(state, path);
        state.remove_note_from_db(path);
    }

    Ok(())
}

pub fn delete_paths(paths: Vec<String>, state: &AppState) -> AppResult<()> {
    apply_delete_paths(paths, &state)
}

#[cfg(test)]
mod tests {
    use basalt_types::path_utils::resolve_creation_path;
    #[test]
    fn test_valid_folder_creation() {
        let vault = std::path::PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "my_folder", true).unwrap();
        assert_eq!(dir, std::path::PathBuf::from("/vault"));
        assert_eq!(file, std::path::PathBuf::from("/vault/my_folder"));
        assert_eq!(name, "my_folder");
    }

    #[test]
    fn test_valid_nested_folder() {
        let vault = std::path::PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "a/b/c", true).unwrap();
        assert_eq!(dir, std::path::PathBuf::from("/vault/a/b"));
        assert_eq!(file, std::path::PathBuf::from("/vault/a/b/c"));
        assert_eq!(name, "c");
    }

    #[test]
    fn test_respects_parent_dir() {
        let vault = std::path::PathBuf::from("/vault");
        let (dir, file, name) =
            resolve_creation_path(&vault, Some("parent"), "child", false).unwrap();
        assert_eq!(dir, std::path::PathBuf::from("/vault/parent"));
        assert_eq!(file, std::path::PathBuf::from("/vault/parent/child.md"));
        assert_eq!(name, "child.md");
    }
    #[test]
    fn test_rejects_empty_name() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "   ", false).is_err());
        assert!(resolve_creation_path(&vault, None, "///", false).is_err());
    }

    #[test]
    fn test_rejects_invalid_chars() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "foo*bar", false).is_err());
        assert!(resolve_creation_path(&vault, None, "foo/bar?baz", false).is_err());
    }

    #[test]
    fn test_rejects_too_deep() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10/11", false).is_err());
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10", false).is_ok());
    }

    #[test]
    fn test_rejects_long_components() {
        let vault = std::path::PathBuf::from("/vault");
        let long_name = "a".repeat(256);
        assert!(resolve_creation_path(&vault, None, &long_name, false).is_err());

        let valid_deep = "a".repeat(255);
        assert!(resolve_creation_path(&vault, None, &valid_deep, false).is_ok());
    }

    #[test]
    fn test_delete_nonexistent_files_succeeds_and_purges_in_memory_vault() {
        use std::sync::Arc;
        let dir = tempfile::tempdir().unwrap();
        let vault_root = dir.path().to_path_buf();
        let state = Arc::new(crate::app_state::AppState::default());
        let session = Arc::new(crate::core::session::VaultSession::new(
            vault_root.clone(),
            state.generation_token(),
        ));
        session.vault.write().add_note("bench-000.md", "content");
        assert!(session.vault.read().metadata("bench-000.md").is_some());

        *state.session.write() = Some(session.clone());

        // The file does not exist on disk in vault_root.
        assert!(!vault_root.join("bench-000.md").exists());

        let result = super::apply_delete_paths(vec!["bench-000.md".to_string()], &state);
        assert!(
            result.is_ok(),
            "delete of ghost file must succeed idempotently"
        );
        assert!(
            session.vault.read().metadata("bench-000.md").is_none(),
            "in-memory vault must purge the ghost note"
        );
    }
}
