use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::host::{AppHandle, Manager, State};
use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;

pub mod cache_loader;
pub mod perform;
pub mod set_vault;

use perform::perform_boot;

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
    let generation = state.current_generation();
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
        vault_settings: Default::default(),
        workspace: Default::default(),
        timings,
        indexing: false,
        theme_bundle: None,
    }
}

/// Record a phase duration (µs) into the boot timings map.
fn phase(timings: &mut HashMap<String, u64>, name: &str, start: Instant) {
    timings.insert(name.to_string(), start.elapsed().as_micros() as u64);
}

fn phase_duration(timings: &mut HashMap<String, u64>, name: &str, duration: Duration) {
    timings.insert(name.to_string(), duration.as_micros() as u64);
}
/// One-line boot timeline to stdout (the `bun run dev` terminal). Prints every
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
    /// Per-vault workspace state from .basalt/workspace.redb (Tier 3: vault-local)
    pub workspace: basalt_types::WorkspaceSnapshot,
    /// Vault-scoped settings, Tier 2 per ADR-030 §6 (ADR-083 §2.1); empty for
    /// no-vault boots. The frontend merges this over the global tier.
    pub vault_settings: std::collections::HashMap<String, serde_json::Value>,
    /// Boot phase durations in µs (TTI instrumentation, ADR-017). Frontend
    /// merges these with its own performance marks into the TTI report.
    pub timings: HashMap<String, u64>,
    /// ADR-046: `true` when Tier 2 background indexing is in progress.
    /// The frontend uses this to show the search banner and graph progress
    pub indexing: bool,
    /// Pre-compiled custom theme CSS + active snippets from redb.
    pub theme_bundle: Option<String>,
}

pub fn boot(state: State<'_, AppState>, app: AppHandle) -> AppResult<BootResult> {
    // ADR-054: the boot stage is state, not an event. Wait (bounded) for the
    // lane that owns this generation to publish `Ready` — this replaces the
    // PREBOOT mutex block. A generation that moved on (vault switch /
    // reindex under load) falls through to an inline compute for the current
    // vault, exactly as the cleared PREBOOT slot did.
    let arrival_ms = crate::process_uptime_ms().unwrap_or(0);
    let wait_start = Instant::now();
    let entry_generation = state.current_generation();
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
        let owns_generation = state.current_generation() == entry_generation;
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
    // Rust window lifecycle marks were host-specific; in Electron,
    // window creation and renderer load timings are measured in the host/renderer process.
    Vec::new()
}

/// TTI report helper: re-read UI marks after first paint so late events
/// (`page_load_finished`, focus) appear even when they beat the `boot` return.
pub fn get_tti_marks() -> HashMap<String, u64> {
    collect_ui_marks().into_iter().collect()
}

/// Returns the default parent directory for a new vault (e.g. ~/Documents or ~).
pub fn get_default_vault_parent(app: AppHandle) -> Option<String> {
    crate::vault_dirs::get_default_vault_parent(&app)
}

#[cfg(test)]
#[path = "boot_tests.rs"]
pub(crate) mod tests;

/// Drop the active session only while `token` still names the live generation.
///
/// The no-vault branches are a session swap to `None`; like the install path
/// they must not run for a lane a vault switch has already superseded. The
/// settings cache is wiped under the same guard so a switch cannot install and
/// load its settings between the clear and the wipe.
pub(super) fn clear_session_if_current(
    state: &AppState,
    token: &basalt_types::GenerationToken,
) -> bool {
    let mut slot = state.session.write();
    if token.is_stale() {
        return false;
    }
    *slot = None;
    state.clear_vault_settings_cache();
    true
}

/// Compare-and-swap the active session under its write guard, publishing the
/// session's vault-tier settings in the same critical section.
///
/// A boot / vault-switch lane that lost the generation race must never install
/// its session: the swap is the last destructive step and would replace the
/// newer vault's session with a stale one. On mismatch the new session is
/// dropped and the previously installed session stays in place. The settings
/// are written while the slot is still held, so a later switch either happens
/// first (our token is stale, nothing is written) or after us (it overwrites
/// the cache with its own values).
pub(super) fn install_session_for_token(
    state: &AppState,
    token: &basalt_types::GenerationToken,
    new_session: Arc<crate::core::session::VaultSession>,
    vault_settings: std::collections::HashMap<String, serde_json::Value>,
) -> bool {
    let mut slot = state.session.write();
    if token.is_stale() || new_session.token != *token {
        return false;
    }
    *slot = Some(new_session);
    state.load_vault_settings_cache(vault_settings);
    true
}

/// Install a vault-switch session and disarm the session it replaced, but only
/// when the swap wins. A superseded switch must not cancel the survivor: that
/// would leave the live vault without its watcher or cancel flag.
pub(super) fn install_switch_session(
    state: &AppState,
    token: &basalt_types::GenerationToken,
    new_session: Arc<crate::core::session::VaultSession>,
    previous: Option<Arc<crate::core::session::VaultSession>>,
    vault_settings: std::collections::HashMap<String, serde_json::Value>,
) -> bool {
    if !install_session_for_token(state, token, new_session, vault_settings) {
        return false;
    }
    if let Some(previous) = previous {
        previous.cancel();
    }
    true
}

/// Create a new vault folder with an initial note and immediately set it as the active vault.
pub async fn create_new_vault(
    parent_path: String,
    name: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> AppResult<BootResult> {
    let vault_dir = crate::vault_dirs::create_vault_folder(&parent_path, &name, &app)?;
    set_vault::set_vault(vault_dir.to_string_lossy().to_string(), state, app).await
}
