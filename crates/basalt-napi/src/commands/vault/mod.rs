use std::path::Path;
use std::sync::Arc;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_vault::fast_scan_flat_tree;

/// Full rebuild: walk the vault, then hand the paths to the fused indexer
/// (parse once → NoteGraph + Tantivy), which owns the generation, the redb
/// persist and the progress events.
///
/// The generation is bumped HERE, first: any in-flight fused indexer or mtime
/// sync for this vault stops before the walk starts, so its completion tail
/// can no longer persist over this run (and this run's tail cannot overwrite
/// it either).
///
/// The walk runs on its own thread, never the command thread: the IPC handler
/// runs inline, so a synchronous 25k walk here would block every other core
/// call and freeze the renderer. Progress is emitted as events
/// (`vault://indexing-progress` / `vault://indexing-complete`) so the frontend
/// can drive its progress banner on a separate channel — the command layer
/// must never block the main thread to push UI progress, and the frontend
/// reads the same generation counter to know which run's progress it is
/// looking at. This is what makes a mid-reindex vault switch safe.
pub fn reindex_vault(state: &AppState) -> AppResult<()> {
    let session = state.session()?;
    let vault_path = session.path.to_string_lossy().to_string();
    let token = session.indexing_source.bump();
    let session_for_thread = Arc::clone(&session);

    std::thread::Builder::new()
        .name("reindex".into())
        .spawn(move || {
            let session = session_for_thread;
            if token.is_stale()
                || session
                    .is_cancelled
                    .load(std::sync::atomic::Ordering::Relaxed)
                || session.token.is_stale()
            {
                return;
            }
            let tree = fast_scan_flat_tree(Path::new(&vault_path));
            let paths: Vec<String> = tree
                .iter()
                .filter(|n| n.kind == basalt_vault::NodeKind::File)
                .map(|n| n.path.clone())
                .collect();
            if paths.is_empty() {
                return;
            }
            if token.is_stale()
                || session
                    .is_cancelled
                    .load(std::sync::atomic::Ordering::Relaxed)
                || session.token.is_stale()
            {
                return;
            }
            // A rebuild must also SHRINK: drop the notes AND assets that are
            // no longer on disk (renamed/deleted while the app was closed)
            // before feeding the walk, or the reindex re-persists them.
            // The search index purges its own ghosts — see start_fused_indexing.
            {
                let mut vault_guard = session.vault.write();
                let on_disk: std::collections::HashSet<String> = paths.iter().cloned().collect();
                let stale: Vec<String> = vault_guard
                    .note_paths()
                    .into_iter()
                    .filter(|path| !on_disk.contains(path))
                    .collect();
                for path in &stale {
                    vault_guard.remove_note(path);
                }
                let stale_assets: Vec<String> = vault_guard
                    .asset_index
                    .iter()
                    .filter(|a| !on_disk.contains(a.path.as_str()))
                    .map(|a| a.path.to_string())
                    .collect();
                for path in &stale_assets {
                    vault_guard.remove_asset(path);
                }
            }
            crate::core::indexing::start_fused_indexing(&session, vault_path, paths, token);
        })
        .map_err(|e| AppError::Other(format!("reindex thread spawn failed: {e}")))?;

    Ok(())
}

/// Return the current vault's flat tree encoded as compact binary IPC bytes (ADR-038 Tier 1).
///
/// ADR-038: serves the generation-keyed bytes the boot / cache-loader / watcher
/// lanes published for the CURRENT generation. The bytes are a cache, not a
/// one-shot handoff — repeat calls are served, and a stale generation's bytes
/// are structurally not served. Falls back to deriving rows from the in-memory
/// index (repeat calls, structural changes) and walks disk only while the
/// index is still empty (cold vault indexing in flight); every fallback
/// republishes so the next call is served from the cache.
pub fn get_vault_tree(
    state: &AppState,
    args: crate::commands::args::GetVaultTreeArgs,
) -> AppResult<Arc<[u8]>> {
    let session = state.session()?;
    let vault_path = session.path.to_string_lossy().to_string();
    let sort_order = args
        .sort_order
        .unwrap_or_else(|| state.effective_file_sort_order());

    let (cached, has_inventory_cache, has_notes) = {
        let vault = session.vault.read();
        let cached = session
            .cached_tree(&state.cached_tree, &vault, Some(sort_order))
            .map(|(_, bytes)| bytes);
        let has_inventory_cache = session
            .cached_tree(&state.cached_tree, &vault, None)
            .is_some();
        let has_notes = vault.note_count() > 0;
        (cached, has_inventory_cache, has_notes)
    };
    if let Some(bytes) = cached {
        return Ok(bytes);
    }
    let (tree, source_graph_revision) = if has_notes {
        let vault = session.vault.read();
        (
            basalt_vault::build_flat_tree_warm_sorted(&vault, Path::new(&vault_path), sort_order),
            vault.graph_revision(),
        )
    } else {
        // Never hold the vault read lock across the fallback disk walk: a
        // 25k-file walk under the read lock stalls every writer and watcher.
        let mut tree = fast_scan_flat_tree(Path::new(&vault_path));
        let source_graph_revision = {
            let vault = session.vault.read();
            basalt_vault::hydrate_leaf_kinds(&mut tree, |path| {
                vault.metadata(path).and_then(|m| m.leaf_kind)
            });
            vault.graph_revision()
        };
        (
            basalt_vault::sort_flat_tree(tree, sort_order),
            source_graph_revision,
        )
    };

    let bytes: Arc<[u8]> = basalt_vault::encode_flat_tree_binary(&tree).into();
    // Republish so the next refresh serves bytes instead of re-deriving rows
    // (ADR-038 invariant 5). Sort-only rebuilds preserve `graph_tree_revision`.
    state.publish_tree_bytes(
        &session.token,
        &vault_path,
        Arc::clone(&bytes),
        source_graph_revision,
        sort_order,
        !has_inventory_cache,
    );
    Ok(bytes)
}

/// Current vault data revision for the renderer's pull path (ADR-107
/// invariant 3). `vault://batch-file-changed` is coalesced, so a focus or
/// visibility pull compares this value against the last applied batch and
/// re-derives every owner when a batch was lost.
#[derive(serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct VaultRevision {
    #[ts(type = "number")]
    pub generation: u64,
    #[ts(type = "number")]
    pub revision: u64,
}

pub fn get_vault_revision(state: &AppState) -> AppResult<VaultRevision> {
    let session = state.session()?;
    Ok(VaultRevision {
        generation: session.token.id(),
        revision: session
            .data_revision
            .load(std::sync::atomic::Ordering::SeqCst),
    })
}

#[cfg(test)]
mod revision_tests {
    use super::*;
    use crate::core::session::VaultSession;

    #[test]
    fn revision_pull_reports_the_published_batch() {
        let state = AppState::default();
        let tmp = tempfile::tempdir().unwrap();
        let session = Arc::new(VaultSession::new(
            tmp.path().to_path_buf(),
            state.generation_token(),
        ));
        *state.session.write() = Some(Arc::clone(&session));

        session.vault.write().add_note("a.md", "#topic");
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(500);
        while get_vault_revision(&state).unwrap().revision == 0
            && std::time::Instant::now() < deadline
        {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        let first = get_vault_revision(&state).unwrap();
        assert_eq!(first.generation, session.token.id());
        assert_eq!(first.revision, 1);

        session.vault.write().add_note("b.md", "#other");
        assert_eq!(
            get_vault_revision(&state).unwrap().revision,
            1,
            "the revision moves when a batch is drained, not when a mutation lands"
        );
    }
}
