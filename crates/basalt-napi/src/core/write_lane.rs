//! The single Rust write lane (spec #510, Cluster A step 2).
//!
//! Every document-shaped save commits through [`WriteState::commit`], and every
//! multi-file content mutation through [`WriteState::commit_batch`]. Both own
//! the tail each save twin used to re-sequence by hand, in order: canonical
//! path resolution, per-path lock(s), one disk read per file shared by the CAS
//! check and the adapter's shape guard/serializer, self-write registration
//! (with rollback on write failure), atomic write, vault cache update,
//! search-index or asset-index upsert per [`IndexPolicy`], the vault-db
//! transaction carrying the file stamps, body-revision bump, Base-session
//! notification and recovery capture. Adapters keep only serialize/validate/
//! lint work: they resolve their shape-specific path rules, obtain the
//! per-path lock handle, and pass a `prepare` closure that maps the lane's
//! single read of the existing bytes to the final content (shape guard +
//! serialization on those same bytes — no second read, no TOCTOU split
//! between CAS and guard).
//!
//! [`WriteState::commit_batch`] is strictly for in-place content commits (no
//! rename/move/delete): it resolves and sorts every target, holds all
//! per-path locks for the whole transaction (one global lock order, so
//! concurrent batches cannot deadlock), reads/CAS/prepares each file before
//! any disk write, and on a mid-batch I/O error restores every already
//! written file to its exact pre-batch bytes (removing files it created)
//! before rolling back the remaining self-write markers. Derived state is
//! then committed in batched passes: one vault write lock, one
//! `VaultDb` transaction, one search write lock, one recovery transaction,
//! and one body-revision bump.
//!
//! Invariants: a CAS conflict (or a `prepare` refusal) mutates nothing —
//! bytes, index, db, stamp and body revision are all untouched because the
//! refusal happens before self-write registration and before any write. A
//! stamp-write failure is logged inside the db layer and never fails a
//! committed save. Recovery capture failure is logged, never fatal.
//!
//! This file is the lane root: the batch transaction lives in
//! [`batch`], the structural delete/rename commits in [`structural`], and the
//! shared commit tail in [`tail`]. It is a sibling of
//! [`super::write_choke`] (which keeps the `WriteState` handle and the
//! index/db helper fns) because the lane is a distinct concern with its own
//! contract tests; folding it into `write_choke.rs` would push that file past
//! the size budget.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_vault::asset_index::compute_md5;
use parking_lot::Mutex;

use crate::core::write_choke::{ExpectedRev, WriteState};
use crate::error::{AppError, AppResult};

mod asset;
mod batch;
mod prepared_delete;
mod structural;
mod tail;

#[cfg(test)]
mod tests;

pub(crate) use asset::BinaryAssetRequest;
use batch::{rollback_pending_markers, rollback_written_files, BatchTarget, WrittenFile};
pub(crate) use batch::{BatchCommitItem, BatchCommitOptions, BatchCommitRequest, PrepareOutcome};
pub(crate) use prepared_delete::{PreparedDeleteRequest, PreparedDeleteTarget};
pub(crate) use structural::{DeleteRequest, RenameRequest};
use tail::run_commit_tail;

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
    /// Already-canonical target path and relative path when the adapter has
    /// resolved them once (e.g. note autosave); avoids re-canonicalizing in
    /// the lane.
    pub(crate) pre_resolved: Option<(PathBuf, String)>,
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
    pub(crate) fn new(
        abs: PathBuf,
        expected: ExpectedRev,
        force: bool,
        index: IndexPolicy,
    ) -> Self {
        Self {
            abs,
            pre_resolved: None,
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

    pub(crate) fn resolved(mut self, canonical_abs: PathBuf, relative_path: String) -> Self {
        self.pre_resolved = Some((canonical_abs, relative_path));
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

/// One committed file handed to the shared commit tail.
struct PreparedWrite {
    abs: PathBuf,
    relative_path: String,
    content: String,
    /// MD5 of `content`, computed once and reused by the outcome/cache.
    rev: String,
    index: IndexPolicy,
    touch_timestamps: bool,
    cache_body: bool,
}

/// Atomically write raw bytes to disk: temp file in the same directory, then
/// rename over the target. Kept byte-typed so a rollback can restore exact
/// pre-batch bytes even when the old file was not valid UTF-8.
fn atomic_write_bytes(path: &Path, content: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent)?;
    }
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    if let Ok(existing) = std::fs::metadata(path) {
        temp.as_file().set_permissions(existing.permissions())?;
    }
    temp.write_all(content)?;
    temp.as_file().sync_data()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

/// Atomically write text content to disk.
///
/// `std::fs::write` truncates in place, so a crash or ENOSPC mid-write leaves
/// the file empty or half-written. The temp file inherits the target's
/// permissions when it exists — a fresh `NamedTempFile` is 0600 on Unix, and
/// persisting it over a note would silently tighten (or on Windows alter) the
/// ACLs of a file the user chose.
fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    atomic_write_bytes(path, content.as_bytes())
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

/// Single read shared by CAS and `prepare`; absent is `None`, every other
/// error aborts the save.
fn read_existing(abs: &Path, noun: &str) -> AppResult<Option<Vec<u8>>> {
    match std::fs::read(abs) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(AppError::Io(format!("failed to read {noun}: {err}"))),
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

/// Register app-originated writes through the session TTL map (bounded,
/// prefix-matched) and mirror to the legacy set so detached handles still
/// suppress the watcher.
pub(super) fn register_self_writes(st: &WriteState, paths: &[PathBuf]) {
    if paths.is_empty() {
        return;
    }
    if let Some(session) = st.session.upgrade() {
        session.register_self_write_paths(paths);
    } else {
        st.self_writes.lock().extend(paths.iter().cloned());
    }
}

pub(super) fn rollback_self_write(st: &WriteState, path: &Path) {
    if let Some(session) = st.session.upgrade() {
        session.rollback_self_write_path(path);
    } else {
        st.self_writes.lock().remove(path);
    }
}

/// Batch recovery capture for writers holding owned state handles: one
/// `WorkspaceDb` write transaction for every applied file. Non-leaf paths are
/// skipped inside; failure is logged, never fatal (the disk write committed).
fn capture_recovery_versions_on(st: &WriteState, items: &[(&str, &str)], reason: &str) {
    if items.is_empty() {
        return;
    }
    let Some(db) = st.workspace_db.read().clone() else {
        return;
    };
    let now = now_ms();
    let session = st.session.upgrade();
    // In-window autosaves skip the WorkspaceDb write transaction entirely;
    // the in-memory pending set lets flush_recovery_snapshots still record
    // the latest bytes once the 5-minute window opens.
    let selected: Vec<(&str, &str)> = if let Some(session) = session.as_ref() {
        items
            .iter()
            .copied()
            .filter(|(path, _)| !session.recovery_in_window(path, now))
            .collect()
    } else {
        items.to_vec()
    };
    if selected.is_empty() {
        return;
    }
    match db.capture_versions_batch(&selected, reason, now, false) {
        Ok(outcomes) => {
            if let Some(session) = session.as_ref() {
                for ((path, _), outcome) in selected.iter().zip(outcomes) {
                    session.note_recovery_outcome(path, now, outcome.is_some());
                }
            }
        }
        Err(error) => eprintln!("[recovery] failed to capture batch: {error}"),
    }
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
        let suffix = abs
            .strip_prefix(ancestor)
            .map_err(|_| AppError::Validation("path is outside the current vault".to_string()))?;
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
        mut req: CommitRequest,
        prepare: F,
    ) -> AppResult<CommitOutcome>
    where
        F: FnOnce(Option<&[u8]>) -> AppResult<String>,
    {
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        let (canonical_abs, relative_path) = match req.pre_resolved.take() {
            Some((abs, relative)) => (abs, relative),
            None => {
                let canonical_abs = canonical_write_path(&req.abs, &self.canonical_vault_path)?;
                let relative_path =
                    relative_from_canonical(&canonical_abs, &self.canonical_vault_path)?;
                (canonical_abs, relative_path)
            }
        };

        let _guard = lock.lock();

        // Single disk read shared by the CAS compare and `prepare`.
        let existing = read_existing(&canonical_abs, req.error_noun)?;
        let disk_rev = existing.as_deref().map(compute_md5);
        cas_check(disk_rev, &req.expected, req.force, &relative_path)?;

        // Shape guard + serialization on the same bytes the CAS just read.
        let content = prepare(existing.as_deref())?;

        // Self-write markers BEFORE disk (ADR-063): missing parent folders
        // the atomic write will create, then the file itself.
        let missing_parents = missing_parent_dirs(&canonical_abs);
        if !missing_parents.is_empty() {
            register_self_writes(self, &missing_parents);
        }
        register_self_writes(self, std::slice::from_ref(&canonical_abs));
        if let Err(e) = atomic_write_file(&canonical_abs, &content) {
            rollback_self_write(self, &canonical_abs);
            for dir in &missing_parents {
                rollback_self_write(self, dir);
            }
            return Err(AppError::Io(format!(
                "failed to write {}: {e}",
                req.error_noun
            )));
        }

        let rev = compute_md5(content.as_bytes());
        let write = PreparedWrite {
            abs: canonical_abs,
            relative_path,
            content,
            rev: rev.clone(),
            index: req.index,
            touch_timestamps: req.touch_timestamps,
            cache_body: req.cache_body,
        };
        self.commit_tail(std::slice::from_ref(&write), req.recovery_reason);

        Ok(CommitOutcome {
            rev,
            relative_path: write.relative_path,
            content: write.content,
        })
    }

    /// Write every `Apply` target of an already-prepared batch, keeping the
    /// written/position bookkeeping. On an I/O error it restores the files this
    /// batch already wrote, rolls back the remaining markers, and returns the
    /// failure with the rollback status.
    fn write_batch_files(
        &self,
        targets: &mut [BatchTarget],
    ) -> AppResult<(Vec<usize>, Vec<PreparedWrite>)> {
        let mut written: Vec<WrittenFile> = Vec::new();
        let mut writes: Vec<PreparedWrite> = Vec::new();
        let mut positions: Vec<usize> = Vec::new();
        for position in 0..targets.len() {
            let Some(action) = targets[position].action.take() else {
                continue;
            };
            let PrepareOutcome::Apply(content) = action else {
                continue;
            };
            if let Err(error) = atomic_write_file(&targets[position].abs, &content) {
                let rollback_failures = rollback_written_files(self, &written);
                rollback_pending_markers(self, &targets[position..]);
                let detail = if rollback_failures.is_empty() {
                    "batch rolled back".to_string()
                } else {
                    format!("rollback incomplete: {}", rollback_failures.join("; "))
                };
                return Err(AppError::Io(format!(
                    "failed to write {} {}: {error} ({detail})",
                    targets[position].request.error_noun, targets[position].relative_path
                )));
            }
            written.push(WrittenFile {
                abs: targets[position].abs.clone(),
                previous: targets[position].existing.take(),
            });
            positions.push(targets[position].position);
            let rev = compute_md5(content.as_bytes());
            writes.push(PreparedWrite {
                abs: targets[position].abs.clone(),
                relative_path: targets[position].relative_path.clone(),
                content,
                rev,
                index: IndexPolicy::Note,
                touch_timestamps: true,
                cache_body: true,
            });
        }
        Ok((positions, writes))
    }

    /// The one commit tail: vault index, `VaultDb`, search, recovery, body
    /// cache and Base-session notification for a set of already-written files.
    /// The body lives in [`tail`]; this stays the lane's method surface.
    fn commit_tail(&self, writes: &[PreparedWrite], recovery_reason: Option<&str>) {
        run_commit_tail(self, writes, recovery_reason);
    }
}
