//! Background cache-load lane (ADR-052/054): hydrates the vault from redb,
//! installs search, runs the mtime sync, publishes the tree bytes, and
//! settles the boot stage.

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use basalt_vault::fast_scan_flat_tree;
use tauri::{AppHandle, Manager};

use super::BootResult;
use crate::app_state::AppState;

/// Spawns a background thread to hydrate the vault from the persisted ACID
/// cache (`VaultDb` / redb, ADR-052) and initialize search + mtime sync off
/// the TTI critical path. Only a cheap header check ran on the boot path.
///
/// ADR-054: this lane also settles the boot stage. The `BootResult` rides in
/// with its generation, and `Ready` is published HERE — after the tree bytes
/// are in the cache — because readiness means "result served AND bytes
/// published". Publishing before the bytes existed would fire
/// `vault::stage{ready}` into a `get_vault_tree` whose only source is a 25k
/// disk walk on the IPC thread.
pub(super) fn spawn_background_cache_load(
    app: AppHandle,
    vault_path: String,
    generation: u64,
    boot: Arc<BootResult>,
) {
    let _ = std::thread::Builder::new()
        .name("cache-loader".into())
        .spawn(move || {
            let state = app.state::<AppState>();
            let t = Instant::now();
            match crate::cache::load_cached_vault(&vault_path, &state, &app) {
                Ok((note_count, known_mtimes)) => {
                    eprintln!(
                        "[cache] background load finished in {:.1}ms ({} notes)",
                        t.elapsed().as_secs_f64() * 1000.0,
                        note_count
                    );
                    let index_dir = crate::cache::search_index_dir(&app, &vault_path);
                    let paths: Vec<String> = {
                        if let Ok(vault) = state.vault.read() {
                            vault.note_paths()
                        } else {
                            Vec::new()
                        }
                    };
                    if let Ok(search_state) = basalt_search::SearchState::open_fast(&index_dir, paths) {
                        if let Ok(mut search_guard) = state.search.write() {
                            *search_guard = Some(search_state);
                        }
                    } else {
                        // Not fatal: the mtime sync started right below installs
                        // (and reconciles) on its next pass. Silence here used to
                        // mean search was dead for the session with no log line.
                        eprintln!("[cache] search index fast open failed ({index_dir:?}); mtime sync will retry the install");
                    }
                    crate::core::indexing::start_background_mtime_sync(
                        &state,
                        &app,
                        vault_path.clone(),
                        known_mtimes,
                    );
                    // Sidebar from redb — stale-while-revalidate: the mtime sync
                    // above keeps redb honest, and file-change events refresh it.
                    let tree = match state.vault.read() {
                        Ok(vault) => basalt_vault::build_flat_tree(&vault, Path::new(&vault_path)),
                        Err(_) => Vec::new(),
                    };
                    state.publish_tree_bytes(
                        generation,
                        &vault_path,
                        basalt_vault::encode_flat_tree_binary(&vault_path, &tree),
                    );
                    crate::app_state::prewarm_folder_suggestions(&state, &vault_path, &tree);
                    state.publish_ready(generation, boot);
                }
                Err(e) => {
                    eprintln!("[cache] background load failed ({e}), falling back to cold indexing");
                    let tree = fast_scan_flat_tree(Path::new(&vault_path));
                    let paths: Vec<String> = tree
                        .iter()
                        .filter(|n| n.kind == basalt_vault::NodeKind::File)
                        .map(|n| n.path.clone())
                        .collect();
                    // Publish the walked tree first so the post-Ready
                    // `get_vault_tree` serves bytes instead of walking again.
                    state.publish_tree_bytes(
                        generation,
                        &vault_path,
                        basalt_vault::encode_flat_tree_binary(&vault_path, &tree),
                    );
                    crate::app_state::prewarm_folder_suggestions(&state, &vault_path, &tree);
                    // Settle the stage BEFORE the indexer bumps the generation:
                    // publish_ready is generation-guarded, so publishing after
                    // start_fused_indexing would never land.
                    state.publish_ready(generation, boot);
                    if !paths.is_empty() {
                        crate::core::indexing::start_fused_indexing(&state, &app, vault_path, paths);
                    }
                }
            }
        });
}
