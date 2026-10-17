use std::sync::Arc;

use crate::core::app_state::CachedTree;
use crate::core::session::VaultSession;
use crate::error::{AppError, AppResult};

/// Build or serve the pre-encoded graph snapshot binary for the given vault session.
///
/// Follows ADR-072:
/// 1. Fast-path check: returns cached binary if snapshot revision matches, avoiding mutex contention.
/// 2. Single-flight builder: acquires `graph_snapshot_build` only on a cache miss.
/// 3. Double-checked locking: re-checks cache inside the mutex before computing.
/// 4. Minimal lock hold: drops `session.vault` read lock before invoking `encode_graph_snapshot_binary`.
pub async fn get_graph_impl(
    session: Arc<VaultSession>,
    tree_cache: Arc<parking_lot::Mutex<Option<CachedTree>>>,
) -> AppResult<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || {
        if session.token.is_stale() {
            return Err(AppError::Other("vault changed while loading graph".into()));
        }

        // Fast-path: return cached binary without waiting on build lock
        if let Some(bytes) = check_cached_snapshot(&session) {
            return Ok(bytes);
        }

        // Single-flight lock per session
        let _build = session.graph_snapshot_build.lock();

        // Re-check under lock in case another worker already populated the cache
        if let Some(bytes) = check_cached_snapshot(&session) {
            return Ok(bytes);
        }

        let tree = session.cached_tree_for_session(&tree_cache);
        let (snapshot, revision) = {
            let vault = session.vault.read();
            let revision = session.graph_snapshot_revision(&vault);
            let flat_tree = tree
                .filter(|(tree_revision, _)| *tree_revision == revision.tree_revision)
                .and_then(|(_, bytes)| basalt_vault::decode_flat_tree_binary(&bytes))
                .unwrap_or_else(|| basalt_vault::build_flat_tree(&vault, &session.path));
            let snapshot = basalt_vault::build_graph_snapshot(&vault, &session.path, &flat_tree)?;
            (snapshot, revision)
        };

        // Release vault read lock before encoding snapshot to unblock concurrent writers
        let bytes = basalt_vault::encode_graph_snapshot_binary(&snapshot)?;
        if !session.token.is_stale()
            && session.graph_snapshot_revision(&session.vault.read()) == revision
        {
            session.cache_graph_snapshot(revision, bytes.clone());
        }

        Ok(bytes)
    })
    .await
    .map_err(|e| AppError::Other(format!("graph snapshot task failed: {e}")))?
}

#[inline]
fn check_cached_snapshot(session: &VaultSession) -> Option<Vec<u8>> {
    let vault = session.vault.read();
    let revision = session.graph_snapshot_revision(&vault);
    session.cached_graph_snapshot(revision)
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::GenerationSource;
    use std::path::PathBuf;

    #[test]
    fn get_graph_impl_caches_snapshot_and_serves_repeat_calls() {
        tauri::async_runtime::block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let token = GenerationSource::new(0).token();
            let session = Arc::new(VaultSession::new(PathBuf::from(dir.path()), token));
            session
                .vault
                .write()
                .add_note("alpha.md", "# alpha\n[[beta]]");
            session.vault.write().add_note("beta.md", "# beta");
            let tree_cache = Arc::new(parking_lot::Mutex::new(None));

            let first = get_graph_impl(session.clone(), tree_cache.clone())
                .await
                .expect("first get_graph_impl");
            assert!(!first.is_empty());

            // Second call hits fast-path cache
            let second = get_graph_impl(session.clone(), tree_cache.clone())
                .await
                .expect("second get_graph_impl");
            assert_eq!(first, second);
        });
    }

    #[test]
    fn get_graph_impl_rejects_stale_session_token() {
        tauri::async_runtime::block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let source = GenerationSource::new(0);
            let token = source.token();
            let session = Arc::new(VaultSession::new(PathBuf::from(dir.path()), token));
            let tree_cache = Arc::new(parking_lot::Mutex::new(None));

            // Bump generation to make session token stale
            source.bump();

            let result = get_graph_impl(session, tree_cache).await;
            assert!(result.is_err());
        });
    }
}
