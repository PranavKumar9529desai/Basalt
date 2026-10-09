use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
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

/// Speculative parallel-boot cache (ADR-020 move 1): the setup thread runs
/// the full boot pipeline while the webview loads; the `boot` invoke serves
/// the cached result. The mutex guard is HELD during computation so a boot
/// invoke arriving mid-compute blocks here instead of duplicating the work.
static PREBOOT: OnceLock<Mutex<Option<BootResult>>> = OnceLock::new();

fn preboot_mutex() -> &'static Mutex<Option<BootResult>> {
    PREBOOT.get_or_init(|| Mutex::new(None))
}

/// Flat-tree walk started at `setup()` entry — before the expensive webview
/// window build — so `perform_boot` never serializes the walk (340–450 ms at
/// 25k notes) against the `boot` invoke. Holds (tree, file count, walk
/// duration) once finished; `take_prewalked_tree` consumes it.
static TREE_WALK: OnceLock<Mutex<Option<(Vec<basalt_vault::FlatTreeNode>, usize, Duration)>>> =
    OnceLock::new();

/// Kicks the flat-tree walk off as soon as the vault path is known.
/// Idempotent; a second call while the first is running is a no-op.
pub fn start_tree_walk(vault_path: String) {
    let slot = TREE_WALK.get_or_init(|| Mutex::new(None));
    {
        let guard = match slot.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if guard.is_some() {
            return;
        }
    }
    let _ = std::thread::Builder::new()
        .name("tree-walk".into())
        .spawn(move || {
            let started = Instant::now();
            let tree = fast_scan_flat_tree(Path::new(&vault_path));
            let elapsed = started.elapsed();
            let file_count = tree
                .iter()
                .filter(|n| n.kind == basalt_vault::NodeKind::File)
                .count();
            let mut guard = match slot.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            *guard = Some((tree, file_count, elapsed));
        });
}

/// Consumes the pre-started walk result, recording its duration as
/// `rust:build_flat_tree` and marking `rust:tree_walk_prestarted`. `None` when
/// the walk is still running (or never started) — callers fall back to walking
/// inline.
fn take_prewalked_tree(
    timings: &mut HashMap<String, u64>,
) -> Option<(Vec<basalt_vault::FlatTreeNode>, usize)> {
    let slot = TREE_WALK.get_or_init(|| Mutex::new(None));
    let mut guard = match slot.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    guard.take().map(|(tree, file_count, elapsed)| {
        phase_duration(timings, "rust:build_flat_tree", elapsed);
        timings.insert("rust:tree_walk_prestarted".into(), 1);
        (tree, file_count)
    })
}

/// Walks the vault tree synchronously, recording `rust:build_flat_tree`.
fn walk_tree_now(
    vault_path: &str,
    timings: &mut HashMap<String, u64>,
) -> (Vec<basalt_vault::FlatTreeNode>, usize) {
    let started = Instant::now();
    let tree = fast_scan_flat_tree(Path::new(vault_path));
    let elapsed = started.elapsed();
    let file_count = tree
        .iter()
        .filter(|n| n.kind == basalt_vault::NodeKind::File)
        .count();
    phase_duration(timings, "rust:build_flat_tree", elapsed);
    (tree, file_count)
}

/// Runs the boot pipeline off the command path; called from `setup()`.
/// Locks `PREBOOT` for the duration — see above.
pub fn run_preboot(app: AppHandle) {
    let mut guard = match preboot_mutex().lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    let state = app.state::<AppState>();
    let result = match perform_boot(&state, &app) {
        Ok(r) => {
            log_boot_timeline(&r.status, &r.timings);
            r
        }
        Err(e) => {
            eprintln!("[boot] preboot failed: {e}");
            BootResult {
                vault_path: None,
                note_count: 0,
                status: format!("boot_error:{e}"),
                tree: Vec::new(),
                settings: Default::default(),
                workspace: Default::default(),
                timings: Default::default(),
                indexing: false,
            }
        }
    };
    *guard = Some(result);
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
    // True spawn→invoke arrival: when served from the preboot cache, the
    // `process_to_invoke` stamp inside was recorded when the PREBOOT thread
    // started (≈ process spawn), not when this webview invoke arrived. Stamp
    // the real arrival here so the frontend's "spawn → painted" estimate is
    // exact even when the webview was the slow part.
    let arrival_ms = crate::process_uptime_ms().unwrap_or(0);
    let lock_start = Instant::now();

    // Serve the speculative preboot result when available. If the preboot
    // thread is still computing, this lock BLOCKS until it finishes — never
    // double work. Poison recovery falls through to inline compute.
    {
        let mut guard = match preboot_mutex().lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(mut pre) = guard.take() {
            pre.timings
                .insert("process_to_invoke".into(), arrival_ms * 1000);
            pre.timings.insert(
                "invoke_wait_on_preboot_us".into(),
                lock_start.elapsed().as_micros() as u64,
            );
            stamp_ui_marks(&mut pre.timings);
            log_boot_timeline(&pre.status, &pre.timings);
            return Ok(slim(pre));
        }
        // None: preboot never ran (e.g. thread spawn failed) — fall through.
    }
    let mut result = perform_boot(state.inner(), &app)?;
    result
        .timings
        .insert("process_to_invoke".into(), arrival_ms * 1000);
    result.timings.insert(
        "invoke_wait_on_preboot_us".into(),
        lock_start.elapsed().as_micros() as u64,
    );
    stamp_ui_marks(&mut result.timings);
    log_boot_timeline(&result.status, &result.timings);
    Ok(slim(result))
}

/// Strip the flat tree from the `boot` IPC response. A 25k-row tree is ~5 MB
/// of JSON — serialize + WebKit IPC + JS parse alone measured ~198 ms on the
/// invoke critical path (no-vault control: 19 ms). The sidebar hydrates via
/// `get_vault_tree` after first paint (`useVaultTree` refresh on empty seed).
/// `set_vault` still returns the full tree — vault-switch is not on the TTI path.
fn slim(mut r: BootResult) -> BootResult {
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
/// cache (`VaultDb` / redb, ADR-060) and initialize search + mtime sync off
/// the TTI critical path. Only a cheap header check ran on the boot path.
fn spawn_background_cache_load(app: AppHandle, vault_path: String) {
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
                    }
                    crate::core::indexing::start_background_mtime_sync(
                        &state,
                        &app,
                        vault_path,
                        known_mtimes,
                    );
                }
                Err(e) => {
                    eprintln!("[cache] background load failed ({e}), falling back to cold indexing");
                    let tree = fast_scan_flat_tree(Path::new(&vault_path));
                    let paths: Vec<String> = tree
                        .into_iter()
                        .filter(|n| n.kind == basalt_vault::NodeKind::File)
                        .map(|n| n.path)
                        .collect();
                    if !paths.is_empty() {
                        crate::core::indexing::start_fused_indexing(&state, &app, vault_path, paths);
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

    let t = Instant::now();
    let config = load_config(app);
    phase(&mut timings, "rust:load_config", t);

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
            return Ok(BootResult {
                vault_path: None,
                note_count: 0,
                status: "no_vault".into(),
                tree: Vec::new(),
                settings: config.settings,
                workspace: Default::default(),
                timings,
                indexing: false,
            });
        }
    };

    *state
        .vault_path
        .write()
        .map_err(|_| AppError::LockPoisoned("vault path"))? = Some(vault_path.clone());

    // Ensure the vault directory still exists.
    if !Path::new(&vault_path).is_dir() {
        return Ok(BootResult {
            vault_path: None,
            note_count: 0,
            status: "no_vault".into(),
            tree: Vec::new(),
            settings: config.settings,
            workspace: Default::default(),
            timings,
            indexing: false,
        });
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

    // The flat tree walk was started in setup() (before the webview window
    // build) — see start_tree_walk. Consume it here; if it is still running,
    // walk inline rather than gating boot on the remaining walk time.
    let (tree, note_count) = match take_prewalked_tree(&mut timings) {
        Some(v) => v,
        None => walk_tree_now(&vault_path, &mut timings),
    };

    // Fast header check: does a valid redb cache exist? The full vault
    // deserialization happens on a background thread so warm boot TTI stays
    // under 100ms.
    let has_cache = {
        let t = Instant::now();
        let valid = crate::cache::has_valid_cache(app, &vault_path);
        phase(&mut timings, "rust:cache_header_check", t);
        valid
    };

    // ADR-046: Two-tier boot — branch on cache state. Mode 1 (warm): valid
    // binary cache → background deserialization, instant boot. Mode 2 (cold):
    // no/corrupt cache → fast scan + background fused indexing.
    if has_cache {
        // ── Mode 1: warm cache hit → background deserialization, instant boot (<100ms) ──
        spawn_background_cache_load(app.clone(), vault_path.clone());

        let tree_bytes = basalt_vault::encode_flat_tree_binary(&vault_path, &tree);
        if let Ok(mut guard) = state.cached_tree.lock() {
            *guard = Some((vault_path.clone(), tree_bytes));
        }

        let t = Instant::now();
        let workspace = load_workspace(&vault_path);
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        Ok(BootResult {
            vault_path: Some(vault_path),
            note_count,
            status: "loaded_cache".into(),
            tree,
            settings: config.settings,
            workspace,
            timings,
            indexing: false,
        })
    } else {
        // ── Mode 2: cold boot (no cache) → fast scan + background indexing ──
        // Tier 1: fast scan only (<30ms, no vault population, no file content reads)
        let tree_bytes = basalt_vault::encode_flat_tree_binary(&vault_path, &tree);
        if let Ok(mut guard) = state.cached_tree.lock() {
            *guard = Some((vault_path.clone(), tree_bytes));
        }

        // Collect all note paths from the walk for the search indexer.
        let paths: Vec<String> = tree
            .iter()
            .filter(|n| n.kind == basalt_vault::NodeKind::File)
            .map(|n| n.path.clone())
            .collect();
        let note_count = paths.len();

        let t = Instant::now();
        let index_dir = crate::cache::search_index_dir(app, &vault_path);
        let search_state = match basalt_search::SearchState::open_fast(&index_dir, paths.clone()) {
            Ok(s) => Some(s),
            Err(e) => {
                eprintln!("[boot] fast search init failed: {e}");
                None
            }
        };

        if let Ok(mut search_guard) = state.search.write() {
            *search_guard = search_state;
        }
        phase(&mut timings, "rust:search_init_fast", t);

        let t = Instant::now();
        let workspace = load_workspace(&vault_path);
        phase(&mut timings, "rust:load_workspace", t);

        phase(&mut timings, "rust:boot_total", boot_start);

        // Tier 2: fused background indexer (parse once → NoteGraph + Tantivy)
        if !paths.is_empty() {
            crate::core::indexing::start_fused_indexing(state, app, vault_path.clone(), paths);
        }

        Ok(BootResult {
            vault_path: Some(vault_path),
            note_count,
            status: "cold_boot".into(),
            tree,
            settings: config.settings,
            workspace,
            timings,
            indexing: true,
        })
    }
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

    // Any speculative preboot result is now stale — the user switched vaults.
    if let Ok(mut guard) = preboot_mutex().lock() {
        *guard = None;
    }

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

    // Cache restore and tree enumeration do not depend on each other.
    let tree_path = vault_path.clone();
    let tree_handle = std::thread::spawn(move || fast_scan_flat_tree(Path::new(&tree_path)));

    // ADR-046: Two-tier set_vault — branch on cache state.
    // The load itself validates the cache; avoid a second full bincode decode.
    let has_cache = crate::cache::has_valid_cache(&app, &vault_path);

    if has_cache {
        // ── Mode 1: warm cache → background deserialization, instant switch (<100ms) ──
        spawn_background_cache_load(app.clone(), vault_path.clone());

        let tree = tree_handle
            .join()
            .map_err(|_| AppError::Other("flat tree worker panicked".into()))?;
        let note_count = tree
            .iter()
            .filter(|n| n.kind == basalt_vault::NodeKind::File)
            .count();
        let config = load_config(&app);
        let workspace = crate::workspace::load_workspace(&vault_path);

        let tree_bytes = basalt_vault::encode_flat_tree_binary(&vault_path, &tree);
        if let Ok(mut guard) = state.cached_tree.lock() {
            *guard = Some((vault_path.clone(), tree_bytes));
        }

        let boot_result = BootResult {
            vault_path: Some(vault_path),
            note_count,
            status: "loaded_cache".into(),
            tree,
            settings: config.settings,
            workspace,
            timings: HashMap::new(),
            indexing: false,
        };

        // Cache the result in PREBOOT so immediate router.invalidate() resolves in 0ms
        if let Ok(mut guard) = preboot_mutex().lock() {
            *guard = Some(boot_result.clone());
        }

        Ok(slim(boot_result))
    } else {
        // ── Mode 2: cold boot → fast scan + fused background indexing ──
        let tree = tree_handle
            .join()
            .map_err(|_| AppError::Other("flat tree worker panicked".into()))?;

        let tree_bytes = basalt_vault::encode_flat_tree_binary(&vault_path, &tree);
        if let Ok(mut guard) = state.cached_tree.lock() {
            *guard = Some((vault_path.clone(), tree_bytes));
        }

        let paths: Vec<String> = tree
            .iter()
            .filter(|n| n.kind == basalt_vault::NodeKind::File)
            .map(|n| n.path.clone())
            .collect();

        let note_count = paths.len();

        // Initialise the search index.
        {
            use crate::cache::search_index_dir;
            use basalt_search::SearchState;

            let index_dir = search_index_dir(&app, &vault_path);

            if let Ok(mut search_guard) = state.search.write() {
                *search_guard = None;
            }

            let search_state = match SearchState::open_fast(&index_dir, paths.clone()) {
                Ok(s) => Some(s),
                Err(e) => {
                    eprintln!("[set_vault] search index fast open failed: {e}");
                    None
                }
            };

            if let Ok(mut search_guard) = state.search.write() {
                *search_guard = search_state;
            }
        }

        if !paths.is_empty() {
            crate::core::indexing::start_fused_indexing(&state, &app, vault_path.clone(), paths);
        }

        let config = load_config(&app);
        let workspace = crate::workspace::load_workspace(&vault_path);

        let boot_result = BootResult {
            vault_path: Some(vault_path),
            note_count,
            status: "cold_boot".into(),
            tree,
            settings: config.settings,
            workspace,
            timings: HashMap::new(),
            indexing: true,
        };

        if let Ok(mut guard) = preboot_mutex().lock() {
            *guard = Some(boot_result.clone());
        }

        Ok(slim(boot_result))
    }
}

/// Returns the default parent directory for a new vault (e.g. ~/Documents or ~).
#[tauri::command]
pub fn get_default_vault_parent(app: AppHandle) -> Option<String> {
    crate::platform::get_default_vault_parent(&app)
}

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
