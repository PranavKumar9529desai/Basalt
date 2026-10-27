//! Vault session container (ADR-065).
//!
//! Bundles all resources strictly scoped to an active vault behind fine-grained
//! inner locks and managed via Atomic Pointer Swap (RCU) on `AppState`.

use basalt_search::SearchState;
use basalt_types::GenerationToken;
use basalt_vault::{watcher::VaultWatcher, Vault};
use parking_lot::{Mutex, RwLock};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct GraphSnapshotRevision {
    pub vault: basalt_vault::VaultGraphRevision,
    pub tree_revision: u64,
}

/// Maximum aggregate memory capacity for in-memory note bodies (64 MB).
pub const BODY_CACHE_MAX_BYTES: u64 = 64 * 1024 * 1024;
/// Maximum note size admitted into memory cache (512 KB). Larger files bypass cache to prevent eviction thrashing.
pub const BODY_CACHE_MAX_NOTE_BYTES: usize = 512 * 1024;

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
    pub unlinked_search_seq: std::sync::atomic::AtomicU64,
    pub graph_tree_revision: std::sync::atomic::AtomicU64,
    graph_snapshot_cache: Mutex<Option<(GraphSnapshotRevision, Vec<u8>)>>,
    pub(crate) graph_snapshot_build: Mutex<()>,
    /// High-performance in-memory text cache for fast note open and tab switching (<15µs).
    pub(crate) body_cache: moka::sync::Cache<String, Arc<str>>,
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
            unlinked_search_seq: std::sync::atomic::AtomicU64::new(0),
            graph_tree_revision: std::sync::atomic::AtomicU64::new(0),
            graph_snapshot_cache: Mutex::new(None),
            graph_snapshot_build: Mutex::new(()),
            body_cache: moka::sync::Cache::builder()
                .max_capacity(BODY_CACHE_MAX_BYTES)
                .weigher(|_key, val: &Arc<str>| val.len().min(u32::MAX as usize) as u32)
                .build(),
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
    #[inline]
    pub fn next_unlinked_search_seq(&self) -> u64 {
        self.unlinked_search_seq.fetch_add(1, Ordering::Relaxed) + 1
    }

    #[inline]
    pub fn is_unlinked_search_superseded(&self, seq: u64) -> bool {
        self.unlinked_search_seq.load(Ordering::Relaxed) > seq
    }
    #[inline]
    pub(crate) fn get_cached_note(&self, path: &str) -> Option<String> {
        self.body_cache.get(path).map(|c| (*c).to_string())
    }

    #[inline]
    pub(crate) fn cache_note(&self, path: String, content: &str) {
        if content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
            self.body_cache.insert(path, Arc::from(content));
        } else {
            self.body_cache.invalidate(&path);
        }
    }

    #[inline]
    pub(crate) fn invalidate_cached_note(&self, path: &str) {
        self.body_cache.invalidate(path);
    }
    pub(crate) fn cached_graph_snapshot(&self, revision: GraphSnapshotRevision) -> Option<Vec<u8>> {
        let cache = self.graph_snapshot_cache.lock();
        let (cached_revision, bytes) = cache.as_ref()?;
        (*cached_revision == revision).then(|| bytes.clone())
    }

    pub(crate) fn cache_graph_snapshot(&self, revision: GraphSnapshotRevision, bytes: Vec<u8>) {
        *self.graph_snapshot_cache.lock() = Some((revision, bytes));
    }
    pub(crate) fn current_cached_graph_snapshot(&self) -> Option<Vec<u8>> {
        let vault = self.vault.read();
        let revision = self.graph_snapshot_revision(&vault);
        self.cached_graph_snapshot(revision)
    }

    pub(crate) fn graph_snapshot_revision(&self, vault: &Vault) -> GraphSnapshotRevision {
        GraphSnapshotRevision {
            vault: vault.graph_revision(),
            tree_revision: self.graph_tree_revision(),
        }
    }

    pub(crate) fn cached_tree(
        &self,
        cache: &Mutex<Option<crate::app_state::CachedTree>>,
        vault: &Vault,
    ) -> Option<(u64, Vec<u8>)> {
        let guard = cache.lock();
        let (vault_path, bytes, source_revision) = guard.as_ref()?.get(&self.token)?;
        if vault_path != self.path.to_string_lossy().as_ref()
            || vault.graph_revision() != *source_revision
        {
            return None;
        }
        Some((self.graph_tree_revision(), bytes.clone()))
    }

    pub(crate) fn graph_tree_revision(&self) -> u64 {
        self.graph_tree_revision.load(Ordering::Acquire)
    }

    pub(crate) fn bump_graph_tree_revision(&self) {
        self.graph_tree_revision.fetch_add(1, Ordering::AcqRel);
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
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graph_snapshot_cache_only_serves_matching_revision() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let vault = Vault::new();
        let revision = session.graph_snapshot_revision(&vault);

        session.cache_graph_snapshot(revision, vec![1, 2, 3]);

        assert_eq!(session.cached_graph_snapshot(revision), Some(vec![1, 2, 3]));
        session.bump_graph_tree_revision();
        assert_eq!(
            session.cached_graph_snapshot(session.graph_snapshot_revision(&vault)),
            None
        );
        session.cache_graph_snapshot(revision, vec![4]);
        let mut changed_vault = vault;
        changed_vault.add_note("note.md", "# tag");
        assert_eq!(
            session.cached_graph_snapshot(session.graph_snapshot_revision(&changed_vault)),
            None
        );
    }
}
