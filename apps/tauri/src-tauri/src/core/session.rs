//! Vault session container (ADR-065).
//!
//! Bundles all resources strictly scoped to an active vault behind fine-grained
//! inner locks and managed via Atomic Pointer Swap (RCU) on `AppState`.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use basalt_types::GenerationToken;
use basalt_search::SearchState;
use basalt_vault::{watcher::VaultWatcher, Vault};
use parking_lot::{Mutex, RwLock};

pub struct VaultSession {
    pub token: GenerationToken,
    pub path: PathBuf,
    pub vault: Arc<RwLock<Vault>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub watcher: RwLock<Option<VaultWatcher>>,
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub is_cancelled: Arc<AtomicBool>,
    pub indexing_source: basalt_types::GenerationSource,
    pub file_search_seq: std::sync::atomic::AtomicU64,
    pub content_search_seq: std::sync::atomic::AtomicU64,
}

impl VaultSession {
    pub fn new(path: PathBuf, token: GenerationToken) -> Self {
        Self {
            token,
            path,
            vault: Arc::new(RwLock::new(Vault::new())),
            search: Arc::new(RwLock::new(None)),
            watcher: RwLock::new(None),
            vault_db: Arc::new(RwLock::new(None)),
            workspace_db: Arc::new(RwLock::new(None)),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            is_cancelled: Arc::new(AtomicBool::new(false)),
            indexing_source: basalt_types::GenerationSource::new(0),
            file_search_seq: std::sync::atomic::AtomicU64::new(0),
            content_search_seq: std::sync::atomic::AtomicU64::new(0),
        }
    }

    #[inline]
    pub fn next_file_search_seq(&self) -> u64 {
        self.file_search_seq.fetch_add(1, Ordering::Relaxed) + 1
    }

    #[inline]
    pub fn is_file_search_superseded(&self, seq: u64) -> bool {
        self.file_search_seq.load(Ordering::Relaxed) > seq
    }

    #[inline]
    pub fn next_content_search_seq(&self) -> u64 {
        self.content_search_seq.fetch_add(1, Ordering::Relaxed) + 1
    }

    #[inline]
    pub fn is_content_search_superseded(&self, seq: u64) -> bool {
        self.content_search_seq.load(Ordering::Relaxed) > seq
    }


    /// Disarm watcher and flag the session as cancelled so background batches exit immediately.
    pub fn cancel(&self) {
        *self.watcher.write() = None;
        self.is_cancelled.store(true, Ordering::Relaxed);
    }

    /// Open and retain the workspace database for the session's vault path.
    pub fn install_workspace_db(&self) -> Result<(), crate::error::AppError> {
        let db = crate::workspace::open_workspace_db(&self.path.to_string_lossy())
            .map_err(|error| crate::error::AppError::Workspace(error.to_string()))?;
        *self.workspace_db.write() = Some(db);
        Ok(())
    }

    pub fn current_workspace_db(&self) -> Option<crate::workspace::WorkspaceDb> {
        self.workspace_db.read().clone()
    }

    pub fn clear_workspace_db(&self) {
        *self.workspace_db.write() = None;
    }
}
