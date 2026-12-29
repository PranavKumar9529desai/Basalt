use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;

pub mod cache_loader;
pub mod perform;
pub mod set_vault;

use perform::perform_boot;

/// Runs the boot pipeline off the command path; called from `setup()`.
///
/// ADR-038: the pipeline is a LANE over the shared boot stage, not a mutex
/// slot. `setup()` claims the stage before this thread exists, so a `boot`
/// invoke can arrive before the lane starts without double-computing; the
/// lane (or `perform_boot` itself for a no-vault boot) publishes `Ready`
/// when the result and the tree bytes are both in place. A pipeline
/// superseded by a vault switch simply never publishes — the generation
/// guard inside `publish_ready` drops it.
pub fn run_preboot() {
    let generation = crate::get_state().current_generation();
    run_preboot_for_generation(generation);
}

/// Runs preboot only if `generation` is still the live generation (ADR-038),
/// so a vault switch, clear-vault, or respawn occurring before the spawned
/// thread begins cannot run a stale boot or clobber the newer lane's stage.
pub fn run_preboot_for_generation(generation: u64) {
    let state = crate::get_state();
    if state.current_generation() != generation {
        return;
    }
    // No-op when setup() already claimed this generation; false only when a
    // newer lane claimed first, in which case perform_boot's guards bail.
    state.claim_booting(generation);
    if state.current_generation() != generation {
        return;
    }
    let result = match perform_boot(state) {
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
    // Warm/cold lanes moved `result` into the cache-loader thread, which is
    // the sole publisher of `Ready` — after the BTRE v4 tree bytes land.
    // no_vault published directly inside `perform_boot`. Letting preboot
    // publish here raced the loader and could mark the stage ready while
    // `get_vault_tree` still had to walk disk.
    drop(result);
}

/// Run non-essential WorkspaceDb maintenance off the synchronous boot path.
/// Generation-fenced so a vault switch cancels maintenance for the old vault.
pub(super) fn run_post_boot_maintenance(
    session: &crate::core::session::VaultSession,
    token: &basalt_types::GenerationToken,
) {
    if token.is_stale() || session.token != *token {
        return;
    }
    if let Some(db) = session.current_workspace_db() {
        match db.purge_expired_versions(crate::commands::recovery::RECOVERY_KEEP_SECS) {
            Ok(purged) if purged > 0 => {
                let _ = db.compact();
            }
            Ok(_) => {}
            Err(error) => eprintln!("[recovery] expired-version purge failed: {error}"),
        }
    }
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
        workspace_recovery: None,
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

#[derive(Serialize, Clone, ts_rs::TS)]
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
    #[ts(type = "Record<string, unknown>")]
    pub settings: std::collections::HashMap<String, serde_json::Value>,
    /// Per-vault workspace state from .basalt/workspace.redb (Tier 3: vault-local)
    pub workspace: basalt_types::WorkspaceSnapshot,
    /// Prior durable workspace snapshot record from the redb recovery table,
    /// used as last-known-good layout fallback when the live layout is invalid.
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_recovery: Option<basalt_types::WorkspaceSnapshot>,
    /// Vault-scoped settings, Tier 2 per ADR-030 §6 (ADR-083 §2.1); empty for
    /// no-vault boots. The frontend merges this over the global tier.
    #[ts(type = "Record<string, unknown>")]
    pub vault_settings: std::collections::HashMap<String, serde_json::Value>,
    /// Boot phase durations in µs (TTI instrumentation, ADR-009). Frontend
    /// merges these with its own performance marks into the TTI report.
    #[ts(type = "Record<string, number>")]
    pub timings: HashMap<String, u64>,
    /// ADR-046: `true` when Tier 2 background indexing is in progress.
    /// The frontend uses this to show the search banner and graph progress
    pub indexing: bool,
    /// Pre-compiled custom theme CSS + active snippets from redb.
    pub theme_bundle: Option<String>,
}

pub fn boot(state: &AppState) -> AppResult<BootResult> {
    // ADR-038: the boot stage is state, not an event. Wait (bounded) for the
    // lane that owns this generation to publish `Ready` — this replaces the
    // PREBOOT mutex block. A generation that moved on (vault switch /
    // reindex under load) falls through to an inline compute for the current
    // vault, exactly as the cleared PREBOOT slot did.
    let arrival_ms = crate::process_uptime_ms().unwrap_or(0);
    let wait_start = Instant::now();
    let entry_generation = state.current_generation();
    if let Some(ready) = wait_for_ready(state, entry_generation) {
        return Ok(serve_ready(ready, arrival_ms, wait_start.elapsed()));
    }

    // No lane owns this generation (preboot spawn failed / superseded):
    // compute inline. `perform_boot` settles the stage itself.
    let mut result = perform_boot(state)?;
    result
        .timings
        .insert("process_to_invoke".into(), arrival_ms * 1000);
    result.timings.insert(
        "invoke_wait_on_stage_us".into(),
        wait_start.elapsed().as_micros() as u64,
    );
    log_boot_timeline(&result.status, &result.timings);
    Ok(slim(result))
}

/// Bounded wait for `Ready { generation >= entry_generation }` (ADR-038
/// invariant 2: commands read state, and the wait closes the race where the
/// invoke beats the lane). Wakes on the boot-stage condition variable; no
/// periodic polling while the lane is healthy.
// ponytail: 10 s cap. The lane's pipeline holds no unbounded wait (the
// filesystem walk lives on the loader thread, not the boot lane), so expiry
// means a wedged lane — falling through to an inline compute is the self-heal,
// and publish_ready's generation guard keeps it from clobbering.
fn wait_for_ready(state: &AppState, entry_generation: u64) -> Option<Arc<BootResult>> {
    const CAP: Duration = Duration::from_secs(10);
    let start = Instant::now();
    let mut guard = state.boot_wait_lock.lock();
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
        let elapsed = start.elapsed();
        if elapsed >= CAP {
            return None;
        }
        state.boot_wait_cv.wait_for(&mut guard, CAP - elapsed);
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
    log_boot_timeline(&result.status, &result.timings);
    slim(result)
}

/// Strip the flat tree from an invoke response. A 25k-row tree is ~5 MB of
/// JSON — serialize + webview IPC + JS parse alone measured ~198 ms on the
/// invoke critical path (no-vault control: 19 ms). The tree rides the
/// stage's generation-keyed bytes (`get_vault_tree`), never the result, so
/// every invoke path slims: `boot`, `set_vault`, and the `Ready` carry.
pub(crate) fn slim(mut r: BootResult) -> BootResult {
    r.timings
        .insert("tree_rows_omitted".into(), r.tree.len() as u64);
    r.tree = Vec::new();
    r
}

/// Returns the default parent directory for a new vault (e.g. ~/Documents or ~).
pub fn get_default_vault_parent() -> Option<String> {
    crate::vault_dirs::get_default_vault_parent()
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
    state.bump_vault_epoch();
    drop(slot);
    crate::events::emit(
        "lifecycle::active-vault",
        serde_json::json!({ "path": null }),
    );
    true
}

/// Compare-and-swap the active session under its write guard, publishing the
/// session's vault-tier settings and disarming the replaced session in the same
/// critical section.
///
/// A boot / vault-switch lane that lost the generation race must never install
/// its session: the swap is the last destructive step and would replace the
/// newer vault's session with a stale one. On mismatch the new session is
/// dropped, the previously installed session stays in place, and `previous` is
/// not cancelled — that would leave the survivor without its watcher. The
/// settings are written while the slot is still held, so a later switch either
/// happens first (our token is stale, nothing is written) or after us (it
/// overwrites the cache with its own values).
pub(super) fn install_session_for_token(
    state: &AppState,
    token: &basalt_types::GenerationToken,
    new_session: Arc<crate::core::session::VaultSession>,
    previous: Option<Arc<crate::core::session::VaultSession>>,
    vault_settings: std::collections::HashMap<String, serde_json::Value>,
) -> bool {
    let mut slot = state.session.write();
    if token.is_stale() || new_session.token != *token {
        return false;
    }
    let vault_path = new_session.path.to_string_lossy().to_string();
    *slot = Some(new_session);
    state.load_vault_settings_cache(vault_settings);
    state.bump_vault_epoch();
    if let Some(previous) = previous {
        previous.cancel();
    }
    drop(slot);
    crate::events::emit(
        "lifecycle::active-vault",
        serde_json::json!({ "path": vault_path }),
    );
    true
}

/// Close the active vault session and return the backend to its no-vault
/// state: supersede any in-flight boot/switch lane, drop and cancel the active
/// `VaultSession`, clear vault-tier state, advance the Rust `vaultEpoch`, and
/// announce `lifecycle::active-vault(null)` to Main. Idempotent when no
/// session is installed.
pub fn clear_vault(state: &AppState) -> AppResult<()> {
    state.generation_source.bump();
    state.notify_boot_waiters();
    let previous = {
        let mut slot = state.session.write();
        let previous = slot.take();
        state.clear_vault_settings_cache();
        state.bump_vault_epoch();
        previous
    };
    if let Some(previous) = previous {
        previous.cancel();
    }
    state.invalidate_tree_cache();
    crate::events::emit(
        "lifecycle::active-vault",
        serde_json::json!({ "path": null }),
    );
    Ok(())
}

/// Create a new vault folder with an initial note and immediately set it as the active vault.
pub async fn create_new_vault(
    state: &AppState,
    args: crate::commands::args::CreateNewVaultArgs,
) -> AppResult<BootResult> {
    let create_and_switch = |state: &AppState, args: crate::commands::args::CreateNewVaultArgs| {
        let vault_dir = crate::vault_dirs::create_vault_folder(&args.parent_path, &args.name)?;
        set_vault::set_vault_blocking(vault_dir.to_string_lossy().to_string(), state)
    };
    if std::ptr::eq(state, crate::get_state()) {
        let state = crate::get_state();
        return tokio::task::spawn_blocking(move || create_and_switch(state, args))
            .await
            .map_err(|e| {
                crate::error::AppError::Other(format!("create_new_vault task failed: {e}"))
            })?;
    }
    match tokio::runtime::Handle::try_current() {
        Ok(handle) if handle.runtime_flavor() == tokio::runtime::RuntimeFlavor::MultiThread => {
            tokio::task::block_in_place(|| create_and_switch(state, args))
        }
        _ => create_and_switch(state, args),
    }
}
