//! Directory-tree structural rename: one validated `fs::rename` plus the
//! descendant vault, `VaultDb`, search, body-cache, workspace and notification
//! tail.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_search::SearchUpdate;
use parking_lot::{Mutex, MutexGuard};

use crate::core::session::{VaultSession, BODY_CACHE_MAX_NOTE_BYTES};
use crate::core::write_choke::{resolve_or_open_vault_db, WriteState};
use crate::error::{AppError, AppResult};

use super::super::tail::notify_changed_paths;
use super::super::{
    canonical_write_path, capture_recovery_versions_on, missing_parent_dirs,
    register_self_writes, relative_from_canonical, rollback_self_write,
};
use super::{create_missing_dirs, is_dir_empty, migrate_workspace_rename, remove_created_dirs, RenameRequest};

/// One committed directory-tree rename outcome.
#[derive(Debug)]
pub(crate) struct TreeRenameOutcome {
    pub to_relative_path: String,
    /// Every moved document pair (`old_rel`, `new_rel`).
    pub moved: Vec<(String, String)>,
}

/// Descendant and physical snapshot of a folder rename, re-read under the
/// vault-wide structural lock and again after acquiring per-path locks.
#[derive(Debug, PartialEq, Eq)]
struct TreeSnapshot {
    old_docs: Vec<String>,
    old_assets: Vec<String>,
    physical: Vec<(PathBuf, PathBuf)>,
}

fn map_descendant(old_rel: &str, from_rel: &str, to_rel: &str) -> Option<String> {
    if old_rel == from_rel {
        return Some(to_rel.to_string());
    }
    old_rel
        .strip_prefix(&format!("{from_rel}/"))
        .map(|suffix| format!("{to_rel}/{suffix}"))
}

fn rel_to_abs(rel: &str, vault_root: &Path) -> PathBuf {
    match basalt_types::VaultPath::new(rel) {
        Ok(vp) => vp.to_fs_path(vault_root),
        Err(_) => PathBuf::from(rel),
    }
}

fn collect_physical_pairs(old_root: &Path, new_root: &Path) -> AppResult<Vec<(PathBuf, PathBuf)>> {
    fn walk(old_dir: &Path, new_dir: &Path, out: &mut Vec<(PathBuf, PathBuf)>) -> AppResult<()> {
        let entries = std::fs::read_dir(old_dir)
            .map_err(|error| AppError::Io(format!("failed to read folder: {error}")))?;
        for entry in entries {
            let entry = entry
                .map_err(|error| AppError::Io(format!("failed to read folder entry: {error}")))?;
            let old_child = entry.path();
            let new_child = new_dir.join(entry.file_name());
            out.push((old_child.clone(), new_child));
            let file_type = entry.file_type().map_err(|error| {
                AppError::Io(format!("failed to inspect folder entry: {error}"))
            })?;
            if file_type.is_dir() {
                walk(&old_child, &new_dir.join(entry.file_name()), out)?;
            }
        }
        Ok(())
    }
    let mut pairs = Vec::new();
    walk(old_root, new_root, &mut pairs)?;
    pairs.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(pairs)
}

fn snapshot_tree(
    st: &WriteState,
    from_rel: &str,
    from_abs: &Path,
    to_abs: &Path,
) -> AppResult<TreeSnapshot> {
    let (mut old_docs, mut old_assets) = {
        let vault = st.vault.read();
        let prefix = format!("{from_rel}/");
        let docs: Vec<String> = vault.paths_under(from_rel);
        let assets: Vec<String> = vault
            .asset_index
            .iter()
            .filter(|asset| asset.path.as_str() == from_rel || asset.path.starts_with(&prefix))
            .map(|asset| asset.path.to_string())
            .collect();
        (docs, assets)
    };
    old_docs.sort();
    old_assets.sort();
    let physical = collect_physical_pairs(from_abs, to_abs)?;
    Ok(TreeSnapshot {
        old_docs,
        old_assets,
        physical,
    })
}

fn snapshot_lock_paths(
    snapshot: &TreeSnapshot,
    vault_root: &Path,
    from_abs: &Path,
    to_abs: &Path,
    from_rel: &str,
    to_rel: &str,
) -> Vec<PathBuf> {
    let mut lock_paths = vec![from_abs.to_path_buf(), to_abs.to_path_buf()];
    for (old, new) in &snapshot.physical {
        lock_paths.push(old.clone());
        lock_paths.push(new.clone());
    }
    for rel in snapshot.old_docs.iter().chain(snapshot.old_assets.iter()) {
        if let Some(new_rel) = map_descendant(rel, from_rel, to_rel) {
            lock_paths.push(rel_to_abs(rel, vault_root));
            lock_paths.push(rel_to_abs(&new_rel, vault_root));
        }
    }
    lock_paths
}

fn resolve_lock_handles(
    session: &Arc<VaultSession>,
    vault_root: &Path,
    paths: &[PathBuf],
) -> Vec<Arc<Mutex<()>>> {
    let mut keys: Vec<(PathBuf, bool)> = paths
        .iter()
        .map(|path| match canonical_write_path(path, vault_root) {
            Ok(canonical) => (canonical, true),
            Err(_) => (path.clone(), false),
        })
        .collect();
    keys.sort_by(|a, b| a.0.cmp(&b.0));
    keys.dedup_by(|a, b| a.0 == b.0);
    keys.into_iter()
        .map(|(key, is_canonical)| {
            if is_canonical {
                session.note_write_lock_canonical(key)
            } else {
                session.note_write_lock(&key)
            }
        })
        .collect()
}

const TREE_LOCK_ATTEMPTS: usize = 8;

/// Acquire all affected per-path locks in sorted canonical order, re-scanning
/// the tree under those locks until the snapshot is stable, then run `commit`
/// with the guards still held. The caller already holds the exclusive
/// vault-wide structural lock so no lane write/create/rename can race it.
fn with_stable_tree_locks<T>(
    st: &WriteState,
    session: &Arc<VaultSession>,
    vault_root: &Path,
    from_abs: &Path,
    to_abs: &Path,
    from_rel: &str,
    to_rel: &str,
    commit: impl FnOnce(&TreeSnapshot) -> AppResult<T>,
) -> AppResult<T> {
    for _ in 0..TREE_LOCK_ATTEMPTS {
        let snapshot = snapshot_tree(st, from_rel, from_abs, to_abs)?;
        let lock_paths = snapshot_lock_paths(
            &snapshot, vault_root, from_abs, to_abs, from_rel, to_rel,
        );
        let locks = resolve_lock_handles(session, vault_root, &lock_paths);
        let _guards: Vec<MutexGuard<'_, ()>> = locks.iter().map(|lock| lock.lock()).collect();
        let after = snapshot_tree(st, from_rel, from_abs, to_abs)?;
        if after == snapshot {
            return commit(&snapshot);
        }
    }
    Err(AppError::Other(
        "failed to rename folder: tree kept changing while locking".to_string(),
    ))
}

impl WriteState {
    /// Commit one validated directory-tree rename/move through the lane.
    ///
    /// Holds the vault-wide structural lock exclusively (lane writes/creates
    /// take it shared), so a concurrent descendant create/write cannot race
    /// the snapshot: it either completes before the rename snapshots the tree
    /// or starts after the rename and tail have committed. Then resolves
    /// canonical source/target containment, rejects existing targets and
    /// moves into descendants, locks every affected source/destination path in
    /// sorted canonical order with a stable re-scan, registers self-write
    /// markers for the whole tree before touching disk (rolling them back on
    /// I/O failure), removes self-created destination parents on failure, and
    /// commits the descendant tail: vault metadata + `VaultDb` rows/stamps,
    /// rekeyed asset rows/empty dirs, search index, body cache, workspace
    /// recovery/folder-view/file-view migrations, recovery capture and Base
    /// notifications.
    pub(crate) fn commit_tree_rename(&self, req: RenameRequest) -> AppResult<TreeRenameOutcome> {
        let session = self.session.upgrade().ok_or(AppError::NoVault)?;
        let _structural = session.structural_lock.write();
        let vault_root = self.canonical_vault_path.clone();
        let from_abs = canonical_write_path(&req.from, &vault_root)?;
        let to_abs = canonical_write_path(&req.to, &vault_root)?;
        let from_rel = relative_from_canonical(&from_abs, &vault_root)?;
        let to_rel = relative_from_canonical(&to_abs, &vault_root)?;
        if from_abs == to_abs || from_rel == to_rel {
            return Err(AppError::Validation(
                "source and target are the same path".to_string(),
            ));
        }
        if to_abs.starts_with(&from_abs) {
            return Err(AppError::Validation(
                "cannot move a folder into itself or its descendant".to_string(),
            ));
        }

        let metadata = match std::fs::symlink_metadata(&from_abs) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(AppError::Io(format!(
                    "failed to rename {}: {} does not exist",
                    req.error_noun, from_rel
                )));
            }
            Err(error) => {
                return Err(AppError::Io(format!(
                    "failed to rename {}: {error}",
                    req.error_noun
                )));
            }
        };
        if !metadata.file_type().is_dir() {
            return Err(AppError::Validation(format!(
                "cannot rename {} {from_rel}: not a folder",
                req.error_noun
            )));
        }

        with_stable_tree_locks(
            self,
            &session,
            &vault_root,
            &from_abs,
            &to_abs,
            &from_rel,
            &to_rel,
            |snapshot| {
                self.commit_tree_rename_snapshot(
                    &vault_root,
                    &req,
                    &from_abs,
                    &to_abs,
                    &from_rel,
                    &to_rel,
                    snapshot,
                )
            },
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn commit_tree_rename_snapshot(
        &self,
        vault_root: &Path,
        req: &RenameRequest,
        from_abs: &Path,
        to_abs: &Path,
        from_rel: &str,
        to_rel: &str,
        snapshot: &TreeSnapshot,
    ) -> AppResult<TreeRenameOutcome> {
        let old_docs = &snapshot.old_docs;
        let old_assets = &snapshot.old_assets;
        let physical = &snapshot.physical;
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }
        if !std::fs::symlink_metadata(from_abs).is_ok_and(|m| m.file_type().is_dir()) {
            return Err(AppError::Io(format!(
                "failed to rename {}: {} does not exist",
                req.error_noun, from_rel
            )));
        }
        if std::fs::symlink_metadata(to_abs).is_ok() {
            return Err(AppError::Validation(format!(
                "a {} already exists at {to_rel}",
                req.error_noun
            )));
        }

        let missing_parents = missing_parent_dirs(to_abs);
        let mut markers = vec![from_abs.to_path_buf(), to_abs.to_path_buf()];
        markers.extend(missing_parents.iter().cloned());
        for (old, new) in physical {
            markers.push(old.clone());
            markers.push(new.clone());
        }
        for rel in old_docs.iter().chain(old_assets.iter()) {
            if let Some(new_rel) = map_descendant(rel, from_rel, to_rel) {
                markers.push(rel_to_abs(rel, vault_root));
                markers.push(rel_to_abs(&new_rel, vault_root));
            }
        }
        register_self_writes(self, &markers);
        let rollback_markers = || {
            for path in &markers {
                rollback_self_write(self, path);
            }
        };
        let created_dirs = match create_missing_dirs(&missing_parents) {
            Ok(created) => created,
            Err(error) => {
                rollback_markers();
                return Err(AppError::Io(format!(
                    "failed to rename {}: {error}",
                    req.error_noun
                )));
            }
        };
        if let Err(error) = std::fs::rename(from_abs, to_abs) {
            remove_created_dirs(&created_dirs);
            rollback_markers();
            return Err(AppError::Io(format!(
                "failed to rename {}: {error}",
                req.error_noun
            )));
        }

        struct PreparedDoc {
            old: String,
            new: String,
            mtime: Option<u64>,
            ctime: Option<u64>,
            stamp: Option<basalt_vault::indexer::FileStamp>,
            content: Option<String>,
        }
        struct DbUpsertRow {
            path: String,
            mtime: Option<u64>,
            ctime: Option<u64>,
            stamp: Option<basalt_vault::indexer::FileStamp>,
            meta: basalt_types::FileMetadata,
        }

        // Perform all disk reads, timestamp/stamp stats, and empty-dir checks
        // BEFORE acquiring `self.vault.write()`.
        let doc_pairs: Vec<(String, String)> = old_docs
            .iter()
            .filter_map(|old| map_descendant(old, from_rel, to_rel).map(|new| (old.clone(), new)))
            .collect();
        let prepared_docs: Vec<PreparedDoc> = doc_pairs
            .iter()
            .map(|(old, new)| {
                let new_abs = rel_to_abs(new, vault_root);
                let (mtime, ctime) = basalt_vault::tree::path_timestamps(&new_abs);
                let stamp = basalt_vault::indexer::file_stamp(&new_abs);
                let content = std::fs::read_to_string(&new_abs).ok();
                PreparedDoc {
                    old: old.clone(),
                    new: new.clone(),
                    mtime,
                    ctime,
                    stamp,
                    content,
                }
            })
            .collect();
        let asset_stamps: HashMap<String, Option<basalt_vault::indexer::FileStamp>> = old_assets
            .iter()
            .filter_map(|old_asset| {
                let new_asset = map_descendant(old_asset, from_rel, to_rel)?;
                let stamp = basalt_vault::indexer::file_stamp(&rel_to_abs(&new_asset, vault_root));
                Some((new_asset, stamp))
            })
            .collect();
        let empty_source_parent = Path::new(from_rel)
            .parent()
            .and_then(|p| p.to_str())
            .filter(|parent_rel| is_dir_empty(vault_root, parent_rel));

        let mut moved_notes: Vec<(String, String, String)> = Vec::new();
        let mut new_note_records: Vec<(String, Option<String>)> = Vec::new();
        let mut moved_asset_pairs: Vec<(String, String)> = Vec::new();
        let mut search_updates: Vec<(String, String, String)> = Vec::new();
        let mut upsert_owned: Vec<DbUpsertRow> = Vec::new();

        let (revision_from, revision_through) = {
            let mut vault = self.vault.write();
            let revision_from = vault.graph_revision();
            let old_metas: HashMap<String, basalt_types::FileMetadata> = prepared_docs
                .iter()
                .filter_map(|doc| {
                    vault
                        .file_metadata(&doc.old)
                        .map(|meta| (doc.old.clone(), meta))
                })
                .collect();
            for doc in &prepared_docs {
                vault.remove_note(&doc.old);
            }
            for doc in prepared_docs {
                vault.replace_path(&doc.old, &doc.new);
                let content = match doc.content {
                    Some(content) => {
                        vault.add_note(&doc.new, &content);
                        vault.set_timestamps(&doc.new, doc.mtime, doc.ctime);
                        moved_notes.push((doc.old.clone(), doc.new.clone(), content.clone()));
                        Some(content)
                    }
                    None => {
                        if let Some(meta) = old_metas.get(&doc.old).cloned() {
                            vault.add_note_metadata(&doc.new, meta);
                            vault.set_timestamps(&doc.new, doc.mtime, doc.ctime);
                        }
                        None
                    }
                };
                if let Some(meta) = vault.file_metadata(&doc.new) {
                    if let Some(content) = content.as_ref() {
                        let tags = meta.tags.join(" ");
                        search_updates.push((doc.new.clone(), content.clone(), tags));
                    }
                    upsert_owned.push(DbUpsertRow {
                        path: doc.new.clone(),
                        mtime: doc.mtime,
                        ctime: doc.ctime,
                        stamp: doc.stamp,
                        meta,
                    });
                }
                new_note_records.push((doc.new, content));
            }

            let prefix = format!("{from_rel}/");
            let asset_paths: Vec<String> = vault
                .asset_index
                .iter()
                .filter(|asset| asset.path.as_str() == from_rel || asset.path.starts_with(&prefix))
                .map(|asset| asset.path.to_string())
                .collect();
            for old_asset in asset_paths {
                let Some(new_asset) = map_descendant(&old_asset, from_rel, to_rel) else {
                    continue;
                };
                if let Some(mut info) = vault.asset_index.remove(&old_asset) {
                    info.path = new_asset.clone().into();
                    vault.upsert_asset(info);
                    moved_asset_pairs.push((old_asset, new_asset));
                }
            }
            vault.rekey_empty_dir_prefix(from_rel, to_rel);
            if let Some(parent_rel) = empty_source_parent {
                vault.add_empty_dir(parent_rel.trim_matches('/'));
            }
            (revision_from, vault.graph_revision())
        };

        // Commit VaultDb updates after releasing `self.vault.write()`.
        let deletions: Vec<String> = doc_pairs
            .iter()
            .map(|(old, _)| old.clone())
            .chain(moved_asset_pairs.iter().map(|(old, _)| old.clone()))
            .collect();
        if let Some(db) = resolve_or_open_vault_db(&self.vault_db, &self.vault_path) {
            let upserts: Vec<_> = upsert_owned
                .iter()
                .map(|row| {
                    (
                        row.path.as_str(),
                        row.mtime.unwrap_or(0),
                        row.ctime,
                        row.stamp,
                        &row.meta,
                    )
                })
                .collect();
            let deletion_refs: Vec<&str> = deletions.iter().map(String::as_str).collect();
            if !upserts.is_empty() {
                let (delta, pool_len, arena_len) =
                    self.frontmatter_pool_delta(upsert_owned.iter().map(|row| &row.meta));
                if let Err(error) = db.apply_batch_changes_with_pool_delta(
                    &upserts,
                    &deletion_refs,
                    &delta,
                ) {
                    eprintln!(
                        "[vault-db] folder rename write failed for {from_rel} -> {to_rel}: {error}"
                    );
                } else {
                    self.mark_vault_strings_persisted(pool_len, arena_len);
                }
            } else if !deletion_refs.is_empty() {
                if let Err(error) =
                    db.apply_batch_changes_with_ctimes_and_stamps(&[], &deletion_refs, None)
                {
                    eprintln!(
                        "[vault-db] folder rename write failed for {from_rel} -> {to_rel}: {error}"
                    );
                }
            }
            for (_, new_asset) in &moved_asset_pairs {
                let stamp = asset_stamps.get(new_asset).copied().unwrap_or_else(|| {
                    basalt_vault::indexer::file_stamp(&rel_to_abs(new_asset, vault_root))
                });
                if let Err(error) = db.set_stamp(new_asset, stamp) {
                    eprintln!("[vault-db] folder rename asset stamp failed: {error}");
                }
            }
        }
        crate::core::write_choke::sync_assets_and_empty_dirs_to_vault_db(
            &self.vault_db,
            &self.vault_path,
            &self.vault,
            &[],
            &[],
        );

        migrate_workspace_rename(self, from_rel, to_rel, true);
        if let Some(reason) = req.recovery_reason {
            let items: Vec<(&str, &str)> = moved_notes
                .iter()
                .map(|(_, new, content)| (new.as_str(), content.as_str()))
                .collect();
            capture_recovery_versions_on(self, &items, reason);
        }
        {
            let mut guard = self.search.write();
            if let Some(search) = guard.as_mut() {
                for (old, _) in &doc_pairs {
                    let _ = search.remove_document(old);
                }
                let _ = search.update_batch(search_updates.iter().map(|(new, content, tags)| {
                    (new.as_str(), SearchUpdate::Raw { content, tags })
                }));
            }
        }
        if let Some(search) = self.search.read().as_ref() {
            let _ = search.flush_if_due();
        }

        self.body_cache.invalidate(from_rel);
        for (old, _) in &doc_pairs {
            self.body_cache.invalidate(old);
        }
        for (new, content) in &new_note_records {
            self.body_cache.invalidate(new);
            if let Some(content) = content {
                if content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
                    self.body_cache.insert(
                        new.clone(),
                        crate::core::session::CachedNote::new(content.as_str()),
                    );
                }
            }
        }
        for (old, new) in &moved_asset_pairs {
            self.body_cache.invalidate(old);
            self.body_cache.invalidate(new);
        }
        self.body_revision.fetch_add(1, Ordering::AcqRel);
        if let Some(session) = self.session.upgrade() {
            session.bump_note_revisions(
                doc_pairs
                    .iter()
                    .flat_map(|(old, new)| [old.as_str(), new.as_str()])
                    .chain(
                        moved_asset_pairs
                            .iter()
                            .flat_map(|(old, new)| [old.as_str(), new.as_str()]),
                    )
                    .chain([from_rel, to_rel]),
            );
        }

        let mut changed = vec![from_rel.to_string(), to_rel.to_string()];
        for (old, new) in doc_pairs.iter().chain(moved_asset_pairs.iter()) {
            if !changed.contains(old) {
                changed.push(old.clone());
            }
            if !changed.contains(new) {
                changed.push(new.clone());
            }
        }
        notify_changed_paths(self, &changed, revision_from, revision_through);

        Ok(TreeRenameOutcome {
            to_relative_path: to_rel.to_string(),
            moved: doc_pairs,
        })
    }
}
