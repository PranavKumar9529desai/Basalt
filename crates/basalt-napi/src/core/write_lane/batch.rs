//! The multi-file transaction surface: request/options types, target
//! planning and lock ordering, the read/CAS/prepare pass, and the rollback
//! bookkeeping for files a failed batch already wrote.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_vault::asset_index::compute_md5;
use parking_lot::Mutex;

use crate::core::write_choke::{
    register_self_writes_on, rollback_self_write_on, ExpectedRev, WriteState,
};
use crate::error::{AppError, AppResult};

use super::{
    atomic_write_bytes, canonical_vault_root, canonical_write_path, cas_check, missing_parent_dirs,
    read_existing, relative_from_canonical, CommitOutcome, PreparedWrite,
};

/// One file in a [`WriteState::commit_batch`] transaction. `Blind` is the
/// default expectation: bulk writers that scanned disk a moment ago have no
/// per-file baseline, while callers holding one set it with [`Self::expected`].
pub(crate) struct BatchCommitRequest {
    /// Adapter-resolved absolute path (shape rules already validated).
    pub abs: PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    /// Noun for IO error messages (`failed to write {noun} {path}: …`).
    pub error_noun: &'static str,
}

impl BatchCommitRequest {
    pub(crate) fn new(abs: PathBuf) -> Self {
        Self {
            abs,
            expected: ExpectedRev::Blind,
            force: false,
            error_noun: "file",
        }
    }

    pub(crate) fn noun(mut self, noun: &'static str) -> Self {
        self.error_noun = noun;
        self
    }
}

#[cfg(test)]
impl BatchCommitRequest {
    pub(crate) fn expected(mut self, expected: ExpectedRev) -> Self {
        self.expected = expected;
        self
    }
}

/// Batch-wide flags. Defaults are the common bulk content commit.
#[derive(Default)]
pub(crate) struct BatchCommitOptions {
    /// Recovery capture reason, or `None` to skip capture. When set, every
    /// applied file is captured in one `WorkspaceDb` transaction.
    pub recovery_reason: Option<&'static str>,
}

impl BatchCommitOptions {
    pub(crate) fn recovery(reason: &'static str) -> Self {
        Self {
            recovery_reason: Some(reason),
        }
    }
}

/// What `prepare` decided for one batch file.
pub(crate) enum PrepareOutcome {
    /// Persist the given content.
    Apply(String),
    /// Leave this file untouched; the rest of the batch still commits.
    Skip,
}

/// Per-request batch result, in request order.
#[derive(Debug)]
pub(crate) enum BatchCommitItem {
    Applied(CommitOutcome),
    Skipped,
}

/// One resolved batch target, kept in sorted canonical order while the locks
/// are held.
pub(super) struct BatchTarget {
    /// Position in the caller's request vector, for in-order outcomes.
    pub(super) position: usize,
    pub(super) request: BatchCommitRequest,
    pub(super) abs: PathBuf,
    pub(super) relative_path: String,
    /// The lane's single read of the pre-batch bytes.
    pub(super) existing: Option<Vec<u8>>,
    pub(super) action: Option<PrepareOutcome>,
    /// Folders the atomic write will create (registered as self-writes).
    pub(super) missing_parents: Vec<PathBuf>,
}

/// A file already written by this batch, with the bytes to restore.
pub(super) struct WrittenFile {
    pub(super) abs: PathBuf,
    pub(super) previous: Option<Vec<u8>>,
}

/// Canonicalize, sort and reject duplicate requests. The sorted order is the
/// one global lock order every concurrent batch follows.
pub(super) fn resolve_batch_targets(
    requests: Vec<BatchCommitRequest>,
    vault_root: &Path,
) -> AppResult<Vec<BatchTarget>> {
    let mut targets = Vec::with_capacity(requests.len());
    for (position, request) in requests.into_iter().enumerate() {
        let abs = canonical_write_path(&request.abs, vault_root)?;
        let relative_path = relative_from_canonical(&abs, vault_root)?;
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
    Ok(targets)
}

/// Read each file once, CAS-check it, then let `prepare` decide on those same
/// bytes. Every decision happens before the first disk write.
pub(super) fn read_cas_prepare<F>(targets: &mut [BatchTarget], prepare: &mut F) -> AppResult<()>
where
    F: FnMut(&BatchCommitRequest, Option<&[u8]>) -> AppResult<PrepareOutcome>,
{
    for target in targets {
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
    Ok(())
}

/// Register the self-write markers of every target that will be written:
/// missing parent folders first, then the file itself (ADR-063).
pub(super) fn register_batch_markers(
    self_writes: &Arc<Mutex<HashSet<PathBuf>>>,
    targets: &mut [BatchTarget],
) {
    for target in targets {
        if !matches!(target.action, Some(PrepareOutcome::Apply(_))) {
            continue;
        }
        target.missing_parents = missing_parent_dirs(&target.abs);
        if !target.missing_parents.is_empty() {
            register_self_writes_on(self_writes, &target.missing_parents);
        }
        register_self_writes_on(self_writes, std::slice::from_ref(&target.abs));
    }
}

/// Restore every file this batch already wrote, newest first. The rollback
/// write is app-originated too, so its self-write marker is re-registered
/// before touching disk. Returns one message per file that could not be
/// restored (the caller reports them; nothing else can be done).
pub(super) fn rollback_written_files(
    written: &[WrittenFile],
    self_writes: &Arc<Mutex<HashSet<PathBuf>>>,
) -> Vec<String> {
    let mut failures = Vec::new();
    for file in written.iter().rev() {
        register_self_writes_on(self_writes, std::slice::from_ref(&file.abs));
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
pub(super) fn rollback_pending_markers(
    pending: &[BatchTarget],
    self_writes: &Arc<Mutex<HashSet<PathBuf>>>,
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

/// Rebuild per-request outcomes in the caller's order: applied files by their
/// original position, every other request reported as skipped.
pub(super) fn assemble_batch_items(
    count: usize,
    positions: Vec<usize>,
    writes: Vec<PreparedWrite>,
    targets: Vec<BatchTarget>,
) -> Vec<BatchCommitItem> {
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
            items[target.position] = Some(BatchCommitItem::Skipped);
        }
    }
    items.into_iter().flatten().collect()
}

impl WriteState {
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
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        let count = requests.len();
        let vault_root = canonical_vault_root(&self.vault_path);
        let mut targets = resolve_batch_targets(requests, &vault_root)?;

        // One global lock order: sorted canonical path, every lock held for
        // the whole transaction.
        let session = self.session.upgrade().ok_or(AppError::NoVault)?;
        let locks: Vec<Arc<Mutex<()>>> = targets
            .iter()
            .map(|target| session.note_write_lock_canonical(target.abs.clone()))
            .collect();
        let _guards: Vec<parking_lot::MutexGuard<'_, ()>> =
            locks.iter().map(|lock| lock.lock()).collect();

        read_cas_prepare(&mut targets, &mut prepare)?;

        // The session may have been swapped between snapshot and write; never
        // land bytes in the previous vault.
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        register_batch_markers(&self.self_writes, &mut targets);
        let (positions, writes) = self.write_batch_files(&mut targets)?;
        self.commit_tail(&writes, options.recovery_reason);
        Ok(assemble_batch_items(count, positions, writes, targets))
    }
}
