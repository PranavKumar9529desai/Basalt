//! Folder lifecycle commands: create, delete, move, and rename (with wikilink
//! path rewriting).

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::app_state::AppState;
use crate::core::session::PendingDeleteTarget;
use crate::core::workspace::is_recovery_text_leaf;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{PreparedDeleteRequest, PreparedDeleteTarget};
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, prune_nested_paths, relative_vault_path,
    resolve_parent_dir,
};
use basalt_types::path_utils::resolve_creation_path;

#[allow(unused_imports)]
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
    let session = state.session()?;
    let _structural = session.structural_lock.read();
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
    session.register_self_write_path(&folder_path);
    std::fs::create_dir_all(&folder_path)
        .map_err(|e| AppError::Io(format!("failed to create folder: {e}")))?;

    let rel = relative_vault_path(&folder_path, &vault_root)?;
    session.vault.write().add_empty_dir(&rel);
    state.invalidate_tree_cache();
    Ok(rel)
}
fn is_target_dir(abs: &std::path::Path, rel: &str, vault: &basalt_vault::Vault) -> bool {
    if std::fs::symlink_metadata(abs).is_ok_and(|m| m.file_type().is_dir()) {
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

#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PrepareDeleteResult {
    pub plan_id: String,
    pub targets: Vec<String>,
}

fn resolve_canonical_delete_target(raw: &str, vault_root: &Path) -> AppResult<PathBuf> {
    let relative = match basalt_types::VaultPath::new(raw) {
        Ok(v) => v,
        Err(_) => basalt_types::VaultPath::from_fs_path(vault_root, Path::new(raw))
            .map_err(|e| AppError::Validation(format!("invalid path '{raw}': {e}")))?,
    };
    let candidate = relative.to_fs_path(vault_root);
    let abs = if std::fs::symlink_metadata(&candidate).is_ok() {
        candidate
    } else if candidate.extension().is_none()
        && std::fs::symlink_metadata(candidate.with_extension("md")).is_ok()
    {
        candidate.with_extension("md")
    } else {
        candidate
    };
    match std::fs::symlink_metadata(&abs) {
        Ok(meta) if meta.file_type().is_symlink() => {
            let parent = abs
                .parent()
                .ok_or_else(|| AppError::Io(format!("invalid symlink path '{raw}': no parent")))?;
            let file_name = abs.file_name().ok_or_else(|| {
                AppError::Io(format!("invalid symlink path '{raw}': no file name"))
            })?;
            let canonical_parent = basalt_types::path_utils::canonicalize(parent).map_err(|e| {
                AppError::Io(format!("failed to canonicalize parent of '{raw}': {e}"))
            })?;
            let target = canonical_parent.join(file_name);
            // The link itself is what gets trashed; its target is never touched,
            // so only the directory that holds the link must be inside the vault.
            ensure_inside_vault(&canonical_parent, vault_root)?;
            Ok(target)
        }
        Ok(_) => {
            let canonical = basalt_types::path_utils::canonicalize(&abs)
                .map_err(|e| AppError::Io(format!("failed to canonicalize path '{raw}': {e}")))?;
            ensure_inside_vault(&canonical, vault_root)?;
            Ok(canonical)
        }
        Err(_) => {
            ensure_inside_vault(&abs, vault_root)?;
            Ok(abs)
        }
    }
}

fn collect_dir_entries_for_delete(
    dir: &Path,
    vault_root: &Path,
    self_write_paths: &mut Vec<PathBuf>,
    text_leaves: &mut Vec<(String, String)>,
    seen_leaves: &mut HashSet<String>,
) -> AppResult<()> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => {
            return Err(AppError::Io(format!(
                "failed to read directory '{}': {e}",
                dir.display()
            )));
        }
    };
    for entry in entries {
        let entry = entry.map_err(|e| {
            AppError::Io(format!(
                "failed to read entry in '{}': {e}",
                dir.display()
            ))
        })?;
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        self_write_paths.push(path.clone());
        if meta.file_type().is_dir() {
            collect_dir_entries_for_delete(
                &path,
                vault_root,
                self_write_paths,
                text_leaves,
                seen_leaves,
            )?;
        } else if let Ok(rel) = relative_vault_path(&path, vault_root) {
            if is_recovery_text_leaf(&rel) && seen_leaves.insert(rel.clone()) {
                if let Ok(content) = std::fs::read_to_string(&path) {
                    text_leaves.push((rel, content));
                }
            }
        }
    }
    Ok(())
}

pub fn prepare_delete_paths(
    raw_paths: Vec<String>,
    state: &AppState,
) -> AppResult<PrepareDeleteResult> {
    if raw_paths.is_empty() {
        return Err(AppError::Validation("no paths provided".to_string()));
    }

    let session = state.session()?;
    let vault_root = session.path.clone();
    let mut canonical: Vec<PathBuf> = Vec::with_capacity(raw_paths.len());
    for raw in &raw_paths {
        canonical.push(resolve_canonical_delete_target(raw, &vault_root)?);
    }

    let mut targets = prune_nested_paths(canonical);
    targets.sort_by_key(|p| std::cmp::Reverse(p.components().count()));

    let mut pending_targets: Vec<PendingDeleteTarget> = Vec::with_capacity(targets.len());
    let mut all_self_writes: Vec<PathBuf> = Vec::new();
    {
        let vault = session.vault.read();
        for abs in &targets {
            let rel = relative_vault_path(abs, &vault_root)?;
            let is_dir = is_target_dir(abs, &rel, &vault);
            let mut self_write_paths = Vec::new();
            let mut seen_self_writes = HashSet::new();
            let mut text_leaves = Vec::new();
            let mut seen_leaves = HashSet::new();

            if abs.symlink_metadata().is_ok() && seen_self_writes.insert(abs.clone()) {
                self_write_paths.push(abs.clone());
            }
            if is_dir {
                collect_dir_entries_for_delete(
                    abs,
                    &vault_root,
                    &mut self_write_paths,
                    &mut text_leaves,
                    &mut seen_leaves,
                )?;
                self_write_paths.retain(|p| seen_self_writes.insert(p.clone()));
                let prefix = format!("{rel}/");
                for path in vault.paths_under(&rel) {
                    let note_abs = vault_root.join(&path);
                    if note_abs.symlink_metadata().is_ok() && seen_self_writes.insert(note_abs.clone())
                    {
                        self_write_paths.push(note_abs.clone());
                    }
                    if is_recovery_text_leaf(&path) && seen_leaves.insert(path.clone()) {
                        if let Ok(content) = std::fs::read_to_string(&note_abs) {
                            text_leaves.push((path, content));
                        }
                    }
                }
                for asset in vault.asset_index.all() {
                    if asset.path == rel || asset.path.starts_with(&prefix) {
                        let asset_abs = vault_root.join(&asset.path);
                        if asset_abs.symlink_metadata().is_ok()
                            && seen_self_writes.insert(asset_abs.clone())
                        {
                            self_write_paths.push(asset_abs);
                        }
                    }
                }
            } else if is_recovery_text_leaf(&rel) && seen_leaves.insert(rel.clone()) {
                if let Ok(content) = std::fs::read_to_string(abs) {
                    text_leaves.push((rel.clone(), content));
                }
            }

            all_self_writes.extend(self_write_paths.iter().cloned());
            pending_targets.push(PendingDeleteTarget {
                target_key: abs.to_string_lossy().into_owned(),
                rel_path: rel,
                is_dir,
                self_write_paths,
                text_leaves,
            });
        }
    }

    if !all_self_writes.is_empty() {
        session.register_self_write_paths(&all_self_writes);
    }

    let target_strings: Vec<String> = pending_targets
        .iter()
        .map(|t| t.target_key.clone())
        .collect();
    let plan_id = session.store_delete_plan(pending_targets, std::time::Instant::now());

    Ok(PrepareDeleteResult {
        plan_id,
        targets: target_strings,
    })
}

pub fn finalize_delete_paths(
    plan_id: String,
    trashed_paths: Vec<String>,
    state: &AppState,
) -> AppResult<()> {
    let unknown_plan = || AppError::Validation(format!("unknown delete plan '{plan_id}'"));
    let (session, plan) = match state.session() {
        Ok(session) => {
            let plan = session.take_delete_plan(&plan_id).ok_or_else(unknown_plan)?;
            (session, plan)
        }
        Err(_) => return Err(unknown_plan()),
    };

    let trashed_set: HashSet<&str> = trashed_paths.iter().map(String::as_str).collect();
    let mut trashed_targets: Vec<&PendingDeleteTarget> = Vec::new();
    for target in &plan.targets {
        if trashed_set.contains(target.target_key.as_str()) {
            trashed_targets.push(target);
        } else {
            for path in &target.self_write_paths {
                session.rollback_self_write_path(path);
            }
        }
    }

    if trashed_targets.is_empty() {
        return Ok(());
    }

    let targets: Vec<PreparedDeleteTarget> = trashed_targets
        .iter()
        .map(|target| PreparedDeleteTarget {
            rel_path: target.rel_path.clone(),
            is_dir: target.is_dir,
        })
        .collect();
    let text_leaves: Vec<(String, String)> = trashed_targets
        .iter()
        .flat_map(|target| target.text_leaves.iter().cloned())
        .collect();
    let st = WriteState::from_session(&session);
    st.finalize_prepared_deletes(PreparedDeleteRequest {
        targets,
        text_leaves,
    })?;
    state.invalidate_tree_cache();

    Ok(())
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
        let vault_root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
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

        let prepared =
            super::prepare_delete_paths(vec!["bench-000.md".to_string()], &state).unwrap();
        assert_eq!(prepared.targets.len(), 1);
        let result = super::finalize_delete_paths(prepared.plan_id, prepared.targets, &state);
        assert!(
            result.is_ok(),
            "delete of ghost file must succeed idempotently"
        );
        assert!(
            session.vault.read().metadata("bench-000.md").is_none(),
            "in-memory vault must purge the ghost note"
        );
    }

    #[test]
    fn test_prepare_and_finalize_captures_text_leaves_skips_binaries_and_rolls_back_failures() {
        use std::sync::Arc;
        let dir = tempfile::tempdir().unwrap();
        let vault_root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
        std::fs::create_dir_all(vault_root.join("folder/sub")).unwrap();
        std::fs::write(vault_root.join("folder/note.md"), "# Note").unwrap();
        std::fs::write(vault_root.join("folder/board.canvas"), "{\"nodes\":[]}").unwrap();
        std::fs::write(vault_root.join("folder/sub/sketch.excalidraw"), "{}").unwrap();
        std::fs::write(vault_root.join("folder/view.base"), "views: []").unwrap();
        std::fs::write(vault_root.join("folder/pic.png"), [0x89u8, 0x50, 0x4e, 0x47]).unwrap();
        std::fs::write(vault_root.join("keep.md"), "# Keep").unwrap();

        let state = Arc::new(crate::app_state::AppState::default());
        let session = Arc::new(crate::core::session::VaultSession::new(
            vault_root.clone(),
            state.generation_token(),
        ));
        session.vault.write().add_note("folder/note.md", "# Note");
        session.vault.write().add_note("keep.md", "# Keep");
        session
            .vault
            .write()
            .asset_index
            .upsert(basalt_types::AssetInfo {
                path: "folder/pic.png".into(),
                file_type: basalt_types::FileType::Image,
                mime_type: "image/png".into(),
                size_bytes: 4,
                content_hash: None,
                width: None,
                height: None,
                embeds_by: Vec::new().into(),
                linked_by: Vec::new().into(),
            });
        let db = crate::core::workspace::WorkspaceDb::open_or_create(
            &vault_root.join(".basalt/workspace.redb"),
        )
        .unwrap();
        *session.workspace_db.write() = Some(db);
        *state.session.write() = Some(session.clone());

        let prepared = super::prepare_delete_paths(
            vec![
                "folder".to_string(),
                "folder/note.md".to_string(),
                "keep.md".to_string(),
            ],
            &state,
        )
        .unwrap();
        // Nested folder/note.md was pruned under folder; keep.md + folder remain.
        assert_eq!(prepared.targets.len(), 2);
        {
            let sw = session.self_writes.lock();
            assert!(sw.contains(&vault_root.join("folder/note.md")));
            assert!(sw.contains(&vault_root.join("folder/pic.png")));
            assert!(sw.contains(&vault_root.join("keep.md")));
        }

        // Simulate partial trash: folder succeeded, keep.md failed.
        let folder_abs = vault_root.join("folder").to_string_lossy().into_owned();
        super::finalize_delete_paths(prepared.plan_id, vec![folder_abs], &state).unwrap();

        // Failed target's self-write marker was rolled back and note kept in vault.
        let db = state.current_workspace_db().unwrap();
        assert!(!session.self_writes.lock().contains(&vault_root.join("keep.md")));
        assert!(session.vault.read().metadata("keep.md").is_some());
        assert!(db.list_recovery_versions("keep.md").unwrap().is_empty());

        // Trashed folder's text leaves were recorded; binary pic.png was NOT stored.
        assert_eq!(db.list_recovery_versions("folder/note.md").unwrap().len(), 1);
        assert_eq!(db.list_recovery_versions("folder/board.canvas").unwrap().len(), 1);
        assert_eq!(db.list_recovery_versions("folder/sub/sketch.excalidraw").unwrap().len(), 1);
        assert_eq!(db.list_recovery_versions("folder/view.base").unwrap().len(), 1);
        assert!(db.list_recovery_versions("folder/pic.png").unwrap().is_empty());
        assert!(session.vault.read().metadata("folder/note.md").is_none());
        assert!(session.vault.read().asset_index.all().is_empty());
    }

    #[test]
    fn test_finalize_unknown_plan_id_returns_validation_error() {
        use std::sync::Arc;
        let state = Arc::new(crate::app_state::AppState::default());
        let err = super::finalize_delete_paths("missing-plan".to_string(), vec![], &state)
            .unwrap_err();
        assert!(matches!(err, crate::error::AppError::Validation(_)));
    }

    #[cfg(unix)]
    #[test]
    fn test_prepare_delete_symlink_does_not_follow_target_or_directory() {
        use std::os::unix::fs::symlink;
        use std::sync::Arc;

        let dir = tempfile::tempdir().unwrap();
        let vault_root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
        std::fs::write(vault_root.join("real.md"), "# Real").unwrap();
        std::fs::create_dir_all(vault_root.join("real_dir")).unwrap();
        std::fs::write(vault_root.join("real_dir/child.md"), "# Child").unwrap();
        symlink(vault_root.join("real.md"), vault_root.join("link.md")).unwrap();
        symlink(vault_root.join("real_dir"), vault_root.join("link_dir")).unwrap();

        let state = Arc::new(crate::app_state::AppState::default());
        let session = Arc::new(crate::core::session::VaultSession::new(
            vault_root.clone(),
            state.generation_token(),
        ));
        session.vault.write().add_note("real.md", "# Real");
        session
            .vault
            .write()
            .add_note("real_dir/child.md", "# Child");
        *state.session.write() = Some(session.clone());

        let prepared = super::prepare_delete_paths(
            vec!["link.md".to_string(), "link_dir".to_string()],
            &state,
        )
        .unwrap();

        let expected_link_note = vault_root.join("link.md").to_string_lossy().into_owned();
        let expected_link_dir = vault_root.join("link_dir").to_string_lossy().into_owned();
        assert_eq!(prepared.targets.len(), 2);
        assert!(prepared.targets.contains(&expected_link_note));
        assert!(prepared.targets.contains(&expected_link_dir));
        assert!(!prepared
            .targets
            .contains(&vault_root.join("real.md").to_string_lossy().into_owned()));
        assert!(!prepared
            .targets
            .contains(&vault_root.join("real_dir").to_string_lossy().into_owned()));

        let sw = session.self_writes.lock();
        assert!(sw.contains(&vault_root.join("link.md")));
        assert!(sw.contains(&vault_root.join("link_dir")));
        assert!(!sw.contains(&vault_root.join("real_dir/child.md")));
        drop(sw);

        super::finalize_delete_paths(prepared.plan_id, prepared.targets, &state).unwrap();
        assert!(session.vault.read().metadata("real.md").is_some());
        assert!(session.vault.read().metadata("real_dir/child.md").is_some());
    }

    #[cfg(unix)]
    #[test]
    fn test_prepare_delete_allows_symlink_pointing_outside_vault() {
        use std::os::unix::fs::symlink;
        use std::sync::Arc;

        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let vault_root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
        let outside_file = outside.path().join("external.md");
        std::fs::write(&outside_file, "# External").unwrap();
        symlink(&outside_file, vault_root.join("escape.md")).unwrap();

        let state = Arc::new(crate::app_state::AppState::default());
        let session = Arc::new(crate::core::session::VaultSession::new(
            vault_root.clone(),
            state.generation_token(),
        ));
        *state.session.write() = Some(session);

        let prepared =
            super::prepare_delete_paths(vec!["escape.md".to_string()], &state).unwrap();
        assert_eq!(
            prepared.targets,
            vec![vault_root.join("escape.md").to_string_lossy().into_owned()]
        );
        assert!(outside_file.exists(), "link target must never be touched");
    }

    #[test]
    fn test_finalize_delete_invalidates_cached_note() {
        use std::sync::Arc;

        let dir = tempfile::tempdir().unwrap();
        let vault_root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
        std::fs::write(vault_root.join("cached.md"), "# Cached").unwrap();

        let state = Arc::new(crate::app_state::AppState::default());
        let session = Arc::new(crate::core::session::VaultSession::new(
            vault_root,
            state.generation_token(),
        ));
        session.vault.write().add_note("cached.md", "# Cached");
        session.cache_note("cached.md".to_string(), "# Cached");
        assert!(session.get_cached_note("cached.md").is_some());
        let body_revision_before = session.body_revision();
        *state.session.write() = Some(session.clone());

        let prepared =
            super::prepare_delete_paths(vec!["cached.md".to_string()], &state).unwrap();
        super::finalize_delete_paths(prepared.plan_id, prepared.targets, &state).unwrap();

        assert!(
            session.get_cached_note("cached.md").is_none(),
            "deleted note must be evicted from the Moka note cache"
        );
        assert!(session.body_revision() > body_revision_before);
        assert!(session.note_revision("cached.md") > 0);
    }

    #[test]
    fn test_prune_expired_plans_evicts_at_or_beyond_ttl() {
        use std::collections::HashMap;
        use std::time::{Duration, Instant};

        let now = Instant::now();
        let ttl = Duration::from_secs(300);
        let mut plans = HashMap::new();
        let make_plan = |created_at| crate::core::session::PendingDeletePlan {
            targets: Vec::new(),
            created_at,
        };
        plans.insert(
            "expired-beyond".to_string(),
            make_plan(now - Duration::from_secs(301)),
        );
        plans.insert(
            "expired-exact".to_string(),
            make_plan(now - ttl),
        );
        plans.insert(
            "fresh".to_string(),
            make_plan(now - Duration::from_secs(299)),
        );

        crate::core::session::prune_expired_delete_plans(&mut plans, now, ttl);

        assert!(!plans.contains_key("expired-beyond"));
        assert!(!plans.contains_key("expired-exact"));
        assert!(plans.contains_key("fresh"));
    }

    #[test]
    fn delete_plan_prepared_before_vault_switch_cannot_finalize_against_new_vault() {
        use std::sync::Arc;

        let dir_a = tempfile::tempdir().unwrap();
        let root_a = basalt_types::path_utils::canonicalize(dir_a.path()).unwrap();
        std::fs::write(root_a.join("a.md"), "# A").unwrap();
        let dir_b = tempfile::tempdir().unwrap();
        let root_b = basalt_types::path_utils::canonicalize(dir_b.path()).unwrap();
        std::fs::write(root_b.join("a.md"), "# B").unwrap();

        let state = Arc::new(crate::app_state::AppState::default());
        let session_a = Arc::new(crate::core::session::VaultSession::new(
            root_a.clone(),
            state.generation_token(),
        ));
        session_a.vault.write().add_note("a.md", "# A");
        *state.session.write() = Some(session_a);
        let prepared =
            super::prepare_delete_paths(vec!["a.md".to_string()], &state).unwrap();

        let token_b = state.generation_source.bump();
        let session_b = Arc::new(crate::core::session::VaultSession::new(
            root_b.clone(),
            token_b,
        ));
        session_b.vault.write().add_note("a.md", "# B");
        *state.session.write() = Some(Arc::clone(&session_b));

        let err = super::finalize_delete_paths(prepared.plan_id, prepared.targets, &state)
            .unwrap_err();
        assert!(matches!(err, crate::error::AppError::Validation(_)));
        assert_eq!(std::fs::read_to_string(root_b.join("a.md")).unwrap(), "# B");
        assert!(
            session_b.vault.read().metadata("a.md").is_some(),
            "the new vault's note must survive a stale delete plan"
        );
    }
}
