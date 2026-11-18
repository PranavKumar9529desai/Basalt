//! The full boot pipeline (ADR-020/046): config -> generation guards ->
//! watcher bring-up -> cache probe -> two-tier launch. Shared by the `boot`
//! command and the speculative preboot thread.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use crate::host::{AppHandle, Manager};

use super::{
    cache_loader::{spawn_background_cache_load, CacheLoadMode},
    phase, phase_duration, superseded_boot, BootResult,
};
use crate::app_state::AppState;
use crate::error::AppResult;
use crate::watcher::{start_search_flusher, start_watcher_for_session};

/// The full boot pipeline. Shared by the `boot` command and the speculative
/// preboot thread (ADR-020).
pub(super) fn perform_boot(state: &AppState, app: &AppHandle) -> AppResult<BootResult> {
    let boot_start = Instant::now();
    let mut timings = HashMap::new();
    // How long after process spawn the webview's first invoke arrived —
    // captures webview startup + React mount + router loader dispatch.
    timings.insert(
        "process_to_invoke".into(),
        crate::process_uptime_ms().unwrap_or(0) * 1000,
    );

    // Staleness guard: a vault switch or reindex that bumps the generation
    // after this pipeline started makes every state write below stale — it
    // would clobber the newer lane's `vault_path` / search install and spawn a
    // second loader for the old vault. Bail before touching any slot; the
    // superseded result is never published, so the stage stays with the
    // newer lane.
    let token = state.generation_token();
    let generation = token.id();
    // Claim the stage so a second concurrent `boot` invoke waits on this lane
    // instead of computing alongside it (the old PREBOOT mutex serialized them).
    state.claim_booting(generation);

    let t = Instant::now();
    let config = state.config.read().clone();
    phase(&mut timings, "rust:load_config", t);

    if token.is_stale() {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    let vault_path = match config.last_vault {
        Some(p) => {
            let clean = basalt_types::path_utils::sanitize_path_for_fs(&p);
            basalt_types::path_utils::canonicalize(&clean)
                .map(|cp| cp.to_string_lossy().to_string())
                .unwrap_or(p)
        }
        None => {
            if !super::clear_session_if_current(state, &token) {
                phase(&mut timings, "rust:boot_total", boot_start);
                return Ok(superseded_boot(timings));
            }
            // No loader lane exists for a no-vault boot, so the pipeline
            // settles the stage itself (ADR-054): readiness = this result.
            let result = BootResult {
                vault_path: None,
                note_count: 0,
                status: "no_vault".into(),
                tree: Vec::new(),
                settings: config.settings,
                vault_settings: Default::default(),
                workspace: Default::default(),
                timings,
                indexing: false,
                theme_bundle: None,
            };
            state.publish_ready(generation, Arc::new(result.clone()));
            return Ok(result);
        }
    };

    // Re-check after path resolution: a set_vault / reindex that bumped the
    // generation between the first check and the first state write must not be
    // clobbered by the writes below.
    if token.is_stale() {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    let root = PathBuf::from(&vault_path);
    if !root.is_dir() {
        if !super::clear_session_if_current(state, &token) {
            phase(&mut timings, "rust:boot_total", boot_start);
            return Ok(superseded_boot(timings));
        }
        // Same no-loader-lane settle as the config branch above.
        let result = BootResult {
            vault_path: None,
            note_count: 0,
            status: "no_vault".into(),
            tree: Vec::new(),
            settings: config.settings,
            vault_settings: Default::default(),
            workspace: Default::default(),
            timings,
            indexing: false,
            theme_bundle: None,
        };
        state.publish_ready(generation, Arc::new(result.clone()));
        return Ok(result);
    }

    let session = Arc::new(crate::core::session::VaultSession::new(root, token.clone()));
    let t = Instant::now();
    if let Err(error) = session.install_workspace_db() {
        eprintln!("[workspace] database unavailable: {error}");
    }
    if let Some(db) = session.current_workspace_db() {
        let _ = db.purge_expired_versions(crate::commands::recovery::RECOVERY_KEEP_SECS);
    }
    // Vault-tier settings (ADR-030 §6 Tier 2, ADR-083 §2.1): read them into a
    // local map for the new session; a failure degrades to app-tier values,
    // never to an error boot. The process-wide cache is written only after the
    // session swap wins — a superseded lane must not leave the installed
    // vault reading the other vault's settings.
    let vault_settings = if let Some(db) = session.current_workspace_db() {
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
    phase(&mut timings, "rust:workspace_db_open", t);

    if !super::install_session_for_token(state, &token, Arc::clone(&session), None, vault_settings)
    {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    let mut app_handle_guard = state.app_handle.write();
    if app_handle_guard.is_none() {
        *app_handle_guard = Some(app.clone());
    }
    drop(app_handle_guard);

    // Kick the plugin host boot onto its own thread so wasm compile overlaps
    // the webview instead of adding to TTI. Commands lazy-boot if it is still
    // running when first invoked.
    crate::core::plugins::dispatch_boot(state, &vault_path);

    // Watcher bring-up is a full recursive inotify registration over the
    // vault tree — `notify`'s Linux backend walks every directory itself
    // (measured 557 ms serial on a 25k-note vault) and nothing consumes
    // watcher events until a file actually changes. Run it on its own
    // thread so the walk overlaps the flat tree scan instead of
    // serializing ahead of it. Edits landing inside the boot window are
    // recovered by the background mtime sync started with the cache load.
    let t = Instant::now();
    {
        let app = app.clone();
        let watcher_session = Arc::clone(&session);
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
            })?;
    }
    phase_duration(&mut timings, "rust:watcher_setup", t.elapsed());

    // Drop the old IndexWriter up front so its tantivy lockfile is released
    // before building the new SearchState.
    if let Ok(session) = state.session() {
        *session.search.write() = None;
    }

    // Cache probe: one redb open returning the cached note count, or `None`
    // (cold boot). No filesystem walk on the boot path — the walk that used to
    // produce the tree + count lives on the background lane now (warm: the
    // tree is derived from redb by `build_flat_tree`; cold: the loader walks),
    // and the loader lane publishes `Ready` once the tree bytes land.
    let cached_count = {
        let t = Instant::now();
        let count = crate::cache::cached_note_count(app, &vault_path);
        phase(&mut timings, "rust:cache_header_check", t);
        count
    };

    // Last check before the destructive part (search drop + lane spawns
    // already ran above): a generation change during the probe window must
    // stop this pipeline before it spawns its loader next to the newer
    // vault's.
    if token.is_stale() {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    let theme_bundle = state
        .current_workspace_db()
        .and_then(|db| {
            db.get_or_reconcile_theme_bundle(&std::path::PathBuf::from(&vault_path))
                .ok()
        })
        .map(|b| b.compiled_css);

    // ADR-046: Two-tier boot — branch on cache state. Mode 1 (warm): cached
    // count + background populate, instant boot. Mode 2 (cold): return
    // immediately; the background loader walks and indexes.
    if let Some(note_count) = cached_count {
        // ── Mode 1: warm cache hit → background deserialization, instant boot (<100ms) ──
        let t = Instant::now();
        let workspace = state
            .current_workspace_db()
            .and_then(|db| db.load_snapshot_or_recover().ok())
            .unwrap_or_default();
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        let result = BootResult {
            vault_path: Some(vault_path.clone()),
            note_count: note_count as usize,
            status: "loaded_cache".into(),
            tree: Vec::new(),
            settings: config.settings,
            vault_settings: state.vault_settings.read().clone(),
            workspace,
            timings,
            indexing: false,
            theme_bundle: theme_bundle.clone(),
        };
        // The loader settles the stage when the redb-derived tree bytes are
        // published — the result rides along for that publish.
        spawn_background_cache_load(
            app.clone(),
            vault_path,
            token,
            Arc::new(result.clone()),
            CacheLoadMode::Warm,
        );
        Ok(result)
    } else {
        // ── Mode 2: cold boot (no cache) → background walk + fused indexing ──
        let t = Instant::now();
        let workspace = state
            .current_workspace_db()
            .and_then(|db| db.load_snapshot_or_recover().ok())
            .unwrap_or_default();
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        let result = BootResult {
            vault_path: Some(vault_path.clone()),
            note_count: 0,
            status: "cold_boot".into(),
            tree: Vec::new(),
            settings: config.settings,
            vault_settings: state.vault_settings.read().clone(),
            workspace,
            timings,
            indexing: true,
            theme_bundle,
        };
        // Tier 2: fused background indexer (parse once → NoteGraph + Tantivy).
        // It walks the vault itself, so nothing here touches the filesystem.
        spawn_background_cache_load(
            app.clone(),
            vault_path,
            token,
            Arc::new(result.clone()),
            CacheLoadMode::Cold,
        );
        Ok(result)
    }
}
