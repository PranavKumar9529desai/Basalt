//! Plugin host lifecycle for the app (ADR-046).
//!
//! Boots the WASM plugin host against the current vault's `<vault>/.basalt/
//! plugins` directory and mediates access to it from commands. All ten seams
//! (vault, storage, net, prompt, registry, editor, search, events, metadata,
//! log) are real adapters wired in [`build_context`].
//!
//! Threading: the host holds wasmtime state and is `Send` (asserted in the
//! crate), so `AppState.plugins` keeps it behind a plain mutex. Plugin boots
//! and every host call run on a blocking thread (never on the async reactor);
//! the mutex guard is acquired *inside* the blocking closure, never across an
//! `.await`. Guest execution loans the per-plugin store out of the host so the
//! global lock is *not* held for the duration of a guest call (a blocking port
//! call like `ui::prompt` must not stall the rest of the host).

use parking_lot::{Mutex, MutexGuard};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use basalt_plugin_host::{GuestRun, LogPort, PluginConfig, PluginContext, PluginHost};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use self::ports::{
    AppEditorPort, AppEventsPort, AppMetadataPort, AppNetPort, AppPromptPort, AppRegistryAdapter,
    AppSearchPort, AppStoragePort, AppVaultPort, PluginPorts,
};

mod ports;

/// In-flight `ui::prompt` requests: prompt id → reply sender. The plugin's
/// WIT call blocks on the receiver while the webview modal is open; the
/// `plugin_ui_prompt_result` command resolves it from the UI thread. A prompt
/// whose webview never answers times out in the port (`recv_timeout`). The
/// wait runs on a loaned store (see [`execute_command_unlocked`]), so nothing
/// else is stalled while a prompt is pending.
#[derive(Default)]
pub struct PromptBridge {
    pending: Mutex<HashMap<u64, std::sync::mpsc::Sender<Option<String>>>>,
    next_id: AtomicU64,
}

impl PromptBridge {
    /// Park a reply channel; returns the prompt id carried on the webview event.
    pub fn register(&self, tx: std::sync::mpsc::Sender<Option<String>>) -> u64 {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.pending.lock().insert(id, tx);
        id
    }

    /// Complete a pending prompt from the webview. `None` = user cancelled.
    /// No-op for unknown / already-timed-out ids.
    pub fn resolve(&self, id: u64, value: Option<String>) {
        if let Some(tx) = self.pending.lock().remove(&id) {
            let _ = tx.send(value);
        }
    }

    /// Drop a parked entry without replying (timeout / emit failure / early
    /// error). No-op if already resolved.
    pub fn remove(&self, id: u64) {
        self.pending.lock().remove(&id);
    }
}

/// Booted host + the vault path it belongs to. Mirrors the app-state field so
/// the blocking boot closures can own a handle to it.
type HostSlot = Arc<Mutex<Option<(String, PluginHost)>>>;

/// Lock the plugin host slot for an operation. Single seam for every
/// app-side `with_host*` / guest-call entry point (acquired inside a blocking
/// closure, never across an await).
fn lock_host_slot(slot: &HostSlot) -> AppResult<MutexGuard<'_, Option<(String, PluginHost)>>> {
    Ok(slot.lock())
}

/// Run `ui::execute_command` for `command_id` without holding the host slot
/// during the guest call. The owning plugin's store is loaned out, the lock
/// released while the guest runs — a blocking port call (`ui::prompt`) inside
/// the guest then waits only on its own store — and re-installed on return.
pub fn execute_command_unlocked(slot: &HostSlot, command_id: &str) -> AppResult<()> {
    let mut call = {
        let mut guard = lock_host_slot(slot)?;
        let (_, host) = guard
            .as_mut()
            .ok_or_else(|| AppError::Other("plugin host not booted".into()))?;
        let owner = host
            .command_owner(command_id)
            .ok_or_else(|| AppError::Other(format!("no plugin owns command `{command_id}`")))?;
        host.take_guest_call(&owner).map_err(AppError::from)?
    };
    let run = call.run_command(command_id);
    let result = match &run {
        GuestRun::Done => Ok(()),
        GuestRun::Trapped(reason) => Err(AppError::Other(reason.clone())),
    };
    let mut guard = slot.lock();
    if let Some((_, host)) = guard.as_mut() {
        host.return_guest_call(call, run);
    }
    result
}

/// Deliver an event to every subscribed plugin, one at a time, without holding
/// the host slot during guest calls (same loan discipline as
/// [`execute_command_unlocked`]). A subscriber that is disabled, failed or
/// mid-call is skipped; a trapped subscriber is failed and detached while
/// delivery continues (T18 isolation).
pub fn dispatch_event_unlocked(slot: &HostSlot, event: &str, payload: &str) {
    let subscribers = {
        let mut guard = slot.lock();
        let Some((_, host)) = guard.as_mut() else {
            return;
        };
        host.subscribers_of(event)
    };
    for sub in subscribers {
        let mut call = {
            let mut guard = slot.lock();
            let Some((_, host)) = guard.as_mut() else {
                return;
            };
            match host.take_guest_call(&sub) {
                Ok(call) => call,
                Err(_) => continue, // disabled / failed / already executing
            }
        };
        let run = call.run_event(event, payload);
        if let GuestRun::Trapped(reason) = &run {
            eprintln!("[plugin] event `{event}` -> `{sub}` failed: {reason}");
        }
        let mut guard = slot.lock();
        if let Some((_, host)) = guard.as_mut() {
            host.return_guest_call(call, run);
        }
    }
}

/// Dispatch a batch of (event, payload) pairs to the booted plugin host on ONE
/// blocking task. The watcher delivers batches (its 100 ms debounce window):
/// one task per file queued a task per changed file on a bulk external change,
/// each locking the host slot in turn.
pub fn dispatch_events_async(
    plugins: HostSlot,
    active: Arc<AtomicBool>,
    events: Vec<(String, String)>,
) {
    if events.is_empty() || !active.load(Ordering::Acquire) {
        return;
    }
    let run = move || {
        if !active.load(Ordering::Acquire) {
            return;
        }
        for (event, payload) in events {
            dispatch_event_unlocked(&plugins, &event, &payload);
        }
    };
    // The OS watcher calls this from a plain notify thread, which has no Tokio
    // runtime; `spawn_blocking` would panic there. Use a dedicated thread in
    // that case and keep the async path for plugin/RPC callers.
    match tokio::runtime::Handle::try_current() {
        Ok(handle) => {
            handle.spawn_blocking(run);
        }
        Err(_) => {
            std::thread::spawn(run);
        }
    }
}

/// Plugins live next to the workspace state, under the vault's `.basalt/`
/// convention: `<vault>/.basalt/plugins/<id>/{manifest.json,plugin.wasm}`.
pub fn plugins_dir(vault_path: &str) -> PathBuf {
    Path::new(vault_path).join(".basalt").join("plugins")
}

/// Wasmtime compilation-cache config (ADR-038 §6): one shared cache under the
/// app cache dir, not per vault. Returns the config-file path when the file is
/// in place; callers fall back to `PluginConfig::default()` when it is not.
fn wasm_cache_config() -> Option<PathBuf> {
    let cache_dir = crate::core::paths::app_cache_dir().ok()?.join("wasm_cache");
    std::fs::create_dir_all(&cache_dir).ok()?;
    let config_path = cache_dir.join("wasmtime.toml");
    if !config_path.exists() {
        // Forward slashes keep the TOML basic string valid on Windows, where
        // display() would emit backslash escapes.
        let dir_toml = cache_dir.to_string_lossy().replace('\\', "/");
        let toml = format!("[cache]\ndirectory = \"{dir_toml}\"\n");
        std::fs::write(&config_path, toml).ok()?;
    }
    Some(config_path)
}

/// Severity-prefixed plugin log lines to the `bun run dev` terminal. Host crate
/// noise (boot failures, per-plugin init results) is already prefixed with the
/// plugin id; a `[plugin]` banner keeps it greppable while the app owns no log
/// service to route through.
#[derive(Debug, Default)]
pub struct AppLogPort;

impl LogPort for AppLogPort {
    fn info(&self, message: &str) {
        eprintln!("[plugin] INFO {message}");
    }
    fn warn(&self, message: &str) {
        eprintln!("[plugin] WARN {message}");
    }
    fn error(&self, message: &str) {
        eprintln!("[plugin] ERROR {message}");
    }
}

/// Port wiring for one boot: real vault/metadata/storage/search/net/events/registry adapters.
/// `ports` is cloned once per adapter — all fields are `Arc`s, so that is cheap.
fn build_context(plugins_dir: &Path, vault_root: &str, ports: &PluginPorts) -> PluginContext {
    let vault_root_path = Path::new(vault_root).to_path_buf();
    let real_vault_root = if vault_root.is_empty() {
        PathBuf::new()
    } else {
        std::fs::canonicalize(&vault_root_path).unwrap_or_default()
    };
    PluginContext {
        plugins_dir: plugins_dir.to_path_buf(),
        vault_root: vault_root_path,
        real_vault_root,
        registry: Arc::new(AppRegistryAdapter::new(ports.clone())),
        vault: Arc::new(AppVaultPort::new(ports.clone())),
        metadata: Arc::new(AppMetadataPort::new(ports.clone())),
        storage: Arc::new(AppStoragePort::new(vault_root.to_string())),
        log: Arc::new(AppLogPort),
        events: Arc::new(AppEventsPort::new(ports.clone())),
        editor: Arc::new(AppEditorPort::new(ports.clone())),
        search: Arc::new(AppSearchPort::new(ports.clone())),
        net: Arc::new(AppNetPort::default()),
        prompt: Arc::new(AppPromptPort::new(ports.clone())),
    }
}

pub fn current_vault(state: &AppState) -> AppResult<String> {
    state.vault_path_str().ok_or(AppError::NoVault)
}

/// Serializes host boot end-to-end: idempotency check → `PluginHost::boot` →
/// store. `dispatch_boot` (thread) and `ensure_booted` (spawn_blocking) are
/// both live on the warm path; without this, both pass the check-then-act
/// window before either stores — two full wasm compiles, one host discarded.
/// The host slot itself cannot be the lock: ports (events/registry) re-enter it
/// from inside guest calls, and `boot_blocking`'s own final store re-locks it
/// on the same thread, so holding it across `PluginHost::boot` self-deadlocks.
static BOOT_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Blocking host boot: create the plugins dir, compile + `init` every plugin,
/// store the result under its vault key. Runs on a blocking thread; the host
/// slot's guard stays short (ports re-enter it from guest calls) — the long
/// critical section is `BOOT_LOCK` above.
fn boot_blocking(
    plugins: HostSlot,
    vault_path: &str,
    mut ports: PluginPorts,
    cache_config_path: Option<PathBuf>,
) -> AppResult<()> {
    ports.plugins = plugins.clone();
    // Held across the whole boot so a concurrent boot for the same vault waits
    // here and then takes the idempotency path below instead of compiling.
    // Poison recovery, same as run_preboot: the lock is held across the whole
    // compile span, so a panic in one boot must not kill the plugin host for
    // the rest of the process lifetime.
    let _boot_guard = BOOT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // Idempotent: an existing boot for this vault is reused, so late
    // dispatches (or a raced ensure_booted) don't rebuild the host. Re-checked
    // under the boot lock — the check and the store are one critical section
    // now, not a window.
    {
        let guard = plugins.lock();
        if let Some((booted_for, _)) = guard.as_ref() {
            if booted_for == vault_path {
                return Ok(());
            }
        }
    }
    let dir = plugins_dir(vault_path);
    std::fs::create_dir_all(&dir).map_err(AppError::from)?;
    let started = Instant::now();
    let plugin_cfg = PluginConfig {
        cache_config_path,
        ..PluginConfig::default()
    };
    let host = PluginHost::boot(
        Arc::new(build_context(&dir, vault_path, &ports)),
        &plugin_cfg,
    )
    .map_err(AppError::from)?;
    eprintln!(
        "[plugin] booted {} plugin(s) in {:.1}ms",
        host.plugins().len(),
        started.elapsed().as_secs_f64() * 1000.0
    );
    *plugins.lock() = Some((vault_path.to_string(), host));
    Ok(())
}

/// True when the vault has at least one plugin manifest. Boot creates a
/// Wasmtime engine even for an empty plugin directory; checking the directory
/// first keeps that cost off the idle path. `ensure_booted` still boots on the
/// first plugin command if a plugin is installed later.
pub fn vault_has_plugins(vault_path: &str) -> bool {
    let dir = plugins_dir(vault_path);
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    entries.filter_map(Result::ok).any(|entry| {
        entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false)
            && entry.path().join("manifest.json").is_file()
    })
}

/// Fire-and-forget host boot for a freshly opened vault; called from the boot
/// pipeline so plugin startup overlaps the webview instead of adding to TTI.
pub fn dispatch_boot(state: &AppState, vault_path: &str) {
    let has_plugins = vault_has_plugins(vault_path);
    {
        let mut guard = state.plugins.lock();
        match guard.as_ref() {
            // Same vault already booted: reuse.
            Some((booted_for, _)) if booted_for == vault_path => {
                state.plugins_active.store(has_plugins, Ordering::Release);
                return;
            }
            // Different vault: drop the old host NOW, not when the new one
            // finishes compiling. Otherwise the previous vault's guests stay
            // executable (and keep their ports) for the whole boot window.
            Some(_) => *guard = None,
            None => {}
        }
    }
    state.plugins_active.store(has_plugins, Ordering::Release);
    if !has_plugins {
        eprintln!("[plugin] no plugin manifests; host boot deferred");
        return;
    }
    let plugins = state.plugins.clone();
    let vault_path = vault_path.to_string();
    let ports = PluginPorts::from_state(state);
    let cache_config_path = wasm_cache_config();
    let _ = std::thread::Builder::new()
        .name("plugins-boot".into())
        .spawn(move || {
            if let Err(e) = boot_blocking(plugins, &vault_path, ports, cache_config_path) {
                eprintln!("[plugin] boot failed: {e}");
            }
        });
}

/// Ensure a host is booted for the current vault, booting on a blocking task
/// if the background dispatch has not finished yet. Commands call this before
/// touching the host; the vault is read from app state, never passed in.
pub async fn ensure_booted(state: &AppState) -> AppResult<()> {
    let vault_path = current_vault(state)?;
    let slots = state.plugins.clone();
    let active = state.plugins_active.clone();
    let ports = PluginPorts::from_state(state);
    // Directory scanning and cache-file creation are filesystem work; keep
    // them off the Tokio async reactor and preserve the Wave 0 active gate.
    tokio::task::spawn_blocking(move || {
        let has_plugins = vault_has_plugins(&vault_path);
        active.store(has_plugins, Ordering::Release);
        if !has_plugins {
            return Ok(());
        }
        // Fast path — a boot in flight waits on BOOT_LOCK inside boot_blocking
        // and then reuses the stored host, so this cannot double-compile.
        {
            let guard = slots.lock();
            if let Some((booted_for, _)) = guard.as_ref() {
                if booted_for == &vault_path {
                    return Ok(());
                }
            }
        }
        let cache_config_path = wasm_cache_config();
        boot_blocking(slots, &vault_path, ports, cache_config_path)
    })
    .await
    .map_err(|e| AppError::Other(format!("plugin boot task panicked: {e}")))??;
    Ok(())
}

/// Read-only host call seam: lock, borrow, run the work, on a blocking thread.
pub async fn with_host<T, F>(state: &AppState, f: F) -> AppResult<T>
where
    T: Send + 'static,
    F: Fn(&PluginHost) -> AppResult<T> + Send + 'static,
{
    let host = state.plugins.clone();
    tokio::task::spawn_blocking(move || {
        let guard = lock_host_slot(&host)?;
        let (_, host) = guard
            .as_ref()
            .ok_or_else(|| AppError::Other("plugin host not booted".into()))?;
        f(host)
    })
    .await
    .map_err(|e| AppError::Other(format!("plugin task panicked: {e}")))?
}

/// Mutating host call seam (enable/disable). Same shape as [with_host]
/// but hands the closure a mutable borrow.
pub async fn with_host_mut<T, F>(state: &AppState, f: F) -> AppResult<T>
where
    T: Send + 'static,
    F: Fn(&mut PluginHost) -> AppResult<T> + Send + 'static,
{
    let host = state.plugins.clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = lock_host_slot(&host)?;
        let (_, host) = guard
            .as_mut()
            .ok_or_else(|| AppError::Other("plugin host not booted".into()))?;
        f(host)
    })
    .await
    .map_err(|e| AppError::Other(format!("plugin task panicked: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dispatch_outside_a_tokio_runtime_does_not_panic() {
        let plugins: HostSlot = Arc::new(Mutex::new(None));
        let active = Arc::new(AtomicBool::new(true));
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            dispatch_events_async(plugins, active, vec![("vault:modify".into(), "{}".into())]);
        }));
        assert!(result.is_ok());
    }

    #[test]
    fn inactive_plugin_gate_drops_batches_without_spawning() {
        let plugins: HostSlot = Arc::new(Mutex::new(None));
        let active = Arc::new(AtomicBool::new(false));
        dispatch_events_async(plugins, active, vec![("vault:modify".into(), "{}".into())]);
    }

    #[test]
    fn repeated_boot_reuses_existing_host() {
        let vault = tempfile::tempdir().expect("temp vault");
        let path = vault.path().to_str().expect("vault path");
        let ports = PluginPorts::from_state(&AppState::default());
        let plugins = Arc::new(Mutex::new(None));
        boot_blocking(plugins.clone(), path, ports, None).expect("first boot");
        std::fs::remove_dir(plugins_dir(path)).expect("remove empty plugins directory");
        let ports = PluginPorts::from_state(&AppState::default());
        boot_blocking(plugins, path, ports, None).expect("reuse host");
        assert!(
            !plugins_dir(path).exists(),
            "existing host must not be rebooted"
        );
    }
}
