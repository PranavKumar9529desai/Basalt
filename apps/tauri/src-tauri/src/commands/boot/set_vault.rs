//! Vault switch: two-tier `set_vault` (ADR-046) plus the warm redb tree
//! rebuild. Warm branch never touches the filesystem; cold walks once.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use basalt_vault::fast_scan_flat_tree;
use tauri::{Manager, State};

use super::{slim, BootResult};
use crate::app_state::AppState;
use crate::cache::update_last_vault;
use crate::config::load_config;
use crate::error::{AppError, AppResult};
use crate::watcher::{start_search_flusher, start_watcher};

/// Warm vault switch: rebuild the tree from the redb cache and settle the
/// stage, with no disk walk.
///
/// The warm branch of `set_vault` used to spawn and join a full
/// `fast_scan_flat_tree` (340-450 ms at 25k notes, on the command thread)
/// while the cache loader rebuilt the identical tree from redb — one tree,
/// two constructions, every vault switch. redb is the authority for a warm
/// vault, so this builds the tree once and the walk never starts.
fn warm_switch_from_cache(
    state: &AppState,
    app: &tauri::AppHandle,
    generation: u64,
    vault_path: &str,
) -> AppResult<(
    usize,
    std::collections::HashMap<String, u64>,
    Vec<basalt_vault::FlatTreeNode>,
)> {
    let (note_count, known_mtimes) = crate::cache::load_cached_vault(vault_path, state, app)
        .map_err(|e| AppError::Other(format!("cache load failed: {e}")))?;
    let tree = {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        basalt_vault::build_flat_tree(&vault, Path::new(vault_path))
    };
    // Publish BEFORE `Ready`: `get_vault_tree` serves these bytes, so the
    // stage is truthful the moment it lands.
    state.publish_tree_bytes(
        generation,
        vault_path,
        basalt_vault::encode_flat_tree_binary(&tree),
    );
    crate::app_state::prewarm_folder_suggestions(state, vault_path, &tree);

    // Search install: nucleo seeds from the vault just loaded; the mtime sync
    // (started by the caller) reconciles tantivy for files changed while away.
    let index_dir = crate::cache::search_index_dir(app, vault_path);
    let paths = {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.note_paths()
    };
    if let Ok(search_state) =
        basalt_search::SearchState::open_fast(&index_dir, Path::new(vault_path), paths)
    {
        if let Ok(mut guard) = state.search.write() {
            *guard = Some(search_state);
        }
    } else {
        // Not fatal: the mtime sync installs (and reconciles) on its next pass.
        eprintln!("[cache] search index fast open failed ({index_dir:?}); mtime sync will retry the install");
    }

    Ok((note_count, known_mtimes, tree))
}

/// Set a vault by path (e.g. after the user picks one via the folder dialog).
/// Two-tier (ADR-046): warm cache → sync full index (Mode 1); no cache → fast
/// scan + background indexing (Mode 2). Saves the path to config and starts the
/// watcher in both modes.
#[tauri::command]
pub async fn set_vault(
    path: String,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> AppResult<BootResult> {
    let clean_path = basalt_types::path_utils::sanitize_path_for_fs(&path);
    let root =
        basalt_types::path_utils::canonicalize(&clean_path).map_err(AppError::InvalidVaultPath)?;

    if !root.is_dir() {
        return Err(AppError::Validation("path is not a directory".to_string()));
    }

    // Own the generation from here on: cancels any in-flight fused indexer /
    // mtime sync for the previous vault, and arms perform_boot's staleness
    // guard against a preboot thread still running for the old vault.
    state.indexing_generation.fetch_add(1, Ordering::SeqCst);
    let generation = state.indexing_generation.load(Ordering::SeqCst);
    state.claim_booting(generation);

    let vault_path = root.to_string_lossy().to_string();

    *state
        .vault_path
        .write()
        .map_err(|_| AppError::LockPoisoned("vault path"))? = Some(vault_path.clone());
    *state
        .vault
        .write()
        .map_err(|_| AppError::LockPoisoned("vault"))? = basalt_vault::Vault::new();
    if let Ok(mut g) = state.vault_db.write() {
        *g = None;
    }
    if let Ok(mut search_guard) = state.search.write() {
        *search_guard = None;
    }
    state
        .install_workspace_db(&vault_path)
        .map_err(AppError::Other)?;
    update_last_vault(&app, &vault_path);

    // (Re-)start the watcher off the command thread so recursive inotify
    // walk does not block the CEF event loop.
    {
        let app = app.clone();
        let vault_path = vault_path.clone();
        std::thread::Builder::new()
            .name("watcher".into())
            .spawn(move || {
                let state = app.state::<AppState>();
                if let Err(e) = start_watcher(&state, &vault_path, &app) {
                    eprintln!("[watcher] deferred start failed: {e}");
                }
                start_search_flusher(&state);
            })
            .map_err(|e| AppError::Other(format!("failed to spawn watcher: {e}")))?;
    }

    // Re-boot the plugin host for the newly selected vault.
    crate::core::plugins::dispatch_boot(&state, &vault_path);

    // ADR-046: Two-tier set_vault — branch on cache state. The probe returns
    // the cached count (unused here — the switch reports the tree-derived
    // count), so only presence/validity matters.
    //
    // Probing BEFORE the walk is what keeps the walk off the warm path: a
    // warm switch builds its tree from redb (`warm_switch_from_cache`) and
    // never touches the filesystem, where it used to join a full
    // `fast_scan_flat_tree` on the command thread while the cache loader
    // rebuilt the identical tree from redb in the background.
    let has_cache = crate::cache::cached_note_count(&app, &vault_path).is_some();
    let warm = if has_cache {
        Some(warm_switch_from_cache(&state, &app, generation, &vault_path).ok())
    } else {
        None
    };

    match warm {
        // ── Mode 1: warm cache → redb tree, no disk walk ──
        // `warm_switch_from_cache` already loaded the vault, published the
        // tree bytes, prewarmed suggestions and installed search.
        Some(Some((note_count, known_mtimes, tree))) => {
            let config = load_config(&app);
            let workspace = state
                .current_workspace_db()
                .and_then(|db| db.load_snapshot_or_recover().ok())
                .unwrap_or_default();

            let boot_result = BootResult {
                vault_path: Some(vault_path.clone()),
                note_count,
                status: "loaded_cache".into(),
                tree,
                settings: config.settings,
                workspace,
                timings: HashMap::new(),
                indexing: false,
            };
            let boot_result = slim(boot_result);

            // The switch settles the stage synchronously — the redb-derived tree
            // bytes are published by `warm_switch_from_cache`, so `Ready` is
            // truthful the moment it lands.
            state.publish_ready(generation, Arc::new(boot_result.clone()));

            // Reconcile files changed while the app was closed. The cache loader
            // lane used to own this on the warm path; the switch runs the same
            // tail directly now that it no longer spawns that lane.
            crate::core::indexing::start_background_mtime_sync(
                &state,
                &app,
                vault_path,
                known_mtimes,
            );
            Ok(boot_result)
        }
        // ── Mode 2: cold boot (no cache, or the cache failed to load) ──
        // A probe hit whose load then fails lands here too, so a cache that
        // is deleted between the probe and the load degrades to a cold boot
        // instead of failing the switch.
        None | Some(None) => {
            // No cache to read from, so the tree must come from disk. This is
            // the one path that walks on a vault switch.
            let tree = fast_scan_flat_tree(Path::new(&vault_path));

            state.publish_tree_bytes(
                generation,
                &vault_path,
                basalt_vault::encode_flat_tree_binary(&tree),
            );
            crate::app_state::prewarm_folder_suggestions(state.inner(), &vault_path, &tree);

            let paths: Vec<String> = tree
                .iter()
                .filter(|n| n.kind == basalt_vault::NodeKind::File)
                .map(|n| n.path.clone())
                .collect();

            let note_count = paths.len();

            // Release the previous vault's tantivy writer lockfile before the new
            // indexer opens the new vault's index. The install itself belongs to
            // start_fused_indexing (single owner) — opening here as well raced it
            // for the lockfile and, on failure, left the slot None with the fused
            // feed silently no-op'ing into it.
            if let Ok(mut search_guard) = state.search.write() {
                *search_guard = None;
            }

            let config = load_config(&app);
            let workspace = state
                .current_workspace_db()
                .and_then(|db| db.load_snapshot_or_recover().ok())
                .unwrap_or_default();

            let boot_result = BootResult {
                vault_path: Some(vault_path.clone()),
                note_count,
                status: "cold_boot".into(),
                tree,
                settings: config.settings,
                workspace,
                timings: HashMap::new(),
                indexing: true,
            };
            let boot_result = slim(boot_result);

            state.publish_ready(generation, Arc::new(boot_result.clone()));

            if !paths.is_empty() {
                crate::core::indexing::start_fused_indexing(
                    &state,
                    &app,
                    vault_path.clone(),
                    paths,
                );
            }

            Ok(boot_result)
        }
    }
}
