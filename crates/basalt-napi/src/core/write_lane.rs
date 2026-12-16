//! The single Rust write lane (spec #510, Cluster A step 2).
//!
//! Every document-shaped save commits through [`WriteState::commit`], which
//! owns the tail each save twin used to re-sequence by hand, in order:
//! canonical path resolution, per-path lock, one disk read shared by the CAS
//! check and the adapter's shape guard/serializer, self-write registration
//! (with rollback on write failure), atomic write, vault cache update,
//! search-index or asset-index upsert per [`IndexPolicy`], the vault-db
//! transaction carrying the file stamp, body-revision bump, and recovery
//! capture. Adapters keep only serialize/validate/lint work: they resolve
//! their shape-specific path rules, obtain the per-path lock handle, and pass
//! a `prepare` closure that maps the lane's single read of the existing
//! bytes to the final content (shape guard + serialization on those same
//! bytes — no second read, no TOCTOU split between CAS and guard).
//!
//! Invariants: a CAS conflict (or a `prepare` refusal) mutates nothing —
//! bytes, index, db, stamp and body revision are all untouched because the
//! refusal happens before self-write registration and before any write. A
//! stamp-write failure is logged inside the db layer and never fails a
//! committed save. Recovery capture failure is logged, never fatal.
//!
//! This module is a sibling of [`super::write_choke`] (which keeps the
//! `WriteState` handle and the index/db helper fns) because the lane is a
//! distinct concern with its own contract tests; folding it into
//! `write_choke.rs` would push that file past the size budget.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_vault::asset_index::compute_md5;
use parking_lot::Mutex;

use crate::core::session::BODY_CACHE_MAX_NOTE_BYTES;
use crate::core::write_choke::{
    index_upsert_on, index_upsert_with_tags_on, register_self_writes_on, rollback_self_write_on,
    ExpectedRev, WriteState,
};
use crate::error::{AppError, AppResult};

/// What the lane does with the search/vault indexes after the atomic write.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum IndexPolicy {
    /// Note-shaped save: vault `add_note`, search-index upsert (tags from the
    /// fresh metadata when present), and the vault-db note+stamp transaction.
    Note,
    /// Asset-shaped save (`.base`): vault asset upsert only — no search
    /// upsert, no note row — plus the standalone stamp row.
    AssetOnly,
}

/// One lane commit request. Defaults mirror the common save; adapters flip
/// the flags their shape historically set.
pub(crate) struct CommitRequest {
    /// Adapter-resolved absolute path (shape rules already validated).
    pub abs: PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    pub index: IndexPolicy,
    /// Recovery capture reason (`REASON_EDITED`), or `None` to skip capture.
    pub recovery_reason: Option<&'static str>,
    /// Refresh vault mtime/ctime after `add_note` (the note twin does this
    /// because its watcher echo is suppressed by the self-write marker).
    pub touch_timestamps: bool,
    /// Maintain the session body cache (the note twin does; document leaves
    /// re-read through their own open endpoints).
    pub cache_body: bool,
    /// Noun for IO error messages (`failed to write {noun}: …`), so each
    /// shape keeps the message its callers and tests already match on.
    pub error_noun: &'static str,
}

impl CommitRequest {
    pub(crate) fn new(abs: PathBuf, expected: ExpectedRev, force: bool, index: IndexPolicy) -> Self {
        Self {
            abs,
            expected,
            force,
            index,
            recovery_reason: None,
            touch_timestamps: false,
            cache_body: false,
            error_noun: "file",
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
}

/// What a committed save returns: the MD5 revision of the written bytes
/// (the value the next CAS save must expect), the vault-relative path, and
/// the exact content persisted.
#[derive(Debug)]
pub(crate) struct CommitOutcome {
    pub rev: String,
    pub relative_path: String,
    pub content: String,
}

/// Atomically write content to disk: temp file in the same directory, then
/// rename over the target. `std::fs::write` truncates in place, so a crash or
/// ENOSPC mid-write leaves the file empty or half-written.
///
/// The temp file inherits the target's permissions when it exists — a fresh
/// `NamedTempFile` is 0600 on Unix, and persisting it over a note would silently
/// tighten (or on Windows alter) the ACLs of a file the user chose.
pub(crate) fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    use std::io::Write;
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent)?;
    }
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    if let Ok(existing) = std::fs::metadata(path) {
        temp.as_file().set_permissions(existing.permissions())?;
    }
    temp.write_all(content.as_bytes())?;
    temp.as_file().sync_data()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

/// Compare a save's expected revision against the current on-disk MD5 inside
/// the write path (the caller holds the per-path write lock), returning the
/// coded `conflict` error on mismatch — no overwrite, no resurrection of a
/// deleted file. `force` is the keep-mine resolution and skips the compare.
pub(crate) fn cas_check(
    disk_rev: Option<String>,
    expected: &ExpectedRev,
    force: bool,
    relative_path: &str,
) -> AppResult<()> {
    if force || matches!(expected, ExpectedRev::Blind) {
        return Ok(());
    }
    let expected_rev: Option<&str> = match expected {
        ExpectedRev::Blind => None,
        ExpectedRev::Absent => None,
        ExpectedRev::Rev(rev) => Some(rev.as_str()),
    };
    if expected_rev == disk_rev.as_deref() {
        return Ok(());
    }
    let reason = match (expected, disk_rev.is_some()) {
        (ExpectedRev::Rev(_), false) => {
            format!("document was deleted on disk before save: {relative_path}")
        }
        (ExpectedRev::Absent, true) => {
            format!("document appeared on disk before save: {relative_path}")
        }
        _ => format!("document changed on disk before save: {relative_path}"),
    };
    Err(AppError::Conflict(reason))
}

/// Variant of recovery capture for writers holding owned state handles
/// (`WriteState` lane / `spawn_blocking` adapters). Identical content never
/// creates a new row; the decision happens in one transaction.
pub(crate) fn capture_recovery_version_on(
    workspace_db: &parking_lot::RwLock<Option<crate::core::workspace::WorkspaceDb>>,
    path: &str,
    content: &str,
    reason: &str,
) -> AppResult<Option<u64>> {
    if !crate::core::workspace::is_recovery_text_leaf(path) {
        return Ok(None);
    }
    let Some(db) = workspace_db.read().clone() else {
        return Ok(None);
    };
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    db.capture_version(path, content, reason, now_ms, false)
        .map_err(|error| AppError::Other(error.to_string()))
}

fn canonical_vault_root(vault_path: &Path) -> PathBuf {
    basalt_types::path_utils::canonicalize(vault_path).unwrap_or_else(|_| vault_path.to_path_buf())
}

/// Canonical absolute form of a write target: canonicalize the file when it
/// exists, otherwise canonicalize its nearest existing ancestor and re-join
/// the missing suffix. The result must stay inside the canonical vault root.
fn canonical_write_path(abs: &Path, vault_root: &Path) -> AppResult<PathBuf> {
    let resolved = if abs.exists() {
        basalt_types::path_utils::canonicalize(abs)
            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?
    } else {
        let mut ancestor = abs;
        while std::fs::symlink_metadata(ancestor).is_err() {
            ancestor = ancestor.parent().ok_or_else(|| {
                AppError::Validation("path is outside the current vault".to_string())
            })?;
        }
        let canonical_ancestor = basalt_types::path_utils::canonicalize(ancestor)
            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?;
        let suffix = abs.strip_prefix(ancestor).map_err(|_| {
            AppError::Validation("path is outside the current vault".to_string())
        })?;
        canonical_ancestor.join(suffix)
    };
    if resolved.starts_with(vault_root) {
        Ok(resolved)
    } else {
        Err(AppError::Validation(
            "path is outside the current vault".to_string(),
        ))
    }
}

fn relative_from_canonical(canonical_abs: &Path, vault_root: &Path) -> AppResult<String> {
    let relative = canonical_abs
        .strip_prefix(vault_root)
        .map_err(|_| AppError::Validation("path is outside the current vault".to_string()))?;
    let normalized = relative.to_string_lossy().replace('\\', "/");
    basalt_types::VaultPath::new(&normalized)
        .map(basalt_types::VaultPath::into_inner)
        .map_err(|e| AppError::Validation(format!("invalid vault-relative path: {e}")))
}

/// Directories between the vault and the target that do not exist yet and
/// that the atomic write is about to create; registered as self-writes so
/// the watcher stays silent about the app-created folders.
fn missing_parent_dirs(canonical_abs: &Path) -> Vec<PathBuf> {
    let mut missing = Vec::new();
    let mut cursor = canonical_abs.parent();
    while let Some(dir) = cursor {
        if dir.exists() {
            break;
        }
        missing.push(dir.to_path_buf());
        cursor = dir.parent();
    }
    missing.reverse();
    missing
}

impl WriteState {
    /// Commit one validated document write through the lane.
    ///
    /// `lock` is the per-path write lock handle for `req.abs` (adapters get
    /// it from the session before any await/`spawn_blocking`, preserving the
    /// existing lock identity); the lane acquires it for the whole commit.
    /// `prepare` receives the lane's single read of the existing bytes
    /// (`None` when the file is absent — the CAS check has already run
    /// against that same read) and returns the final content to persist;
    /// shape guards that refuse the write return their error from here,
    /// before anything is mutated.
    pub(crate) fn commit<F>(
        &self,
        lock: &Arc<Mutex<()>>,
        req: CommitRequest,
        prepare: F,
    ) -> AppResult<CommitOutcome>
    where
        F: FnOnce(Option<&[u8]>) -> AppResult<String>,
    {
        let vault_root = canonical_vault_root(&self.vault_path);
        let canonical_abs = canonical_write_path(&req.abs, &vault_root)?;
        let relative_path = relative_from_canonical(&canonical_abs, &vault_root)?;

        let _guard = lock.lock();

        // Single disk read shared by the CAS compare and `prepare`.
        let existing = match std::fs::read(&canonical_abs) {
            Ok(bytes) => Some(bytes),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
            Err(err) => {
                return Err(AppError::Io(format!(
                    "failed to read {}: {err}",
                    req.error_noun
                )))
            }
        };
        let disk_rev = existing.as_deref().map(compute_md5);
        cas_check(disk_rev, &req.expected, req.force, &relative_path)?;

        // Shape guard + serialization on the same bytes the CAS just read.
        let content = prepare(existing.as_deref())?;

        // Self-write markers BEFORE disk (ADR-063): missing parent folders
        // the atomic write will create, then the file itself.
        let missing_parents = missing_parent_dirs(&canonical_abs);
        if !missing_parents.is_empty() {
            register_self_writes_on(&self.self_writes, &missing_parents);
        }
        register_self_writes_on(&self.self_writes, std::slice::from_ref(&canonical_abs));
        if let Err(e) = atomic_write_file(&canonical_abs, &content) {
            rollback_self_write_on(&self.self_writes, &canonical_abs);
            for dir in &missing_parents {
                rollback_self_write_on(&self.self_writes, dir);
            }
            return Err(AppError::Io(format!(
                "failed to write {}: {e}",
                req.error_noun
            )));
        }

        match req.index {
            IndexPolicy::Note => {
                let meta = {
                    let mut vault = self.vault.write();
                    vault.add_note(&relative_path, &content);
                    if req.touch_timestamps {
                        let (mtime, ctime) = basalt_vault::tree::path_timestamps(&canonical_abs);
                        vault.set_timestamps(&relative_path, mtime, ctime);
                    }
                    vault.metadata(&relative_path).cloned()
                };
                match &meta {
                    Some(m) => index_upsert_with_tags_on(
                        &self.search,
                        &relative_path,
                        &content,
                        &m.tags.join(" "),
                    ),
                    None => index_upsert_on(&self.search, &relative_path, &content),
                }
                // Note row + file stamp in one db transaction; a stamp
                // failure is logged inside and never fails this save.
                if let Some(m) = &meta {
                    self.sync_note_to_db(&relative_path, &canonical_abs, m);
                }
            }
            IndexPolicy::AssetOnly => {
                if let Some(info) = basalt_vault::build_asset_info(&canonical_abs, &vault_root) {
                    self.vault.write().upsert_asset(info);
                }
                self.sync_stamp_only(&relative_path, &canonical_abs);
            }
        }

        self.body_revision.fetch_add(1, Ordering::AcqRel);

        if req.cache_body {
            if content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
                self.body_cache
                    .insert(relative_path.clone(), Arc::from(content.as_str()));
            } else {
                self.body_cache.invalidate(&relative_path);
            }
        }

        if let Some(reason) = req.recovery_reason {
            if let Err(error) =
                capture_recovery_version_on(&self.workspace_db, &relative_path, &content, reason)
            {
                eprintln!("[recovery] failed to capture {relative_path}: {error}");
            }
        }

        Ok(CommitOutcome {
            rev: compute_md5(content.as_bytes()),
            relative_path,
            content,
        })
    }

    /// Stamp row only, for asset-shaped writes that carry no note metadata.
    /// Failure is logged, never propagated: the disk write already committed.
    fn sync_stamp_only(&self, relative_path: &str, abs: &Path) {
        let Some(db) =
            crate::core::write_choke::resolve_or_open_vault_db(&self.vault_db, &self.vault_path)
        else {
            return;
        };
        let stamp = basalt_vault::indexer::file_stamp(abs);
        if let Err(e) = db.set_stamp(relative_path, stamp) {
            eprintln!("[vault-db] stamp save failed for {relative_path}: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;
    use crate::core::write_choke::resolve_or_open_vault_db;

    fn stamps_for(state: &crate::app_state::AppState, root: &Path) -> std::collections::HashMap<String, basalt_vault::indexer::FileStamp> {
        let session = state.session().unwrap();
        resolve_or_open_vault_db(&session.vault_db, root)
            .expect("vault db opens")
            .get_all_stamps()
            .unwrap()
    }

    /// Direct lane contract: a note-shaped commit lands bytes, stamp row,
    /// vault metadata and a body-revision bump; a stale-rev commit is a
    /// conflict that leaves bytes, stamp row and body revision untouched
    /// and registers no self-write.
    #[test]
    fn lane_commit_writes_stamp_and_bump_and_conflict_mutates_nothing() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let abs = root.join("lane.md");
        let lock = session.note_write_lock(&abs);
        let rev_before = session.body_revision();

        let outcome = st
            .commit(
                &lock,
                CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note),
                |existing| {
                    assert!(existing.is_none(), "absent create reads no bytes");
                    Ok("# Lane\n".to_string())
                },
            )
            .expect("lane commit lands");
        assert_eq!(outcome.rev, compute_md5(b"# Lane\n"));
        assert_eq!(outcome.relative_path, "lane.md");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), "# Lane\n");
        assert_eq!(session.body_revision(), rev_before + 1);
        let stamps = stamps_for(&state, &root);
        assert_eq!(
            stamps.get("lane.md"),
            basalt_vault::indexer::file_stamp(&abs).as_ref(),
            "the stamp row matches the written file"
        );

        let err = st
            .commit(
                &lock,
                CommitRequest::new(
                    abs.clone(),
                    ExpectedRev::Rev("deadbeef".to_string()),
                    false,
                    IndexPolicy::Note,
                ),
                |_| Ok("overwrite\n".to_string()),
            )
            .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), "# Lane\n");
        assert_eq!(session.body_revision(), rev_before + 1, "conflict bumps nothing");
        assert_eq!(
            stamps_for(&state, &root).get("lane.md"),
            stamps.get("lane.md"),
            "conflict leaves the stamp row untouched"
        );
    }

    /// Asset-shaped lane leg (.base): no note row, but the stamp row lands
    /// alongside the asset index entry.
    #[test]
    fn lane_commit_asset_only_writes_stamp_without_note_row() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let abs = root.join("lane.base");
        let lock = session.note_write_lock(&abs);

        let outcome = st
            .commit(
                &lock,
                CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::AssetOnly),
                |_| Ok("views: []\n".to_string()),
            )
            .expect("asset lane commit lands");
        assert_eq!(outcome.relative_path, "lane.base");
        assert_eq!(
            stamps_for(&state, &root).get("lane.base"),
            basalt_vault::indexer::file_stamp(&abs).as_ref()
        );
        let db = resolve_or_open_vault_db(&session.vault_db, &root).expect("db opens");
        assert!(
            db.get_note_metadata("lane.base").unwrap().is_none(),
            "asset-only writes no note row"
        );
    }

    /// A failed atomic write rolls back the markers of the parent folders it
    /// was about to create, not only the file marker.
    #[cfg(unix)]
    #[test]
    fn lane_commit_rolls_back_parent_dir_markers_when_write_fails() {
        use std::os::unix::fs::PermissionsExt;
        let (root, state) = temp_vault();
        let dir = root.join("ro");
        std::fs::create_dir_all(&dir).unwrap();
        let abs = dir.join("newdir").join("note.md");
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let lock = session.note_write_lock(&abs);
        st.self_writes.lock().clear();

        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = st.commit(
            &lock,
            CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note),
            |_existing| Ok("content".to_string()),
        );
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();

        assert!(result.is_err(), "read-only dir must fail the atomic write");
        assert!(
            st.self_writes.lock().is_empty(),
            "parent-dir self-write markers are rolled back"
        );
    }

    /// Atomicity behavior: when the atomic write cannot create its temp
    /// file (read-only directory), the lane commit fails and the original
    /// bytes survive untouched — `std::fs::write` would have truncated
    /// the target in place first. (Canvas saves ride this same lane leg.)
    #[cfg(unix)]
    #[test]
    fn lane_commit_is_atomic_when_temp_creation_fails() {
        use std::os::unix::fs::PermissionsExt;
        let (root, state) = temp_vault();
        let dir = root.join("ro");
        std::fs::create_dir_all(&dir).unwrap();
        let abs = dir.join("board.canvas");
        std::fs::write(&abs, "original").unwrap();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let lock = session.note_write_lock(&abs);

        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = st.commit(
            &lock,
            CommitRequest::new(abs.clone(), ExpectedRev::Blind, false, IndexPolicy::Note),
            |_existing| Ok("replacement".to_string()),
        );
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(result.is_err(), "read-only dir must fail the atomic write");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), "original");
    }
}
