use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use basalt_vault::fast_scan_flat_tree;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::app_state::AppState;
use crate::cache::update_last_vault;
use crate::config::load_config;
use crate::error::{AppError, AppResult};
use crate::watcher::{start_search_flusher, start_watcher};
use crate::workspace::load_workspace;

/// Runs the boot pipeline off the command path; called from `setup()`.
///
/// ADR-054: the pipeline is a LANE over the shared boot stage, not a mutex
/// slot. `setup()` claims the stage before this thread exists, so a `boot`
/// invoke can arrive before the lane starts without double-computing; the
/// lane (or `perform_boot` itself for a no-vault boot) publishes `Ready`
/// when the result and the tree bytes are both in place. A pipeline
/// superseded by a vault switch simply never publishes — the generation
/// guard inside `publish_ready` drops it.
pub fn run_preboot(app: AppHandle) {
    let state = app.state::<AppState>();
    let generation = state.indexing_generation.load(Ordering::SeqCst);
    // No-op when setup() already claimed this generation; false only when a
    // newer lane claimed first, in which case perform_boot's guards bail.
    state.claim_booting(generation);
    let result = match perform_boot(&state, &app) {
        Ok(r) => {
            log_boot_timeline(&r.status, &r.timings);
            r
        }
        Err(e) => {
            eprintln!("[boot] preboot failed: {e}");
            // Drop the claim so a waiting `boot` invoke falls through to an
            // inline compute (the old PREBOOT slot's None fall-through).
            state.fail_boot_stage(generation);
            return;
        }
    };
    // Warm/cold lanes moved `result` into the cache-loader thread, which
    // publishes `Ready` once the tree bytes land; no_vault published it
    // inside perform_boot. This call is the no-op idempotency net: it only
    // lands if some branch produced a result without a publish site.
    let _ = state.publish_ready(generation, Arc::new(result));
}

/// BootResult for a pipeline superseded by a vault switch or reindex: it
/// wrote no state, and the lane never publishes `Ready` for it (the
/// generation guard inside `publish_ready` drops it). The webview sees
/// `status: "boot_superseded"` only if it invoked `boot` during the race —
/// the switch's own result is what renders.
fn superseded_boot(timings: HashMap<String, u64>) -> BootResult {
    BootResult {
        vault_path: None,
        note_count: 0,
        status: "boot_superseded".into(),
        tree: Vec::new(),
        settings: Default::default(),
        workspace: Default::default(),
        timings,
        indexing: false,
    }
}

/// Record a phase duration (µs) into the boot timings map.
fn phase(timings: &mut HashMap<String, u64>, name: &str, start: Instant) {
    timings.insert(name.to_string(), start.elapsed().as_micros() as u64);
}

fn phase_duration(timings: &mut HashMap<String, u64>, name: &str, duration: Duration) {
    timings.insert(name.to_string(), duration.as_micros() as u64);
}
/// One-line boot timeline to stdout (the `tauri dev` terminal). Prints every
/// `rust:*` phase; `status` is the boot mode (loaded_cache / cold_boot / …).
fn log_boot_timeline(status: &str, timings: &HashMap<String, u64>) {
    let mut phases: Vec<String> = timings
        .iter()
        .filter(|(k, _)| k.starts_with("rust:"))
        .map(|(k, v)| format!("{k}={:.1}ms", *v as f64 / 1000.0))
        .collect();
    phases.sort();
    eprintln!("[boot] status={status} {}", phases.join(" "));
}

#[derive(Serialize, Clone)]
pub struct BootResult {
    /// Absolute path of the vault that was loaded, if any.
    pub vault_path: Option<String>,
    /// Number of notes in the vault.
    pub note_count: usize,
    /// One of: "no_vault" | "loaded_cache" | "incremental" | "full_index"
    pub status: String,
    /// Pre-built, pre-sorted flat tree — ready for the sidebar to render.
    /// Empty when `status == "no_vault"`.
    pub tree: Vec<basalt_vault::FlatTreeNode>,
    /// Persisted settings from config.json (Tier 1: global)
    pub settings: std::collections::HashMap<String, serde_json::Value>,
    /// Per-vault workspace state from .basalt/workspace.json (Tier 3: vault-local)
    pub workspace: std::collections::HashMap<String, serde_json::Value>,
    /// Boot phase durations in µs (TTI instrumentation, ADR-017). Frontend
    /// merges these with its own performance marks into the TTI report.
    pub timings: HashMap<String, u64>,
    /// ADR-046: `true` when Tier 2 background indexing is in progress.
    /// The frontend uses this to show the search banner and graph progress
    /// indicator. `false` when the vault was fully loaded from cache (Mode 1).
    pub indexing: bool,
}

#[tauri::command]
pub fn boot(state: State<'_, AppState>, app: AppHandle) -> AppResult<BootResult> {
    // ADR-054: the boot stage is state, not an event. Wait (bounded) for the
    // lane that owns this generation to publish `Ready` — this replaces the
    // PREBOOT mutex block. A generation that moved on (vault switch /
    // reindex under load) falls through to an inline compute for the current
    // vault, exactly as the cleared PREBOOT slot did.
    let arrival_ms = crate::process_uptime_ms().unwrap_or(0);
    let wait_start = Instant::now();
    let entry_generation = state.indexing_generation.load(Ordering::SeqCst);
    if let Some(ready) = wait_for_ready(state.inner(), entry_generation) {
        return Ok(serve_ready(ready, arrival_ms, wait_start.elapsed()));
    }

    // No lane owns this generation (preboot spawn failed / superseded):
    // compute inline. `perform_boot` settles the stage itself.
    let mut result = perform_boot(state.inner(), &app)?;
    result
        .timings
        .insert("process_to_invoke".into(), arrival_ms * 1000);
    result.timings.insert(
        "invoke_wait_on_stage_us".into(),
        wait_start.elapsed().as_micros() as u64,
    );
    stamp_ui_marks(&mut result.timings);
    log_boot_timeline(&result.status, &result.timings);
    Ok(slim(result))
}

/// Bounded wait for `Ready { generation >= entry_generation }` (ADR-054
/// invariant 2: commands read state, and the wait closes the race where the
/// invoke beats the lane).
// ponytail: 10 s cap, 1 ms poll. The lane's pipeline holds no unbounded wait
/// (the filesystem walk lives on the loader thread, not the boot lane), so
/// expiry means a wedged lane — falling through to an inline compute is the
/// self-heal, and publish_ready's generation guard keeps it from clobbering.
fn wait_for_ready(state: &AppState, entry_generation: u64) -> Option<Arc<BootResult>> {
    const CAP: Duration = Duration::from_secs(10);
    const POLL: Duration = Duration::from_millis(1);
    let start = Instant::now();
    loop {
        if let Some(ready) = state.ready_boot(entry_generation) {
            return Some(ready);
        }
        // Wait only while the lane that claimed OUR generation is still
        // running. A generation bump means a newer lane owns the boot — its
        // pipeline is longer (a vault switch walks the tree inline), so
        // compute for the current vault instead of waiting it out.
        let owns_generation = state.indexing_generation.load(Ordering::SeqCst) == entry_generation;
        let lane_running = matches!(state.booting_generation(), Some(g) if g >= entry_generation);
        if !owns_generation || !lane_running {
            // Last look: the lane may have settled between the checks above.
            return state.ready_boot(entry_generation);
        }
        if start.elapsed() >= CAP {
            return None;
        }
        std::thread::sleep(POLL);
    }
}

/// Stamp the invoke-arrival marks onto a `Ready` result and return it. The
/// stage keeps the lane's original timings — the next invoke re-stamps, so
/// every report stays spawn-relative.
fn serve_ready(ready: Arc<BootResult>, arrival_ms: u64, waited: Duration) -> BootResult {
    let mut result = (*ready).clone();
    result
        .timings
        .insert("process_to_invoke".into(), arrival_ms * 1000);
    result
        .timings
        .insert("invoke_wait_on_stage_us".into(), waited.as_micros() as u64);
    stamp_ui_marks(&mut result.timings);
    log_boot_timeline(&result.status, &result.timings);
    slim(result)
}

/// Strip the flat tree from an invoke response. A 25k-row tree is ~5 MB of
/// JSON — serialize + WebKit IPC + JS parse alone measured ~198 ms on the
/// invoke critical path (no-vault control: 19 ms). The tree rides the
/// stage's generation-keyed bytes (`get_vault_tree`), never the result, so
/// every invoke path slims: `boot`, `set_vault`, and the `Ready` carry.
pub(crate) fn slim(mut r: BootResult) -> BootResult {
    r.timings
        .insert("tree_rows_omitted".into(), r.tree.len() as u64);
    r.tree = Vec::new();
    r
}

/// Spawn-relative UI bring-up marks for the TTI report (see lib.rs).
/// Values are time since PROCESS_START (µs), not elapsed-since-mark —
/// stamped at invoke so the cached-preboot path reports them too.
fn stamp_ui_marks(timings: &mut std::collections::HashMap<String, u64>) {
    for (key, us) in collect_ui_marks() {
        timings.insert(key, us);
    }
}

/// Current spawn-relative UI marks (µs since PROCESS_START). Safe to call
/// again at report-write time — page_load/focus can land after `boot` returns.
pub fn collect_ui_marks() -> Vec<(String, u64)> {
    let mut out = Vec::new();
    for (key, mark) in [
        ("rust:setup_enter", &crate::SETUP_ENTER),
        ("rust:setup_exit", &crate::SETUP_EXIT),
        ("rust:window_ready", &crate::WINDOW_READY),
        ("rust:page_load_started", &crate::PAGE_LOAD_STARTED),
        ("rust:page_load_finished", &crate::PAGE_LOAD_FINISHED),
        ("rust:window_mapped", &crate::WINDOW_MAPPED),
        ("rust:window_shown", &crate::WINDOW_SHOWN),
    ] {
        if let Some(t) = mark.get() {
            if let Some(us) = crate::since_spawn(t) {
                out.push((key.to_string(), us));
            }
        }
    }
    out
}

/// TTI report helper: re-read UI marks after first paint so late events
/// (`page_load_finished`, focus) appear even when they beat the `boot` return.
#[tauri::command]
pub fn get_tti_marks() -> HashMap<String, u64> {
    collect_ui_marks().into_iter().collect()
}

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
fn spawn_background_cache_load(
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
                        crate::core::indexing::start_fused_indexing(&state, &app, vault_path, paths, Vec::new());
                    }
                }
            }
        });
}

/// The full boot pipeline. Shared by the `boot` command and the speculative
/// preboot thread (ADR-020).
fn perform_boot(state: &AppState, app: &AppHandle) -> AppResult<BootResult> {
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
    let generation = state.indexing_generation.load(Ordering::SeqCst);
    // This pipeline IS the lane that owns the generation — claim the stage so
    // a second concurrent `boot` invoke waits on this lane instead of
    // computing alongside it (the old PREBOOT mutex serialized them). The
    // preboot lane already claimed; the same-generation claim is idempotent,
    // and a superseded claim is a no-op whose result the guards below drop.
    state.claim_booting(generation);

    let t = Instant::now();
    let config = load_config(app);
    phase(&mut timings, "rust:load_config", t);

    if state.indexing_generation.load(Ordering::SeqCst) != generation {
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
            *state
                .vault_path
                .write()
                .map_err(|_| AppError::LockPoisoned("vault path"))? = None;
            // No loader lane exists for a no-vault boot, so the pipeline
            // settles the stage itself (ADR-054): readiness = this result.
            let result = BootResult {
                vault_path: None,
                note_count: 0,
                status: "no_vault".into(),
                tree: Vec::new(),
                settings: config.settings,
                workspace: Default::default(),
                timings,
                indexing: false,
            };
            state.publish_ready(generation, Arc::new(result.clone()));
            return Ok(result);
        }
    };

    // Re-check after path resolution: a set_vault / reindex that bumped the
    // generation between the first check and the first state write must not be
    // clobbered by the writes below.
    if state.indexing_generation.load(Ordering::SeqCst) != generation {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    *state
        .vault_path
        .write()
        .map_err(|_| AppError::LockPoisoned("vault path"))? = Some(vault_path.clone());

    // Ensure the vault directory still exists.
    if !Path::new(&vault_path).is_dir() {
        // Same no-loader-lane settle as the config branch above.
        let result = BootResult {
            vault_path: None,
            note_count: 0,
            status: "no_vault".into(),
            tree: Vec::new(),
            settings: config.settings,
            workspace: Default::default(),
            timings,
            indexing: false,
        };
        state.publish_ready(generation, Arc::new(result.clone()));
        return Ok(result);
    }

    if let Ok(mut g) = state.app_handle.write() {
        if g.is_none() {
            *g = Some(app.clone());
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
            })?;
    }
    phase_duration(&mut timings, "rust:watcher_setup", t.elapsed());

    // Drop the old IndexWriter up front so its tantivy lockfile is released
    // before building the new SearchState.
    if let Ok(mut search_guard) = state.search.write() {
        *search_guard = None;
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
    if state.indexing_generation.load(Ordering::SeqCst) != generation {
        phase(&mut timings, "rust:boot_total", boot_start);
        return Ok(superseded_boot(timings));
    }

    // ADR-046: Two-tier boot — branch on cache state. Mode 1 (warm): cached
    // count + background populate, instant boot. Mode 2 (cold): return
    // immediately; the background loader walks and indexes.
    if let Some(note_count) = cached_count {
        // ── Mode 1: warm cache hit → background deserialization, instant boot (<100ms) ──
        let t = Instant::now();
        let workspace = load_workspace(&vault_path);
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        let result = BootResult {
            vault_path: Some(vault_path.clone()),
            note_count: note_count as usize,
            status: "loaded_cache".into(),
            tree: Vec::new(),
            settings: config.settings,
            workspace,
            timings,
            indexing: false,
        };
        // The loader settles the stage when the redb-derived tree bytes are
        // published — the result rides along for that publish.
        spawn_background_cache_load(
            app.clone(),
            vault_path,
            generation,
            Arc::new(result.clone()),
        );
        Ok(result)
    } else {
        // ── Mode 2: cold boot (no cache) → background walk + fused indexing ──
        let t = Instant::now();
        let workspace = load_workspace(&vault_path);
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        let result = BootResult {
            vault_path: Some(vault_path.clone()),
            note_count: 0,
            status: "cold_boot".into(),
            tree: Vec::new(),
            settings: config.settings,
            workspace,
            timings,
            indexing: true,
        };
        // Tier 2: fused background indexer (parse once → NoteGraph + Tantivy).
        // It walks the vault itself, so nothing here touches the filesystem.
        spawn_background_cache_load(
            app.clone(),
            vault_path,
            generation,
            Arc::new(result.clone()),
        );
        Ok(result)
    }
}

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
        basalt_vault::encode_flat_tree_binary(vault_path, &tree),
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
    if let Ok(search_state) = basalt_search::SearchState::open_fast(&index_dir, paths) {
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
pub fn set_vault(
    path: String,
    state: State<AppState>,
    app: tauri::AppHandle,
) -> AppResult<BootResult> {
    let clean_path = basalt_types::path_utils::sanitize_path_for_fs(&path);
    let root = basalt_types::path_utils::canonicalize(&clean_path)
        .map_err(AppError::InvalidVaultPath)?;

    if !root.is_dir() {
        return Err(AppError::Validation("path is not a directory".to_string()));
    }

    // Own the generation from here on: cancels any in-flight fused indexer /
    // mtime sync for the previous vault, and arms perform_boot's staleness
    // guard against a preboot thread still running for the old vault. ADR-054:
    // the bump also retires every readiness device for the old generation —
    // its stage entries, tree bytes and pending events are all generation-keyed
    // and stop being served the moment this value moves.
    state.indexing_generation.fetch_add(1, Ordering::SeqCst);
    let generation = state.indexing_generation.load(Ordering::SeqCst);

    let vault_path = root.to_string_lossy().to_string();

    *state
        .vault_path
        .write()
        .map_err(|_| AppError::LockPoisoned("vault path"))? = Some(vault_path.clone());

    update_last_vault(&app, &vault_path);

    // (Re-)start the watcher.
    start_watcher(&state, &vault_path, &app)?;
    start_search_flusher(&state);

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
            let workspace = crate::workspace::load_workspace(&vault_path);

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
            basalt_vault::encode_flat_tree_binary(&vault_path, &tree),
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
        let workspace = crate::workspace::load_workspace(&vault_path);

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

        if !paths.is_empty() {
            crate::core::indexing::start_fused_indexing(&state, &app, vault_path.clone(), paths, Vec::new());
        }

        state.publish_ready(generation, Arc::new(boot_result.clone()));
        Ok(boot_result)
        }
    }
}

/// Returns the default parent directory for a new vault (e.g. ~/Documents or ~).
#[tauri::command]
pub fn get_default_vault_parent(app: AppHandle) -> Option<String> {
    crate::platform::get_default_vault_parent(&app)
}

#[cfg(test)]
#[path = "boot_tests.rs"]
pub(crate) mod tests;

/// Create a new vault folder with an initial note and immediately set it as the active vault.
#[tauri::command]
pub fn create_new_vault(
    parent_path: String,
    name: String,
    state: State<AppState>,
    app: AppHandle,
) -> AppResult<BootResult> {
    let vault_dir = crate::platform::create_vault_folder(&parent_path, &name, &app)?;
    set_vault(vault_dir.to_string_lossy().to_string(), state, app)
}
