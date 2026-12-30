//! Binary asset commits through the write lane: raw bytes take the same
//! atomic write, self-write suppression, `VaultDb` asset/stamp sync, revision
//! bumps and Base-session notification as text saves.

use std::path::PathBuf;
use std::sync::Arc;

use basalt_vault::asset_index::compute_md5;
use parking_lot::Mutex;

use crate::core::write_choke::{ExpectedRev, WriteState};
use crate::error::{AppError, AppResult};

use super::{
    atomic_write_bytes, canonical_write_path, cas_check, missing_parent_dirs, read_existing,
    register_self_writes, relative_from_canonical, rollback_self_write, IndexPolicy, PreparedWrite,
};

/// One binary asset commit request.
pub(crate) struct BinaryAssetRequest {
    pub abs: PathBuf,
    pub expected: ExpectedRev,
    pub force: bool,
    pub error_noun: &'static str,
}

impl BinaryAssetRequest {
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

    pub(crate) fn noun(mut self, noun: &'static str) -> Self {
        self.error_noun = noun;
        self
    }
}

/// One committed binary asset.
#[derive(Debug)]
pub(crate) struct BinaryAssetOutcome {
    pub relative_path: String,
}

impl WriteState {
    /// Commit raw binary bytes through the canonical write-lane tail. The
    /// disk write is atomic, self-write markers are registered before I/O and
    /// rolled back on failure, and the shared tail updates the vault asset
    /// index, `VaultDb` assets and stamp rows, revisions, and Base sessions.
    pub(crate) fn commit_asset_bytes(
        &self,
        lock: &Arc<Mutex<()>>,
        req: BinaryAssetRequest,
        bytes: &[u8],
    ) -> AppResult<BinaryAssetOutcome> {
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        let vault_root = &self.canonical_vault_path;
        let canonical_abs = canonical_write_path(&req.abs, vault_root)?;
        let relative_path = relative_from_canonical(&canonical_abs, vault_root)?;

        let _guard = lock.lock();
        let existing = read_existing(&canonical_abs, req.error_noun)?;
        let disk_rev = existing.as_deref().map(compute_md5);
        cas_check(disk_rev, &req.expected, req.force, &relative_path)?;
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        let missing_parents = missing_parent_dirs(&canonical_abs);
        if !missing_parents.is_empty() {
            register_self_writes(self, &missing_parents);
        }
        register_self_writes(self, std::slice::from_ref(&canonical_abs));
        if let Err(error) = atomic_write_bytes(&canonical_abs, bytes) {
            rollback_self_write(self, &canonical_abs);
            for dir in &missing_parents {
                rollback_self_write(self, dir);
            }
            return Err(AppError::Io(format!(
                "failed to write {}: {error}",
                req.error_noun
            )));
        }

        let rev = compute_md5(bytes);
        let write = PreparedWrite {
            abs: canonical_abs,
            relative_path: relative_path.clone(),
            content: String::new(),
            rev,
            index: IndexPolicy::AssetOnly,
            touch_timestamps: false,
            cache_body: false,
        };
        self.commit_tail(std::slice::from_ref(&write), None);
        Ok(BinaryAssetOutcome { relative_path })
    }
}
