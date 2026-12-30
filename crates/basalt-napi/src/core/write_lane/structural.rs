//! Structural write-lane operations: delete and rename.
//!
//! Both validate canonical vault containment under the sorted per-path lock(s),
//! run CAS against the bytes they read, register self-write markers before
//! touching disk (rolling them back on I/O failure), and then commit the same
//! derived tail as content saves: vault index + `VaultDb`, search, recovery
//! capture/migration, body-cache invalidation, body-revision bump, Base-session
//! notification. Delete captures the removed text leaf before unlinking;
//! rename migrates recovery/view state and leaves the moved bytes untouched.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_search::SearchUpdate;
use basalt_vault::asset_index::compute_md5;
use parking_lot::{Mutex, RwLock};

use crate::core::session::BODY_CACHE_MAX_NOTE_BYTES;
use crate::core::write_choke::{
    index_remove_on, resolve_or_open_vault_db, ExpectedRev, WriteState,
};
use crate::error::{AppError, AppResult};

use super::tail::notify_changed_paths;
use super::{
    canonical_write_path, capture_recovery_versions_on, cas_check, missing_parent_dirs,
    read_existing, register_self_writes, relative_from_canonical, rollback_self_write,
};

mod tree;

/// Create each missing ancestor directory, recording only the directories
/// this call actually created so a failed rename can remove them without
/// touching pre-existing parents.
pub(super) fn create_missing_dirs(dirs: &[PathBuf]) -> std::io::Result<Vec<PathBuf>> {
    let mut created = Vec::with_capacity(dirs.len());
    for dir in dirs {
        match std::fs::create_dir(dir) {
            Ok(()) => created.push(dir.clone()),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => {
                remove_created_dirs(&created);
                return Err(error);
            }
        }
    }
    Ok(created)
}

/// Remove directories created for a rename that failed, deepest first.
pub(super) fn remove_created_dirs(dirs: &[PathBuf]) {
    for dir in dirs.iter().rev() {
        let _ = std::fs::remove_dir(dir);
    }
}

/// One lane delete request. Defaults mirror a plugin/app note deletion: blind
/// revision, no recovery capture, noun `note`.
pub(crate) struct DeleteRequest {
    pub abs: std::path::PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    /// When set, capture the removed text leaf as a deleted recovery version
    /// before unlinking it.
    pub recovery_reason: Option<&'static str>,
    pub error_noun: &'static str,
}

impl DeleteRequest {
    pub(crate) fn new(abs: std::path::PathBuf) -> Self {
        Self {
            abs,
            expected: ExpectedRev::Blind,
            force: false,
            recovery_reason: None,
            error_noun: "note",
        }
    }

    pub(crate) fn recovery(mut self, reason: &'static str) -> Self {
        self.recovery_reason = Some(reason);
        self
    }

    #[cfg(test)]
    pub(crate) fn expected(mut self, expected: ExpectedRev) -> Self {
        self.expected = expected;
        self
    }
}

/// One committed delete outcome: the vault-relative path and the MD5 of the
/// bytes that were removed.
#[derive(Debug)]
#[allow(dead_code)]
pub(crate) struct DeleteOutcome {
    pub relative_path: String,
    pub rev: String,
}

/// One lane rename request (file move within the vault).
pub(crate) struct RenameRequest {
    pub from: std::path::PathBuf,
    pub to: std::path::PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    /// When set, capture the moved text leaf at its new path after migrating
    /// any existing recovery history.
    pub recovery_reason: Option<&'static str>,
    pub error_noun: &'static str,
}

impl RenameRequest {
    pub(crate) fn new(from: std::path::PathBuf, to: std::path::PathBuf) -> Self {
        Self {
            from,
            to,
            expected: ExpectedRev::Blind,
            force: false,
            recovery_reason: None,
            error_noun: "note",
        }
    }

    pub(crate) fn recovery(mut self, reason: &'static str) -> Self {
        self.recovery_reason = Some(reason);
        self
    }

    pub(crate) fn noun(mut self, noun: &'static str) -> Self {
        self.error_noun = noun;
        self
    }

    #[cfg(test)]
    pub(crate) fn expected(mut self, expected: ExpectedRev) -> Self {
        self.expected = expected;
        self
    }
}

/// One committed rename outcome.
#[derive(Debug)]
#[allow(dead_code)]
pub(crate) struct RenameOutcome {
    pub from_relative_path: String,
    pub to_relative_path: String,
    pub rev: String,
}

fn capture_deleted_on(
    workspace_db: &RwLock<Option<crate::core::workspace::WorkspaceDb>>,
    relative_path: &str,
    content: &str,
) {
    if !crate::core::workspace::is_recovery_text_leaf(relative_path) {
        return;
    }
    let Some(db) = workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.record_deleted_files(&[(relative_path.to_string(), content.to_string())])
    {
        eprintln!("[recovery] failed to record delete of {relative_path}: {error}");
    }
}

fn migrate_workspace_rename(st: &WriteState, from_rel: &str, to_rel: &str, is_folder: bool) {
    let Some(db) = st.workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.migrate_folder_view_move(from_rel, to_rel, is_folder) {
        eprintln!("[folder_view] failed to migrate rename {from_rel} -> {to_rel}: {error}");
    }
    if let Err(error) = db.migrate_recovery_paths(&[(from_rel.to_string(), to_rel.to_string())]) {
        eprintln!("[recovery] failed to migrate rename {from_rel} -> {to_rel}: {error}");
    }
    let rekey = if is_folder {
        db.rekey_file_view_state_prefix(from_rel, to_rel)
    } else {
        db.rekey_file_view_state(from_rel, to_rel)
    };
    if let Err(error) = rekey {
        eprintln!("[view_state] failed to rekey rename {from_rel} -> {to_rel}: {error}");
    }
}

/// Check whether `parent_rel` still exists and is empty on disk (performed
/// before taking `vault.write()` so directory I/O stays lock-free).
pub(super) fn is_dir_empty(vault_root: &Path, parent_rel: &str) -> bool {
    let trimmed = parent_rel.trim_matches('/');
    if trimmed.is_empty() {
        return false;
    }
    let Ok(mut entries) = std::fs::read_dir(vault_root.join(trimmed)) else {
        return false;
    };
    entries.next().is_none()
}

fn prune_workspace_delete(st: &WriteState, relative_path: &str) {
    let Some(db) = st.workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.prune_deleted_folder_view_entry(relative_path, false) {
        eprintln!("[folder_view] failed to prune deleted {relative_path}: {error}");
    }
    if let Err(error) = db.delete_file_view_states(&[relative_path.to_string()]) {
        eprintln!("[view_state] failed to prune deleted {relative_path}: {error}");
    }
}

fn apply_delete_vault_and_db(
    st: &WriteState,
    relative_path: &str,
) -> (
    basalt_vault::VaultGraphRevision,
    basalt_vault::VaultGraphRevision,
) {
    let existing_parent = Path::new(relative_path)
        .parent()
        .and_then(|p| p.to_str())
        .filter(|p| !p.is_empty() && st.vault_path.join(p).is_dir());
    let (revision_from, revision_through, had_asset) = {
        let mut vault = st.vault.write();
        let revision_from = vault.graph_revision();
        let had_asset = vault.asset_index.get(relative_path).is_some();
        vault.remove_note(relative_path);
        vault.remove_asset(relative_path);
        if let Some(parent) = existing_parent {
            vault.add_empty_dir(parent);
        }
        (revision_from, vault.graph_revision(), had_asset)
    };
    if let Some(db) = resolve_or_open_vault_db(&st.vault_db, &st.vault_path) {
        let deletions = [relative_path];
        let vault = st.vault.read();
        if let Err(error) = db.apply_batch(
            &vault,
            basalt_vault::db::DbBatch {
                deletions: &deletions,
                ..Default::default()
            },
        ) {
            eprintln!("[vault-db] note delete failed for {relative_path}: {error}");
        }
    }
    if had_asset || existing_parent.is_some() {
        let removals: &[&str] = if had_asset { &[relative_path] } else { &[] };
        crate::core::write_choke::sync_assets_and_empty_dirs_to_vault_db(
            &st.vault_db,
            &st.vault_path,
            &st.vault,
            &[],
            removals,
        );
    }
    (revision_from, revision_through)
}

fn update_search_rename(st: &WriteState, from_rel: &str, to_rel: &str, note: Option<(&str, &str)>) {
    {
        let mut guard = st.search.write();
        let Some(search) = guard.as_mut() else {
            return;
        };
        let _ = search.remove_document(from_rel);
        if let Some((content, tags)) = note {
            let _ = search.update(to_rel, SearchUpdate::Raw { content, tags });
        }
    }
    if let Some(search) = st.search.read().as_ref() {
        let _ = search.flush_if_due();
    }
}

impl WriteState {
    /// Commit one validated note/path delete through the lane.
    ///
    /// The per-path lock identity follows [`WriteState::commit`]: the caller
    /// obtains it from the session before the lane runs. A missing file or a
    /// CAS conflict mutates nothing; an unlink failure rolls the self-write
    /// marker back and leaves disk and derived state untouched.
    pub(crate) fn commit_delete(
        &self,
        lock: &Arc<Mutex<()>>,
        req: DeleteRequest,
    ) -> AppResult<DeleteOutcome> {
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        let vault_root = &self.canonical_vault_path;
        let canonical_abs = canonical_write_path(&req.abs, vault_root)?;
        let relative_path = relative_from_canonical(&canonical_abs, vault_root)?;

        let _guard = lock.lock();

        let existing = read_existing(&canonical_abs, req.error_noun)?.ok_or_else(|| {
            AppError::Io(format!(
                "failed to delete {}: {} does not exist",
                req.error_noun, relative_path
            ))
        })?;
        let metadata = std::fs::symlink_metadata(&canonical_abs).map_err(|error| {
            AppError::Io(format!("failed to delete {}: {error}", req.error_noun))
        })?;
        if !metadata.file_type().is_file() {
            return Err(AppError::Validation(format!(
                "cannot delete {} {relative_path}: not a file",
                req.error_noun
            )));
        }
        let disk_rev = compute_md5(&existing);
        cas_check(
            Some(disk_rev.clone()),
            &req.expected,
            req.force,
            &relative_path,
        )?;
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        // Recovery capture happens before the destructive unlink so the
        // removed bytes are recoverable even if the process dies right after.
        if let (Some(_reason), Ok(content)) = (req.recovery_reason, std::str::from_utf8(&existing))
        {
            capture_deleted_on(&self.workspace_db, &relative_path, content);
        }

        register_self_writes(self, std::slice::from_ref(&canonical_abs));
        if let Err(error) = std::fs::remove_file(&canonical_abs) {
            rollback_self_write(self, &canonical_abs);
            return Err(AppError::Io(format!(
                "failed to delete {}: {error}",
                req.error_noun
            )));
        }

        let (revision_from, revision_through) = apply_delete_vault_and_db(self, &relative_path);
        prune_workspace_delete(self, &relative_path);
        index_remove_on(&self.search, &relative_path);
        self.body_cache.invalidate(&relative_path);
        self.body_revision.fetch_add(1, Ordering::AcqRel);
        if let Some(session) = self.session.upgrade() {
            session.bump_note_revision(&relative_path);
        }
        notify_changed_paths(
            self,
            std::slice::from_ref(&relative_path),
            revision_from,
            revision_through,
        );

        Ok(DeleteOutcome {
            relative_path,
            rev: disk_rev,
        })
    }

    /// Commit one validated file rename/move through the lane.
    ///
    /// Acquires both per-path locks in canonical-path order (one guard when
    /// source and target share the same lock identity, e.g. a detached
    /// harness), validates source existence/type, target collision and the
    /// source CAS against the read bytes, then moves atomically. On an I/O
    /// failure every registered marker is rolled back and source/derived state
    /// are untouched. Notes are re-indexed in vault graph, `VaultDb`, search
    /// and body cache; non-note assets move their asset-index row instead.
    pub(crate) fn commit_rename(
        &self,
        from_lock: &Arc<Mutex<()>>,
        to_lock: &Arc<Mutex<()>>,
        req: RenameRequest,
    ) -> AppResult<RenameOutcome> {
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        let vault_root = &self.canonical_vault_path;
        let from_abs = canonical_write_path(&req.from, vault_root)?;
        let to_abs = canonical_write_path(&req.to, vault_root)?;
        let from_rel = relative_from_canonical(&from_abs, vault_root)?;
        let to_rel = relative_from_canonical(&to_abs, vault_root)?;
        if from_abs == to_abs || from_rel == to_rel {
            return Err(AppError::Validation(
                "source and target are the same path".to_string(),
            ));
        }

        // One global lock order: canonical path order, one guard when the
        // two handles are the same mutex.
        let mut guards = Vec::with_capacity(2);
        if Arc::ptr_eq(from_lock, to_lock) {
            guards.push(from_lock.lock());
        } else if from_abs < to_abs {
            guards.push(from_lock.lock());
            guards.push(to_lock.lock());
        } else {
            guards.push(to_lock.lock());
            guards.push(from_lock.lock());
        }
        let _guards = guards;

        let existing = read_existing(&from_abs, req.error_noun)?.ok_or_else(|| {
            AppError::Io(format!(
                "failed to rename {}: {} does not exist",
                req.error_noun, from_rel
            ))
        })?;
        let metadata = std::fs::symlink_metadata(&from_abs).map_err(|error| {
            AppError::Io(format!("failed to rename {}: {error}", req.error_noun))
        })?;
        if !metadata.file_type().is_file() {
            return Err(AppError::Validation(format!(
                "cannot rename {} {from_rel}: not a file",
                req.error_noun
            )));
        }
        if std::fs::symlink_metadata(&to_abs).is_ok() {
            return Err(AppError::Validation(format!(
                "a {} already exists at {to_rel}",
                req.error_noun
            )));
        }
        let disk_rev = compute_md5(&existing);
        cas_check(Some(disk_rev.clone()), &req.expected, req.force, &from_rel)?;
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        let is_note = basalt_types::is_note_path(&from_abs)
            || basalt_types::is_note_path(&to_abs)
            || self.vault.read().metadata(&from_rel).is_some();
        let note_content = if is_note {
            let content = std::str::from_utf8(&existing).map_err(|_| {
                AppError::Io(format!(
                    "failed to rename {}: file is not valid UTF-8",
                    req.error_noun
                ))
            })?;
            Some(content.to_string())
        } else {
            None
        };

        let missing_parents = missing_parent_dirs(&to_abs);
        if !missing_parents.is_empty() {
            register_self_writes(self, &missing_parents);
        }
        let mut markers = vec![from_abs.clone(), to_abs.clone()];
        markers.extend(missing_parents.iter().cloned());
        register_self_writes(self, &[from_abs.clone(), to_abs.clone()]);

        let rollback_markers = |markers: &[std::path::PathBuf]| {
            for path in markers {
                rollback_self_write(self, path);
            }
        };
        let created_dirs = match create_missing_dirs(&missing_parents) {
            Ok(created) => created,
            Err(error) => {
                rollback_markers(&markers);
                return Err(AppError::Io(format!(
                    "failed to rename {}: {error}",
                    req.error_noun
                )));
            }
        };
        if let Err(error) = std::fs::rename(&from_abs, &to_abs) {
            remove_created_dirs(&created_dirs);
            rollback_markers(&markers);
            return Err(AppError::Io(format!(
                "failed to rename {}: {error}",
                req.error_noun
            )));
        }

        let (mtime, ctime) = basalt_vault::tree::path_timestamps(&to_abs);
        let stamp = basalt_vault::indexer::file_stamp(&to_abs);
        let empty_source_parent = Path::new(&from_rel)
            .parent()
            .and_then(|p| p.to_str())
            .filter(|parent_rel| is_dir_empty(&vault_root, parent_rel));
        let fallback_asset_info = if note_content.is_none() {
            basalt_vault::build_asset_info(&to_abs, &vault_root)
        } else {
            None
        };
        let (revision_from, revision_through, tags, moved_meta) = {
            let mut vault = self.vault.write();
            let revision_from = vault.graph_revision();
            if let Some(content) = &note_content {
                vault.remove_note(&from_rel);
                vault.replace_path(&from_rel, &to_rel);
                vault.add_note(&to_rel, content);
                vault.set_timestamps(&to_rel, mtime, ctime);
            } else {
                let old_info = vault.asset_index.get(&from_rel).cloned();
                vault.remove_note(&from_rel);
                vault.remove_asset(&from_rel);
                if let Some(mut info) = old_info {
                    info.path = to_rel.clone().into();
                    vault.upsert_asset(info);
                } else if let Some(info) = fallback_asset_info {
                    vault.upsert_asset(info);
                }
            }
            if let Some(parent_rel) = empty_source_parent {
                vault.add_empty_dir(parent_rel.trim_matches('/'));
            }
            let moved_meta = note_content
                .as_ref()
                .and_then(|_| vault.file_metadata(&to_rel));
            let tags = moved_meta.as_ref().map(|meta| meta.tags.join(" "));
            let revision_through = vault.graph_revision();
            (revision_from, revision_through, tags, moved_meta)
        };
        if let Some(db) = resolve_or_open_vault_db(&self.vault_db, &self.vault_path) {
            if note_content.is_some() {
                let deletions = [from_rel.as_str()];
                let vault = self.vault.read();
                match moved_meta {
                    Some(meta) => {
                        let upserts = [(to_rel.as_str(), mtime.unwrap_or(0), ctime, stamp, &meta)];
                        if let Err(error) = db.apply_batch(
                            &vault,
                            basalt_vault::db::DbBatch {
                                upserts: &upserts,
                                deletions: &deletions,
                                ..Default::default()
                            },
                        ) {
                            eprintln!(
                                "[vault-db] rename write failed for {from_rel} -> {to_rel}: {error}"
                            );
                        }
                    }
                    None => {
                        if let Err(error) = db.apply_batch(
                            &vault,
                            basalt_vault::db::DbBatch {
                                deletions: &deletions,
                                ..Default::default()
                            },
                        ) {
                            eprintln!("[vault-db] rename delete failed for {from_rel}: {error}");
                        }
                    }
                }
            } else {
                let deletions = [from_rel.as_str()];
                let vault = self.vault.read();
                if let Err(error) = db.apply_batch(
                    &vault,
                    basalt_vault::db::DbBatch {
                        deletions: &deletions,
                        ..Default::default()
                    },
                ) {
                    eprintln!("[vault-db] asset rename delete failed for {from_rel}: {error}");
                }
                if let Err(error) = db.set_stamp(&to_rel, stamp) {
                    eprintln!("[vault-db] asset rename stamp failed for {to_rel}: {error}");
                }
            }
        }
        if note_content.is_none() || empty_source_parent.is_some() {
            crate::core::write_choke::sync_assets_and_empty_dirs_to_vault_db(
                &self.vault_db,
                &self.vault_path,
                &self.vault,
                &[],
                &[],
            );
        }

        migrate_workspace_rename(self, &from_rel, &to_rel, false);
        if let (Some(reason), Some(content)) = (req.recovery_reason, note_content.as_deref()) {
            capture_recovery_versions_on(self, &[(to_rel.as_str(), content)], reason);
        }
        update_search_rename(
            self,
            &from_rel,
            &to_rel,
            note_content
                .as_deref()
                .map(|content| (content, tags.as_deref().unwrap_or(""))),
        );

        self.body_cache.invalidate(&from_rel);
        if let Some(content) = note_content.as_deref() {
            if content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
                self.body_cache.insert(
                    to_rel.clone(),
                    crate::core::session::CachedNote::new(content),
                );
            } else {
                self.body_cache.invalidate(&to_rel);
            }
        } else {
            self.body_cache.invalidate(&to_rel);
        }
        self.body_revision.fetch_add(1, Ordering::AcqRel);
        if let Some(session) = self.session.upgrade() {
            session.bump_note_revision(&from_rel);
            session.bump_note_revision(&to_rel);
        }
        notify_changed_paths(
            self,
            &[from_rel.clone(), to_rel.clone()],
            revision_from,
            revision_through,
        );

        Ok(RenameOutcome {
            from_relative_path: from_rel,
            to_relative_path: to_rel,
            rev: disk_rev,
        })
    }
}

#[cfg(test)]
#[path = "structural_tests.rs"]
mod tests;
