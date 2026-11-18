//! Vault switch: two-tier `set_vault` (ADR-046) plus the warm redb tree
//! rebuild. Warm branch never touches the filesystem; cold walks once.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use crate::host::{Manager, State};
use basalt_vault::fast_scan_flat_tree;

use super::{slim, BootResult};
use crate::app_state::AppState;
use crate::cache::update_last_vault;
use crate::error::{AppError, AppResult};
use crate::watcher::{start_search_flusher, start_watcher_for_session};

/// Warm vault switch: rebuild the tree from the redb cache and settle the
/// stage, with no disk walk.
///
/// The warm branch of `set_vault` used to spawn and join a full
/// `fast_scan_flat_tree` (340-450 ms at 25k notes, on the command thread)
/// while the cache loader rebuilt the identical tree from redb — one tree,
/// two constructions, every vault switch. redb is the authority for a warm
/// vault, so this builds the tree once and the walk never starts.
type WarmCacheSeed = (
    usize,
    std::collections::HashMap<String, u64>,
    Vec<basalt_vault::FlatTreeNode>,
);

fn warm_switch_from_cache(
    state: &AppState,
    app: &crate::host::AppHandle,
    token: &basalt_types::GenerationToken,
    vault_path: &str,
) -> AppResult<Option<WarmCacheSeed>> {
    let (note_count, known_mtimes) =
        match crate::cache::load_cached_vault(vault_path, state, app, token) {
            Ok(data) => data,
            // A live handle owns this cache. Cold-indexing over it would fight
            // that owner, so fail the switch instead of degrading.
            Err(crate::cache::CacheLoadError::Busy) => {
                return Err(AppError::Other(
                    "vault database is in use by another session".to_string(),
                ))
            }
            // Missing or unreadable: the caller degrades to a cold boot.
            Err(error) => {
                eprintln!(
                    "[cache] warm switch load failed ({error}), falling back to cold indexing"
                );
                return Ok(None);
            }
        };
    let session = state.session()?;
    let (tree, graph_revision) = {
        let vault = session.vault.read();
        (
            basalt_vault::build_flat_tree_warm(&vault, Path::new(vault_path)),
            vault.graph_revision(),
        )
    };
    // Publish BEFORE `Ready`: `get_vault_tree` serves these bytes, so the
    // stage is truthful the moment it lands.
    state.publish_tree_bytes(
        token,
        vault_path,
        basalt_vault::encode_flat_tree_binary(&tree),
        graph_revision,
    );

    // Search install: nucleo seeds from the vault just loaded; the mtime sync
    // (started by the caller) reconciles tantivy for files changed while away.
    let index_dir = crate::cache::search_index_dir(app, vault_path);
    let paths = session.vault.read().note_paths();
    if let Ok(search_state) =
        basalt_search::SearchState::open_fast(&index_dir, Path::new(vault_path), paths)
    {
        *session.search.write() = Some(search_state);
    } else {
        // Not fatal: the mtime sync installs (and reconciles) on its next pass.
        eprintln!("[cache] search index fast open failed ({index_dir:?}); mtime sync will retry the install");
    }

    Ok(Some((note_count, known_mtimes, tree)))
}

/// Set a vault by path (e.g. after the user picks one via the folder dialog).
/// Two-tier (ADR-046): warm cache → sync full index (Mode 1); no cache → fast
/// scan + background indexing (Mode 2). Saves the path to config and starts the
/// watcher in both modes.
pub async fn set_vault(
    path: String,
    state: State<'_, AppState>,
    app: crate::host::AppHandle,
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
    let token = state.generation_source.bump();
    let generation = token.id();
    state.claim_booting(generation);

    let res = perform_set_vault(root, state.inner(), &app, &token, generation).await;
    if res.is_err() {
        state.fail_boot_stage(generation);
    }
    res
}

async fn perform_set_vault(
    root: std::path::PathBuf,
    state: &AppState,
    app: &crate::host::AppHandle,
    token: &basalt_types::GenerationToken,
    generation: u64,
) -> AppResult<BootResult> {
    let vault_path = root.to_string_lossy().to_string();

    // 1. Prepare new VaultSession completely
    let new_session = Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        token.clone(),
    ));
    if let Err(error) = new_session.install_workspace_db() {
        eprintln!("[workspace] database unavailable: {error}");
    }
    if let Some(db) = new_session.current_workspace_db() {
        let _ = db.purge_expired_versions(crate::commands::recovery::RECOVERY_KEEP_SECS);
    }
    // Vault-tier settings (ADR-030 §6 Tier 2, ADR-083 §2.1): read them into a
    // local map; failure degrades to app-tier values. Written to the
    // process-wide cache only after the swap wins — a superseded switch must
    // not leave the installed vault reading the other vault's settings.
    let vault_settings = if let Some(db) = new_session.current_workspace_db() {
        match db.load_vault_settings() {
            Ok(map) => map,
            Err(error) => {
                eprintln!("[vault_settings] load failed: {error}");
                Default::default()
            }
        }
    } else {
        Default::default()
    };

    // 2. Capture the session this switch would replace. It is disarmed only
    // after the swap below wins: cancelling a superseded lane's predecessor
    // would leave the surviving session without its watcher.
    let previous = state.session.read().clone();

    // 3. Atomic pointer swap — gated on the generation: a concurrent newer
    // switch must win, and this lane's session is dropped on mismatch.
    if !super::install_session_for_token(
        state,
        token,
        new_session.clone(),
        previous,
        vault_settings,
    ) {
        return Err(AppError::Other("vault switch superseded".to_string()));
    }
    update_last_vault(app, &vault_path);

    // One-time read of the Obsidian attachment plugin's config. Runs before
    // either boot branch snapshots settings into `BootResult`, and is a no-op
    // once native templates exist.
    crate::commands::assets::obsidian_import::import_attachment_management(
        state,
        root.as_path(),
        app,
    );

    // (Re-)start the watcher off the command thread so the recursive inotify
    // walk does not block the core process's command thread.
    {
        let app = app.clone();
        let watcher_session = Arc::clone(&new_session);
        let vault_path = vault_path.clone();
        std::thread::Builder::new()
            .name("watcher".into())
            .spawn(move || {
                let state = app.state::<AppState>();
                if let Err(e) =
                    start_watcher_for_session(&watcher_session, &state, &vault_path, &app)
                {
                    eprintln!("[watcher] deferred start failed: {e}");
                }
                start_search_flusher(&state);
            })
            .map_err(|e| AppError::Other(format!("failed to spawn watcher: {e}")))?;
    }

    // Re-boot the plugin host for the newly selected vault.
    crate::core::plugins::dispatch_boot(state, &vault_path);

    // ADR-046: Two-tier set_vault — branch on cache state. The probe returns
    // the cached count (unused here — the switch reports the tree-derived
    // count), so only presence/validity matters.
    //
    // Probing BEFORE the walk is what keeps the walk off the warm path: a
    // warm switch builds its tree from redb (`warm_switch_from_cache`) and
    // never touches the filesystem, where it used to join a full
    // `fast_scan_flat_tree` on the command thread while the cache loader
    // rebuilt the identical tree from redb in the background.
    // A cache locked by a live handle is healthy, not missing. Cold-indexing
    // over it would fight that owner, so refuse the switch instead.
    let has_cache = match basalt_vault::VaultDb::probe(&crate::cache::db_path(app, &vault_path)) {
        basalt_vault::VaultDbProbe::Busy => {
            return Err(AppError::Other(
                "vault database is in use by another session".to_string(),
            ))
        }
        basalt_vault::VaultDbProbe::Ready => true,
        basalt_vault::VaultDbProbe::Invalid => false,
    };
    let warm = if has_cache {
        Some(warm_switch_from_cache(state, app, token, &vault_path)?)
    } else {
        None
    };

    let theme_bundle = state
        .current_workspace_db()
        .and_then(|db| {
            db.get_or_reconcile_theme_bundle(&std::path::PathBuf::from(&vault_path))
                .ok()
        })
        .map(|b| b.compiled_css);

    match warm {
        // ── Mode 1: warm cache → redb tree, no disk walk ──
        // `warm_switch_from_cache` already loaded the vault, published the
        // tree bytes, prewarmed suggestions and installed search.
        Some(Some((note_count, known_mtimes, tree))) => {
            let settings = state.config.read().settings.clone();
            let workspace = state
                .current_workspace_db()
                .and_then(|db| db.load_snapshot_or_recover().ok())
                .unwrap_or_default();

            let boot_result = BootResult {
                vault_path: Some(vault_path.clone()),
                note_count,
                status: "loaded_cache".into(),
                tree,
                settings,
                vault_settings: state.vault_settings.read().clone(),
                workspace,
                timings: HashMap::new(),
                indexing: false,
                theme_bundle,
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
                &new_session,
                app,
                vault_path,
                known_mtimes,
                new_session.indexing_source.token(),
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
                token,
                &vault_path,
                basalt_vault::encode_flat_tree_binary(&tree),
                new_session.vault.read().graph_revision(),
            );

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
            *new_session.search.write() = None;

            let settings = state.config.read().settings.clone();
            let workspace = state
                .current_workspace_db()
                .and_then(|db| db.load_snapshot_or_recover().ok())
                .unwrap_or_default();

            let boot_result = BootResult {
                vault_path: Some(vault_path.clone()),
                note_count,
                status: "cold_boot".into(),
                tree,
                settings,
                vault_settings: state.vault_settings.read().clone(),
                workspace,
                timings: HashMap::new(),
                indexing: !paths.is_empty(),
                theme_bundle,
            };
            let boot_result = slim(boot_result);

            state.publish_ready(generation, Arc::new(boot_result.clone()));

            if !paths.is_empty() {
                crate::core::indexing::start_fused_indexing(
                    &new_session,
                    app,
                    vault_path.clone(),
                    paths,
                    new_session.indexing_source.token(),
                );
            }

            Ok(boot_result)
        }
    }
}
