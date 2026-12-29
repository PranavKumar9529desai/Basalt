//! Background cache-load lane (ADR-052/054): hydrates the vault from redb,
//! installs search, runs the mtime sync, publishes the tree bytes, and
//! settles the boot stage.

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use basalt_vault::fast_scan_flat_tree;

use super::BootResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CacheLoadMode {
    Warm,
    Cold,
}
/// Spawns a background thread to hydrate the vault from the persisted ACID
/// cache (`VaultDb` / redb, ADR-052) and initialize search + mtime sync off
/// the TTI critical path. Only a cheap header check ran on the boot path.
///
/// ADR-038: this lane also settles the boot stage. The `BootResult` rides in
/// with its generation, and `Ready` is published HERE — after the tree bytes
/// are in the cache — because readiness means "result served AND bytes
/// published". Publishing before the bytes existed would fire
/// `vault::stage{ready}` into a `get_vault_tree` whose only source is a 25k
/// disk walk on the IPC thread.
pub(super) fn spawn_background_cache_load(
    vault_path: String,
    token: basalt_types::GenerationToken,
    boot: Arc<BootResult>,
    mode: CacheLoadMode,
) {
    let _ = std::thread::Builder::new()
        .name("cache-loader".into())
        .spawn(move || {
            let state = crate::get_state();
            if token.is_stale() {
                return;
            }
            let t = Instant::now();
            let warm_loaded = if mode == CacheLoadMode::Warm {
                match crate::cache::load_cached_vault(&vault_path, state, &token) {
                    Ok(data) => Some(data),
                    Err(crate::cache::CacheLoadError::Busy) => {
                        // A live handle owns this cache (another lane or
                        // process). Cold-indexing over it would fight that
                        // owner; this lane yields and leaves readiness to it.
                        eprintln!("[cache] vault database is in use; not cold-rebuilding");
                        return;
                    }
                    Err(e) => {
                        eprintln!("[cache] warm background load failed ({e}), falling back to cold indexing");
                        None
                    }
                }
            } else {
                None
            };

            if let Some((note_count, known_mtimes)) = warm_loaded {
                eprintln!(
                    "[cache] background load finished in {:.1}ms ({} notes)",
                    t.elapsed().as_secs_f64() * 1000.0,
                    note_count
                );
                let index_dir = crate::cache::search_index_dir(&vault_path);
                let session = match state.session() {
                    Ok(s) => s,
                    Err(_) => return,
                };
                if session.token != token || session.token.is_stale() {
                    return;
                }
                let paths = session.vault.read().note_paths();
                if let Ok(search_state) = basalt_search::SearchState::open_fast(&index_dir, Path::new(&vault_path), paths) {
                    *session.search.write() = Some(search_state);
                } else {
                    // Not fatal: the mtime sync started right below installs
                    // (and reconciles) on its next pass. Silence here used to
                    // mean search was dead for the session with no log line.
                    eprintln!("[cache] search index fast open failed ({index_dir:?}); mtime sync will retry the install");
                }
                crate::core::indexing::start_background_mtime_sync(
                    &session,
                    vault_path.clone(),
                    known_mtimes,
                    session.indexing_source.token(),
                    None,
                );
                // Sidebar from redb — stale-while-revalidate: the mtime sync
                // above keeps redb honest, and file-change events refresh it.
                let sort_order = state.effective_file_sort_order();
                let (tree, graph_revision) = {
                    let vault = session.vault.read();
                    (
                        basalt_vault::build_flat_tree_warm_sorted(
                            &vault,
                            Path::new(&vault_path),
                            sort_order,
                        ),
                        vault.graph_revision(),
                    )
                };
                state.publish_tree_bytes(
                    &token,
                    &vault_path,
                    basalt_vault::encode_flat_tree_binary(&tree),
                    graph_revision,
                    sort_order,
                    true,
                );
                // Readiness may fire before the mtime-sync replay. That is
                // safe: assets are not hydrated here, so the asset index is
                // empty and cleanup has nothing to plan. The sync's
                // `reconcile_assets` adds the rows and replays relationships
                // inside one vault-write section, so no reader can observe
                // assets whose relationships were never rebuilt.
                // The boot path no longer opens the cache, so this is where
                // the real count joins the result for late readers.
                let ready = Arc::new(BootResult {
                    note_count,
                    status: "loaded_cache".into(),
                    ..(*boot).clone()
                });
                state.publish_ready(token.id(), ready);
                super::run_post_boot_maintenance(&session, &token);
            } else {
                let session = match state.session() {
                    Ok(s) => s,
                    Err(_) => return,
                };
                if session.token != token || session.token.is_stale() {
                    return;
                }
                let sort_order = state.effective_file_sort_order();
                let tree = basalt_vault::sort_flat_tree(
                    fast_scan_flat_tree(Path::new(&vault_path)),
                    sort_order,
                );
                let empty_dirs: Vec<String> = tree
                    .iter()
                    .filter(|n| n.kind == basalt_vault::NodeKind::Folder && n.child_count == 0)
                    .map(|n| n.path.clone())
                    .collect();
                let graph_revision = {
                    let mut vault = session.vault.write();
                    vault.set_empty_dirs(empty_dirs);
                    vault.graph_revision()
                };
                    let paths: Vec<String> = tree
                        .iter()
                        .filter(|n| n.kind == basalt_vault::NodeKind::File)
                        .map(|n| n.path.clone())
                        .collect();
                    // Publish the walked tree first so the post-Ready
                    // `get_vault_tree` serves bytes instead of walking again.
                    state.publish_tree_bytes(
                        &token,
                        &vault_path,
                        basalt_vault::encode_flat_tree_binary(&tree),
                        graph_revision,
                        sort_order,
                        true,
                    );
                    // Settle the stage BEFORE the indexer bumps the generation:
                    // publish_ready is generation-guarded, so publishing after
                    // start_fused_indexing would never land.
                    state.publish_ready(token.id(), boot);
                    super::run_post_boot_maintenance(&session, &token);
                    if !paths.is_empty() {
                        crate::core::indexing::start_fused_indexing(
                            &session,
                            vault_path,
                            paths,
                            session.indexing_source.token(),
                        );
                    } else {
                        crate::events::emit(
                            "vault://indexing-complete",
                            crate::core::indexing::IndexingCompletePayload {
                                total: 0,
                                duration_ms: 0,
                            },
                        );
                    }
            }
        });
}
