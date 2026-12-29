//! The full boot pipeline (ADR-020/046): config -> generation guards ->
//! watcher bring-up -> cache probe -> two-tier launch. Shared by the `boot`
//! command and the speculative preboot thread.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use super::{
    cache_loader::{spawn_background_cache_load, CacheLoadMode},
    phase, phase_duration, superseded_boot, BootResult,
};
use crate::app_state::AppState;
use crate::error::AppResult;
use crate::watcher::{start_search_flusher, start_watcher_for_session};

/// The full boot pipeline. Shared by the `boot` command and the speculative
/// preboot thread (ADR-020).
pub(super) fn perform_boot(state: &AppState) -> AppResult<BootResult> {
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
            // settles the stage itself (ADR-038): readiness = this result.
            let result = BootResult {
                vault_path: None,
                note_count: 0,
                status: "no_vault".into(),
                tree: Vec::new(),
                settings: config.settings,
                vault_settings: Default::default(),
                workspace: Default::default(),
                workspace_recovery: None,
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
            workspace_recovery: None,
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
    // Vault-tier settings (ADR-030 §6 Tier 2, ADR-083 §2.1): read raw values
    // into a local map BEFORE the session CAS so a superseded boot never
    // mutates process-wide `state.config` or `config.json`. Scope migration
    // runs strictly after `install_session_for_token` wins (and is skipped in
    // memory when no key is out of tier). Expired-version pruning runs in the
    // background post-boot maintenance lane instead of blocking first paint.
    let vault_settings = if let Some(db) = session.current_workspace_db() {
        match db.load_vault_settings_raw() {
            Ok(map) => map,
            Err(error) => {
                eprintln!("[vault_settings] load failed: {error}");
                Default::default()
            }
        }
    } else {
        Default::default()
    };
    let needs_migration = crate::core::workspace::WorkspaceDb::needs_scope_migration(
        &config.settings,
        &vault_settings,
    );
    phase(&mut timings, "rust:workspace_db_open", t);

    if !super::install_session_for_token(state, &token, Arc::clone(&session), None, vault_settings)
    {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }
    if needs_migration {
        if let Some(db) = session.current_workspace_db() {
            if let Err(error) = crate::commands::settings::migrate_settings_scopes(state, &db) {
                eprintln!("[vault_settings] scope migration failed: {error}");
            }
        }
    }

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
        let watcher_session = Arc::clone(&session);
        let vault_path = vault_path.clone();
        std::thread::Builder::new()
            .name("watcher".into())
            .spawn(move || {
                let state = crate::get_state();
                if let Err(e) =
                    start_watcher_for_session(&watcher_session, state, &vault_path)
                {
                    eprintln!("[watcher] deferred start failed: {e}");
                }
                start_search_flusher(state);
            })?;
    }
    phase_duration(&mut timings, "rust:watcher_setup", t.elapsed());

    // Drop the old IndexWriter up front so its tantivy lockfile is released
    // before building the new SearchState.
    if let Ok(session) = state.session() {
        *session.search.write() = None;
    }

    // Cache probe: presence only. The warm/cold branch needs to know whether
    // a cache exists, not what is inside it; opening the database here would
    // price redb's repair after an unclean exit (measured 14-50 ms on a 25k
    // cache) in front of the first paint. The background lane opens it once,
    // hydrates, and publishes the tree plus the real note count.
    let cache_present = {
        let t = Instant::now();
        let present = crate::cache::cache_exists(&vault_path);
        phase(&mut timings, "rust:cache_presence", t);
        present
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

    // ADR-046: Two-tier boot — branch on cache presence. Mode 1 (warm):
    // background populate, instant boot; the lane publishes the real count
    // with `Ready`. Mode 2 (cold): return immediately; the background loader
    // walks and indexes. A present-but-unusable cache falls back to cold
    // indexing inside the lane, so presence is a safe branch signal.
    if cache_present {
        // ── Mode 1: warm cache hit → background deserialization, instant boot (<100ms) ──
        let t = Instant::now();
        let (workspace, workspace_recovery) = super::load_boot_workspace(state);
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        let result = BootResult {
            vault_path: Some(vault_path.clone()),
            // Unknown until the lane hydrates; it republishes `Ready` with the
            // true count so late readers never see this placeholder.
            note_count: 0,
            status: "loaded_cache".into(),
            tree: Vec::new(),
            settings: config.settings,
            vault_settings: state.vault_settings.read().clone(),
            workspace,
            workspace_recovery,
            timings,
            indexing: false,
            theme_bundle: theme_bundle.clone(),
        };
        // The loader settles the stage when the redb-derived tree bytes are
        // published — the result rides along for that publish.
        spawn_background_cache_load(
            vault_path,
            token,
            Arc::new(result.clone()),
            CacheLoadMode::Warm,
        );
        Ok(result)
    } else {
        // ── Mode 2: cold boot (no cache) → background walk + fused indexing ──
        let t = Instant::now();
        let (workspace, workspace_recovery) = super::load_boot_workspace(state);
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
            workspace_recovery,
            timings,
            indexing: true,
            theme_bundle,
        };
        // Tier 2: fused background indexer (parse once → NoteGraph + Tantivy).
        // It walks the vault itself, so nothing here touches the filesystem.
        spawn_background_cache_load(
            vault_path,
            token,
            Arc::new(result.clone()),
            CacheLoadMode::Cold,
        );
        Ok(result)
    }
}
