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
    index_upsert_batch_on, register_self_write_on, register_self_writes_on, rollback_self_write_on,
    ExpectedRev, IndexedNote, WriteState,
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
    pub(crate) fn new(
        abs: PathBuf,
        expected: ExpectedRev,
        force: bool,
        index: IndexPolicy,
    ) -> Self {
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

/// One file in a [`WriteState::commit_batch`] transaction. `Blind` is the
/// default expectation: bulk writers that scanned disk a moment ago have no
/// per-file baseline, while callers holding one set it with [`Self::expected`].
// The batch surface lands ahead of its callers (T7–T10 of #542 migrate the
// command write loops onto it); only the contract tests drive it today.
#[allow(dead_code)]
pub(crate) struct BatchCommitRequest {
    /// Adapter-resolved absolute path (shape rules already validated).
    pub abs: PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    /// Noun for IO error messages (`failed to write {noun} {path}: …`).
    pub error_noun: &'static str,
}

#[allow(dead_code)]
impl BatchCommitRequest {
    pub(crate) fn new(abs: PathBuf) -> Self {
        Self {
            abs,
            expected: ExpectedRev::Blind,
            force: false,
            error_noun: "file",
        }
    }

    pub(crate) fn expected(mut self, expected: ExpectedRev) -> Self {
        self.expected = expected;
        self
    }

    pub(crate) fn force(mut self, force: bool) -> Self {
        self.force = force;
        self
    }

    pub(crate) fn noun(mut self, noun: &'static str) -> Self {
        self.error_noun = noun;
        self
    }
}

/// Batch-wide flags. Defaults are the common bulk content commit.
#[allow(dead_code)]
#[derive(Default)]
pub(crate) struct BatchCommitOptions {
    /// Recovery capture reason, or `None` to skip capture. When set, every
    /// applied file is captured in one `WorkspaceDb` transaction.
    pub recovery_reason: Option<&'static str>,
}

#[allow(dead_code)]
impl BatchCommitOptions {
    pub(crate) fn recovery(reason: &'static str) -> Self {
        Self {
            recovery_reason: Some(reason),
        }
    }
}

/// What `prepare` decided for one batch file.
#[allow(dead_code)]
pub(crate) enum PrepareOutcome {
    /// Persist the given content.
    Apply(String),
    /// Leave this file untouched; the rest of the batch still commits.
    Skip,
}

/// Per-request batch result, in request order. `Skipped` carries the
/// vault-relative path so callers can report it without re-resolving.
#[allow(dead_code)]
#[derive(Debug)]
pub(crate) enum BatchCommitItem {
    Applied(CommitOutcome),
    Skipped { relative_path: String },
}

/// One committed file handed to the shared commit tail.
struct PreparedWrite {
    abs: PathBuf,
    relative_path: String,
    content: String,
    index: IndexPolicy,
    touch_timestamps: bool,
    cache_body: bool,
}

/// One resolved batch target, kept in sorted canonical order while the locks
/// are held.
#[allow(dead_code)]
struct BatchTarget {
    /// Position in the caller's request vector, for in-order outcomes.
    position: usize,
    request: BatchCommitRequest,
    abs: PathBuf,
    relative_path: String,
    /// The lane's single read of the pre-batch bytes.
    existing: Option<Vec<u8>>,
    action: Option<PrepareOutcome>,
    /// Folders the atomic write will create (registered as self-writes).
    missing_parents: Vec<PathBuf>,
}

/// One stat pass per written file, shared by the vault timestamps and the db row.
struct FileStat {
    timestamps: (Option<u64>, Option<u64>),
    stamp: Option<basalt_vault::indexer::FileStamp>,
}

/// A file already written by this batch, with the bytes to restore.
#[allow(dead_code)]
struct WrittenFile {
    abs: PathBuf,
    previous: Option<Vec<u8>>,
}

/// Atomically write raw bytes to disk: temp file in the same directory, then
/// rename over the target. Kept byte-typed so a rollback can restore exact
/// pre-batch bytes even when the old file was not valid UTF-8.
pub(crate) fn atomic_write_bytes(path: &Path, content: &[u8]) -> std::io::Result<()> {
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
pub(crate) fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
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

/// Batch recovery capture for writers holding owned state handles: one
/// `WorkspaceDb` write transaction for every applied file. Non-leaf paths are
/// skipped inside; failure is logged, never fatal (the disk write committed).
fn capture_recovery_versions_on(
    workspace_db: &parking_lot::RwLock<Option<crate::core::workspace::WorkspaceDb>>,
    items: &[(&str, &str)],
    reason: &str,
) {
    if items.is_empty() {
        return;
    }
    let Some(db) = workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.capture_versions_batch(items, reason, now_ms(), false) {
        eprintln!("[recovery] failed to capture batch: {error}");
    }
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

/// Restore every file this batch already wrote, newest first. The rollback
/// write is app-originated too, so its self-write marker is re-registered
/// before touching disk. Returns one message per file that could not be
/// restored (the caller reports them; nothing else can be done).
#[allow(dead_code)]
fn rollback_written_files(
    written: &[WrittenFile],
    self_writes: &Arc<Mutex<std::collections::HashSet<PathBuf>>>,
) -> Vec<String> {
    let mut failures = Vec::new();
    for file in written.iter().rev() {
        register_self_write_on(self_writes, &file.abs);
        let result = match &file.previous {
            Some(bytes) => atomic_write_bytes(&file.abs, bytes),
            None => match std::fs::remove_file(&file.abs) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                other => other,
            },
        };
        if let Err(error) = result {
            failures.push(format!("{}: {error}", file.abs.display()));
        }
    }
    failures
}

/// Drop the markers of the failed and not-yet-written targets. A parent
/// folder that an earlier write already created keeps its marker: the
/// watcher still has a pending event to consume for it.
#[allow(dead_code)]
fn rollback_pending_markers(
    pending: &[BatchTarget],
    self_writes: &Arc<Mutex<std::collections::HashSet<PathBuf>>>,
) {
    for target in pending {
        rollback_self_write_on(self_writes, &target.abs);
        for dir in &target.missing_parents {
            if !dir.exists() {
                rollback_self_write_on(self_writes, dir);
            }
        }
    }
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
        let existing = read_existing(&canonical_abs, req.error_noun)?;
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

        let write = PreparedWrite {
            abs: canonical_abs,
            relative_path,
            content,
            index: req.index,
            touch_timestamps: req.touch_timestamps,
            cache_body: req.cache_body,
        };
        self.commit_tail(std::slice::from_ref(&write), req.recovery_reason);

        Ok(CommitOutcome {
            rev: compute_md5(write.content.as_bytes()),
            relative_path: write.relative_path,
            content: write.content,
        })
    }

    /// Commit an all-or-nothing multi-file content batch: no rename, move or
    /// delete, only in-place bytes.
    ///
    /// Targets are canonicalized and sorted by canonical path, so every
    /// concurrent batch acquires the shared per-path locks in the same order
    /// (deadlock freedom) and holds them for the whole transaction. Each file
    /// is read once, CAS-checked against its [`BatchCommitRequest::expected`]
    /// and handed to `prepare` (called in sorted order); any CAS conflict or
    /// `prepare` error aborts the batch before a single byte is written.
    ///
    /// `prepare` returns [`PrepareOutcome::Apply`] to write, or
    /// [`PrepareOutcome::Skip`] to leave that file untouched while the rest
    /// still commits. On an I/O error every already-written file is restored
    /// to its pre-batch bytes (or removed when the batch created it) and the
    /// remaining self-write markers are rolled back before the error returns.
    #[allow(dead_code)]
    pub(crate) fn commit_batch<F>(
        &self,
        requests: Vec<BatchCommitRequest>,
        options: BatchCommitOptions,
        mut prepare: F,
    ) -> AppResult<Vec<BatchCommitItem>>
    where
        F: FnMut(&BatchCommitRequest, Option<&[u8]>) -> AppResult<PrepareOutcome>,
    {
        if requests.is_empty() {
            return Ok(Vec::new());
        }
        let count = requests.len();
        let vault_root = canonical_vault_root(&self.vault_path);
        let mut targets = Vec::with_capacity(count);
        for (position, request) in requests.into_iter().enumerate() {
            let abs = canonical_write_path(&request.abs, &vault_root)?;
            let relative_path = relative_from_canonical(&abs, &vault_root)?;
            targets.push(BatchTarget {
                position,
                request,
                abs,
                relative_path,
                existing: None,
                action: None,
                missing_parents: Vec::new(),
            });
        }
        targets.sort_by(|a, b| a.abs.cmp(&b.abs));
        if let Some(pair) = targets.windows(2).find(|pair| pair[0].abs == pair[1].abs) {
            return Err(AppError::Validation(format!(
                "duplicate path in write batch: {}",
                pair[0].relative_path
            )));
        }

        // One global lock order: sorted canonical path, every lock held for
        // the whole transaction.
        let session = self.session.upgrade().ok_or(AppError::NoVault)?;
        let locks: Vec<Arc<Mutex<()>>> = targets
            .iter()
            .map(|target| session.note_write_lock(&target.abs))
            .collect();
        let _guards: Vec<parking_lot::MutexGuard<'_, ()>> =
            locks.iter().map(|lock| lock.lock()).collect();

        // Read once, CAS, prepare: all decisions before the first disk write.
        for target in &mut targets {
            let existing = read_existing(&target.abs, target.request.error_noun)?;
            let disk_rev = existing.as_deref().map(compute_md5);
            cas_check(
                disk_rev,
                &target.request.expected,
                target.request.force,
                &target.relative_path,
            )?;
            target.action = Some(prepare(&target.request, existing.as_deref())?);
            target.existing = existing;
        }

        // The session may have been swapped between snapshot and write; never
        // land bytes in the previous vault.
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        for target in &mut targets {
            if matches!(target.action, Some(PrepareOutcome::Apply(_))) {
                target.missing_parents = missing_parent_dirs(&target.abs);
                if !target.missing_parents.is_empty() {
                    register_self_writes_on(&self.self_writes, &target.missing_parents);
                }
                register_self_writes_on(&self.self_writes, std::slice::from_ref(&target.abs));
            }
        }

        let mut actions: Vec<Option<PrepareOutcome>> = targets
            .iter_mut()
            .map(|target| target.action.take())
            .collect();
        let mut written: Vec<WrittenFile> = Vec::new();
        let mut writes: Vec<PreparedWrite> = Vec::new();
        let mut positions: Vec<usize> = Vec::new();
        for position in 0..targets.len() {
            let Some(action) = actions[position].take() else {
                continue;
            };
            let PrepareOutcome::Apply(content) = action else {
                continue;
            };
            if let Err(error) = atomic_write_file(&targets[position].abs, &content) {
                let rollback_failures = rollback_written_files(&written, &self.self_writes);
                rollback_pending_markers(&targets[position..], &self.self_writes);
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
            writes.push(PreparedWrite {
                abs: targets[position].abs.clone(),
                relative_path: targets[position].relative_path.clone(),
                content,
                index: IndexPolicy::Note,
                touch_timestamps: true,
                cache_body: true,
            });
        }

        self.commit_tail(&writes, options.recovery_reason);

        let mut items: Vec<Option<BatchCommitItem>> = (0..count).map(|_| None).collect();
        for (position, write) in positions.into_iter().zip(writes) {
            items[position] = Some(BatchCommitItem::Applied(CommitOutcome {
                rev: compute_md5(write.content.as_bytes()),
                relative_path: write.relative_path,
                content: write.content,
            }));
        }
        for target in targets {
            if items[target.position].is_none() {
                items[target.position] = Some(BatchCommitItem::Skipped {
                    relative_path: target.relative_path,
                });
            }
        }
        Ok(items.into_iter().flatten().collect())
    }

    /// The one commit tail: vault index, `VaultDb`, search, recovery, body
    /// cache and Base-session notification for a set of already-written files.
    /// Post-disk failures are logged inside their layer, never propagated: the
    /// bytes are committed and the caller must not see an error.
    fn commit_tail(&self, writes: &[PreparedWrite], recovery_reason: Option<&str>) {
        if writes.is_empty() {
            return;
        }
        let vault_root = canonical_vault_root(&self.vault_path);
        // One stat per file, shared by the vault timestamps and the db row.
        let stats: Vec<FileStat> = writes
            .iter()
            .map(|write| FileStat {
                timestamps: basalt_vault::tree::path_timestamps(&write.abs),
                stamp: basalt_vault::indexer::file_stamp(&write.abs),
            })
            .collect();

        // (a) one vault write lock for every note/asset update, (b) one
        // VaultDb transaction for every note row + its file stamp.
        let mut note_rows: Vec<(usize, basalt_types::FileMetadata)> = Vec::new();
        {
            let mut vault = self.vault.write();
            for (index, write) in writes.iter().enumerate() {
                match write.index {
                    IndexPolicy::Note => {
                        vault.add_note(&write.relative_path, &write.content);
                        if write.touch_timestamps {
                            let (mtime, ctime) = stats[index].timestamps;
                            vault.set_timestamps(&write.relative_path, mtime, ctime);
                        }
                    }
                    IndexPolicy::AssetOnly => {
                        if let Some(info) = basalt_vault::build_asset_info(&write.abs, &vault_root)
                        {
                            vault.upsert_asset(info);
                        }
                    }
                }
            }
            for (index, write) in writes.iter().enumerate() {
                if write.index == IndexPolicy::Note {
                    if let Some(meta) = vault.metadata(&write.relative_path) {
                        note_rows.push((index, meta.clone()));
                    }
                }
            }
            if !note_rows.is_empty() {
                if let Some(db) = crate::core::write_choke::resolve_or_open_vault_db(
                    &self.vault_db,
                    &self.vault_path,
                ) {
                    let upserts: Vec<_> = note_rows
                        .iter()
                        .map(|(index, meta)| {
                            let write = &writes[*index];
                            let (mtime, ctime) = stats[*index].timestamps;
                            (
                                write.relative_path.as_str(),
                                mtime.unwrap_or(0),
                                ctime,
                                stats[*index].stamp,
                                meta,
                            )
                        })
                        .collect();
                    if let Err(error) = db.apply_batch_changes_with_ctimes_and_stamps(
                        &upserts,
                        &[],
                        Some(vault.frontmatter_pool()),
                    ) {
                        eprintln!("[vault-db] batch note save failed: {error}");
                    }
                }
            }
        }
        // Asset stamp rows stay single-row transactions: batches are
        // note-shaped content commits.
        for write in writes {
            if write.index == IndexPolicy::AssetOnly {
                self.sync_stamp_only(&write.relative_path, &write.abs);
            }
        }

        // (c) one search write lock for the batch, tags reused from the fresh
        // FileMetadata (never a second metadata parse), one flush check.
        let tags: Vec<String> = note_rows
            .iter()
            .map(|(_, meta)| meta.tags.join(" "))
            .collect();
        let indexed: Vec<IndexedNote<'_>> = note_rows
            .iter()
            .zip(&tags)
            .map(|((index, _), tags)| IndexedNote {
                path: &writes[*index].relative_path,
                content: &writes[*index].content,
                tags,
            })
            .collect();
        if !indexed.is_empty() {
            index_upsert_batch_on(&self.search, &indexed);
        }

        // (d) one recovery transaction for every applied text leaf.
        if let Some(reason) = recovery_reason {
            let items: Vec<(&str, &str)> = writes
                .iter()
                .map(|write| (write.relative_path.as_str(), write.content.as_str()))
                .collect();
            capture_recovery_versions_on(&self.workspace_db, &items, reason);
        }

        // (e) body cache stays coherent for every note-shaped write, then one
        // revision bump for the whole commit.
        for write in writes {
            if !write.cache_body || write.index != IndexPolicy::Note {
                continue;
            }
            if write.content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
                self.body_cache.insert(
                    write.relative_path.clone(),
                    Arc::from(write.content.as_str()),
                );
            } else {
                self.body_cache.invalidate(&write.relative_path);
            }
        }
        self.body_revision.fetch_add(1, Ordering::AcqRel);

        // (f) lazy O(K) Base-session delta: queue the changed paths, do zero
        // query work while writing.
        let changed: Vec<String> = writes
            .iter()
            .filter(|write| write.index == IndexPolicy::Note)
            .map(|write| write.relative_path.clone())
            .collect();
        if !changed.is_empty() {
            (self.notify_base_paths)(&changed);
        }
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
mod batch_tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;

    fn apply(_req: &BatchCommitRequest, _existing: Option<&[u8]>) -> AppResult<PrepareOutcome> {
        Ok(PrepareOutcome::Apply("rewritten\n".to_string()))
    }

    fn stamps_for(
        state: &crate::app_state::AppState,
        root: &Path,
    ) -> std::collections::HashMap<String, basalt_vault::indexer::FileStamp> {
        let session = state.session().unwrap();
        crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, root)
            .expect("vault db opens")
            .get_all_stamps()
            .unwrap()
    }

    /// Locks/reads follow one global canonical order regardless of request
    /// order, and one file may appear only once per batch.
    #[test]
    fn batch_targets_are_sorted_and_duplicates_rejected() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let seen = Arc::new(Mutex::new(Vec::new()));
        let order = Arc::clone(&seen);

        st.commit_batch(
            vec![
                BatchCommitRequest::new(root.join("z.md")),
                BatchCommitRequest::new(root.join("a.md")),
            ],
            BatchCommitOptions::default(),
            move |req, _existing| {
                order
                    .lock()
                    .push(req.abs.file_name().unwrap().to_string_lossy().to_string());
                Ok(PrepareOutcome::Apply("x\n".to_string()))
            },
        )
        .unwrap();

        assert_eq!(
            *seen.lock(),
            vec!["a.md".to_string(), "z.md".to_string()],
            "prepare (and therefore the locks) runs in sorted canonical order"
        );
        let duplicate = st.commit_batch(
            vec![
                BatchCommitRequest::new(root.join("a.md")),
                BatchCommitRequest::new(root.join(".").join("a.md")),
            ],
            BatchCommitOptions::default(),
            apply,
        );
        assert!(matches!(duplicate, Err(AppError::Validation(_))));
    }

    /// `Apply` writes, `Skip` leaves disk and derived state alone, `Err`
    /// aborts the whole batch before any write.
    #[test]
    fn batch_prepare_apply_skip_and_err_semantics() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let keep = root.join("keep.md");
        std::fs::write(&keep, "keep me").unwrap();

        let items = st
            .commit_batch(
                vec![
                    BatchCommitRequest::new(root.join("apply.md")),
                    BatchCommitRequest::new(keep.clone()),
                ],
                BatchCommitOptions::default(),
                |req, _existing| {
                    if req.abs.ends_with("keep.md") {
                        Ok(PrepareOutcome::Skip)
                    } else {
                        Ok(PrepareOutcome::Apply("applied\n".to_string()))
                    }
                },
            )
            .unwrap();
        assert!(matches!(items[0], BatchCommitItem::Applied(_)));
        assert!(matches!(items[1], BatchCommitItem::Skipped { .. }));
        assert_eq!(
            std::fs::read_to_string(root.join("apply.md")).unwrap(),
            "applied\n"
        );
        assert_eq!(std::fs::read_to_string(&keep).unwrap(), "keep me");

        let rev_before = session.body_revision();
        st.self_writes.lock().clear();
        let aborted = st.commit_batch(
            vec![
                BatchCommitRequest::new(root.join("first.md")),
                BatchCommitRequest::new(root.join("second.md")),
            ],
            BatchCommitOptions::default(),
            |req, _existing| {
                if req.abs.ends_with("second.md") {
                    Err(AppError::Validation("refused".to_string()))
                } else {
                    Ok(PrepareOutcome::Apply("x".to_string()))
                }
            },
        );
        assert!(aborted.is_err());
        assert!(
            !root.join("first.md").exists(),
            "nothing written before prepare"
        );
        assert!(!root.join("second.md").exists());
        assert_eq!(session.body_revision(), rev_before);
        assert!(st.self_writes.lock().is_empty());
    }

    /// A stale revision on any file aborts the batch before disk and before
    /// every derived update.
    #[test]
    fn batch_cas_conflict_mutates_nothing() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let rev_before = session.body_revision();
        let b_before = std::fs::read(root.join("b.md")).unwrap();

        let err = st
            .commit_batch(
                vec![
                    BatchCommitRequest::new(root.join("new.md")),
                    BatchCommitRequest::new(root.join("b.md"))
                        .expected(ExpectedRev::Rev("deadbeef".to_string())),
                ],
                BatchCommitOptions::default(),
                apply,
            )
            .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!root.join("new.md").exists());
        assert_eq!(std::fs::read(root.join("b.md")).unwrap(), b_before);
        assert_eq!(session.body_revision(), rev_before);

        // A caller holding the exact baseline passes the strict rev check.
        let actual = compute_md5(&b_before);
        st.commit_batch(
            vec![BatchCommitRequest::new(root.join("b.md")).expected(ExpectedRev::Rev(actual))],
            BatchCommitOptions::default(),
            |_req, existing| {
                assert_eq!(existing, Some(&b_before[..]));
                Ok(PrepareOutcome::Apply("strict\n".to_string()))
            },
        )
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("b.md")).unwrap(),
            "strict\n"
        );
    }

    /// A stale session generation aborts the batch after prepare but before
    /// any self-write marker or disk byte.
    #[test]
    fn batch_commit_aborts_when_session_generation_is_stale() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        state.generation_source.bump();

        let err = st
            .commit_batch(
                vec![BatchCommitRequest::new(root.join("stale.md"))],
                BatchCommitOptions::default(),
                apply,
            )
            .expect_err("stale session must abort");
        assert!(matches!(err, AppError::Other(_)), "{err}");
        assert!(!root.join("stale.md").exists());
        assert!(st.self_writes.lock().is_empty());
    }

    /// Mid-batch I/O failure restores the already written file to its exact
    /// pre-batch bytes and leaves no markers for the failed target.
    #[cfg(unix)]
    #[test]
    fn batch_io_failure_rolls_back_written_files() {
        use std::os::unix::fs::PermissionsExt;
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let st = WriteState::from_session(&session);
        let ok = root.join("a-ok.md");
        std::fs::write(&ok, "original").unwrap();
        let ro_dir = root.join("z-ro");
        std::fs::create_dir_all(&ro_dir).unwrap();
        let fail = ro_dir.join("b.md");
        std::fs::write(&fail, "second-original").unwrap();
        st.self_writes.lock().clear();

        std::fs::set_permissions(&ro_dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = st.commit_batch(
            vec![
                BatchCommitRequest::new(fail.clone()),
                BatchCommitRequest::new(ok.clone()),
            ],
            BatchCommitOptions::default(),
            apply,
        );
        std::fs::set_permissions(&ro_dir, std::fs::Permissions::from_mode(0o755)).unwrap();

        assert!(result.is_err(), "read-only dir must fail the atomic write");
        assert_eq!(std::fs::read_to_string(&ok).unwrap(), "original");
        assert_eq!(std::fs::read_to_string(&fail).unwrap(), "second-original");
        let markers = st.self_writes.lock();
        assert!(
            markers.contains(&ok.canonicalize().unwrap()),
            "the rollback write keeps its marker registered"
        );
        assert!(!markers.contains(&fail.canonicalize().unwrap()));
    }

    /// One body-revision bump for the whole batch, cache refreshed per note,
    /// and only committed paths notify Base sessions.
    #[test]
    fn batch_commit_refreshes_cache_bumps_once_and_notifies_committed_paths() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let mut st = WriteState::from_session(&session);
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        st.notify_base_paths = Arc::new(move |paths: &[String]| {
            sink.lock().extend(paths.iter().cloned());
        });
        session
            .body_cache
            .insert("a.md".to_string(), Arc::from("stale"));
        session
            .body_cache
            .insert("big.md".to_string(), Arc::from("stale big"));
        let oversized = "x".repeat(BODY_CACHE_MAX_NOTE_BYTES + 1);
        let rev_before = session.body_revision();

        st.commit_batch(
            vec![
                BatchCommitRequest::new(root.join("a.md")),
                BatchCommitRequest::new(root.join("b.md")),
                BatchCommitRequest::new(root.join("big.md")),
            ],
            BatchCommitOptions::default(),
            |req, _existing| {
                if req.abs.ends_with("b.md") {
                    Ok(PrepareOutcome::Skip)
                } else if req.abs.ends_with("big.md") {
                    Ok(PrepareOutcome::Apply(oversized.clone()))
                } else {
                    Ok(PrepareOutcome::Apply("fresh a\n".to_string()))
                }
            },
        )
        .unwrap();

        assert_eq!(session.body_revision(), rev_before + 1);
        assert_eq!(
            session.get_cached_note("a.md").as_deref(),
            Some("fresh a\n")
        );
        assert_eq!(
            session.get_cached_note("big.md"),
            None,
            "oversized notes are invalidated, not pinned"
        );
        assert_eq!(*seen.lock(), vec!["a.md".to_string(), "big.md".to_string()]);
    }

    /// Batched derived passes: VaultDb note rows + stamps, one search update
    /// per note, and one recovery transaction.
    #[test]
    fn batch_commit_updates_vault_db_search_and_recovery() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let search =
            basalt_search::SearchState::open_fast(&root.join(".search-index"), &root, vec![])
                .unwrap();
        *session.search.write() = Some(search);
        session.install_workspace_db().unwrap();
        let st = WriteState::from_session(&session);

        st.commit_batch(
            vec![
                BatchCommitRequest::new(root.join("one.md")),
                BatchCommitRequest::new(root.join("two.md")),
            ],
            BatchCommitOptions::recovery(crate::commands::recovery::REASON_EDITED),
            |req, _existing| {
                let name = req.abs.file_stem().unwrap().to_string_lossy();
                Ok(PrepareOutcome::Apply(format!(
                    "---\ntags: [{name}]\n---\nuniquebatchtoken {name}\n"
                )))
            },
        )
        .unwrap();

        let stamps = stamps_for(&state, &root);
        let db = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
            .expect("db opens");
        for path in ["one.md", "two.md"] {
            assert!(db.get_note_metadata(path).unwrap().is_some(), "{path} row");
            assert_eq!(
                stamps.get(path),
                basalt_vault::indexer::file_stamp(&root.join(path)).as_ref(),
                "{path} stamp"
            );
        }
        {
            let guard = session.search.read();
            let search = guard.as_ref().unwrap();
            let hits = search.search_content_with_options(
                "uniquebatchtoken",
                10,
                basalt_types::SearchOptions::default(),
            );
            assert_eq!(hits.total_hits, 2, "both notes indexed in the same pass");
        }
        let workspace = session.current_workspace_db().unwrap();
        for path in ["one.md", "two.md"] {
            assert!(
                !workspace.list_recovery_versions(path).unwrap().is_empty(),
                "{path} captured in the batch recovery transaction"
            );
        }
    }

    /// Single-file `commit` runs the same tail: stamp row, cache refresh,
    /// one revision bump and the Base-session notification.
    #[test]
    fn single_commit_shares_the_batch_tail() {
        let (root, state) = temp_vault();
        let session = state.session().unwrap();
        let mut st = WriteState::from_session(&session);
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        st.notify_base_paths = Arc::new(move |paths: &[String]| {
            sink.lock().extend(paths.iter().cloned());
        });
        let abs = root.join("single.md");
        let lock = session.note_write_lock(&abs);
        let rev_before = session.body_revision();
        let mut req =
            CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note);
        req.cache_body = true;
        req.touch_timestamps = true;

        let outcome = st
            .commit(&lock, req, |existing| {
                assert!(existing.is_none());
                Ok("single\n".to_string())
            })
            .unwrap();

        assert_eq!(outcome.rev, compute_md5(b"single\n"));
        assert_eq!(session.body_revision(), rev_before + 1);
        assert_eq!(
            session.get_cached_note("single.md").as_deref(),
            Some("single\n")
        );
        assert_eq!(*seen.lock(), vec!["single.md".to_string()]);
        assert_eq!(
            stamps_for(&state, &root).get("single.md"),
            basalt_vault::indexer::file_stamp(&abs).as_ref()
        );
    }
}
