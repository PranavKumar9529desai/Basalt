//! Wasmtime engine + per-plugin store construction.
//!
//! One shared `Engine` across all plugins (compilation cache reuse), a
//! per-plugin `Store` with WASI p2 context + table. Epoch interruption is on
//! by default via `PluginConfig`; the host drives `increment_epoch` on a
//! background timer and arms a fresh deadline before every guest call
//! (runaway plugin → trap, contained to its task — ADR-046 threading).

use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

use crate::registry_adapter::{ContributionRegistry, SubscriptionRegistry};
use crate::types::*;
use wasmtime::component::bindgen;
use wasmtime::{Config, Engine, StoreLimits, StoreLimitsBuilder};
use wasmtime_wasi::{ResourceTable, WasiCtx, WasiCtxBuilder, WasiView};

// Generate typed host bindings from the canonical WIT. Single source of
// truth lives in the SDK crate; path is relative to this crate.
// Sync bindings (async is default: wasmtime host functions are sync).
bindgen!({
    path: "../sdk/wit/plugin.wit",
    world: "basalt-plugin",
});
/// Per-plugin store data: WASI state + the plugin's identity and ports.
/// The `Host` trait impls (crate::host_functions) read these on every call.
pub struct PluginData {
    pub id: PluginId,
    pub caps: CapabilitySet,
    pub ctx: Arc<PluginContext>,
    /// Host-internal routing table populated when the guest calls
    /// `ui::register-command`/`register-view` (command → owning plugin).
    pub contributions: Arc<ContributionRegistry>,
    /// Host-internal subscription table populated by `events::on` (T1).
    pub subscriptions: Arc<SubscriptionRegistry>,
    pub wasi: WasiCtx,
    pub table: ResourceTable,
    /// Per-store resource limits; the memory ceiling (T18 vector 4) lives
    /// here so a runaway allocation traps instead of growing the heap.
    pub limiter: StoreLimits,
}

impl WasiView for PluginData {
    fn ctx(&mut self) -> wasmtime_wasi::WasiCtxView<'_> {
        wasmtime_wasi::WasiCtxView {
            ctx: &mut self.wasi,
            table: &mut self.table,
        }
    }
}

// The WIT `types` interface exists to share records between the interfaces
// it is `use`d into; it declares no functions, so its Host trait is empty.
impl basalt::plugin::types::Host for PluginData {}

struct EpochState {
    active_calls: usize,
    stopped: bool,
}

struct EpochShared {
    state: Mutex<EpochState>,
    condvar: Condvar,
}

/// Cloneable handle used to mark a guest call active so the epoch ticker only
/// wakes while a guest is actually executing.
#[derive(Clone)]
pub(crate) struct EpochClock {
    shared: Arc<EpochShared>,
}

/// RAII marker for one in-flight guest call.
pub(crate) struct ActiveCallGuard {
    shared: Arc<EpochShared>,
}

impl EpochClock {
    pub(crate) fn enter(&self) -> ActiveCallGuard {
        let mut state = self
            .shared
            .state
            .lock()
            .expect("epoch state mutex poisoned");
        state.active_calls += 1;
        if state.active_calls == 1 {
            self.shared.condvar.notify_all();
        }
        drop(state);
        ActiveCallGuard {
            shared: Arc::clone(&self.shared),
        }
    }
}

impl Drop for ActiveCallGuard {
    fn drop(&mut self) {
        let mut state = self
            .shared
            .state
            .lock()
            .expect("epoch state mutex poisoned");
        state.active_calls = state.active_calls.saturating_sub(1);
        if state.active_calls == 0 {
            self.shared.condvar.notify_all();
        }
    }
}

/// Shared engine + optional epoch-pulse thread.
pub struct EngineHost {
    engine: Engine,
    epoch_thread: Option<thread::JoinHandle<()>>,
    epoch_clock: Option<EpochClock>,
    /// Ticks of grace before a guest call traps, when epoch interruption is on.
    /// `None` disables arming (and `increment_epoch` is then a no-op).
    epoch_deadline: Option<u64>,
    /// Per-wasm-memory ceiling in bytes (`None` = wasmtime default, 4 GiB).
    memory_limit: Option<usize>,
}

impl Drop for EngineHost {
    fn drop(&mut self) {
        // Stop the epoch pulse and wake it immediately so vault switch/unload
        // never waits for a full tick interval.
        if let Some(clock) = &self.epoch_clock {
            let mut state = clock
                .shared
                .state
                .lock()
                .expect("epoch state mutex poisoned");
            state.stopped = true;
            clock.shared.condvar.notify_all();
        }
        if let Some(handle) = self.epoch_thread.take() {
            let _ = handle.join();
        }
    }
}

impl EngineHost {
    pub fn new(config: &PluginConfig) -> Result<Self> {
        let mut cfg = Config::new();
        cfg.wasm_component_model(true);
        // The component encoding the SDK emits for guests that exercise the
        // wider port surface (vault/net/storage) references the component-model
        // `map` type in shared type declarations; validate it (T18 harness).
        cfg.wasm_component_model_map(true);
        // Sync-only world (the bindgen! above generates sync host bindings and
        // WASI p2 is linked with add_to_linker_sync); no async support needed.
        if config.epoch_interruption {
            cfg.epoch_interruption(true);
        }
        if config.max_wasm_memory_bytes > 0 {
            cfg.memory_reservation(config.max_wasm_memory_bytes);
        }
        if config.cache_enabled {
            if let Ok(cache) = wasmtime::Cache::from_file(config.cache_config_path.as_deref()) {
                cfg.cache(Some(cache));
            }
        }
        let engine = Engine::new(&cfg).map_err(|e| PluginError::Engine(e.to_string()))?;

        let mut epoch_thread = None;
        let mut epoch_clock = None;
        if config.epoch_interruption {
            let shared = Arc::new(EpochShared {
                state: Mutex::new(EpochState {
                    active_calls: 0,
                    stopped: false,
                }),
                condvar: Condvar::new(),
            });
            let worker_shared = Arc::clone(&shared);
            let engine_for_thread = engine.clone();
            let tick = Duration::from_millis(config.epoch_tick_ms.max(1));
            epoch_thread = Some(thread::spawn(move || {
                let mut state = worker_shared
                    .state
                    .lock()
                    .expect("epoch state mutex poisoned");
                let mut next_tick: Option<std::time::Instant> = None;
                while !state.stopped {
                    if state.active_calls == 0 {
                        next_tick = None;
                        state = worker_shared
                            .condvar
                            .wait(state)
                            .expect("epoch state mutex poisoned");
                        continue;
                    }
                    let now = std::time::Instant::now();
                    let deadline = *next_tick.get_or_insert_with(|| now + tick);
                    let remaining = deadline.saturating_duration_since(now);
                    if !remaining.is_zero() {
                        let (next, _) = worker_shared
                            .condvar
                            .wait_timeout(state, remaining)
                            .expect("epoch state mutex poisoned");
                        state = next;
                        if state.stopped || state.active_calls == 0 {
                            continue;
                        }
                        if std::time::Instant::now() < deadline {
                            // Guard against spurious OS condvar wakeups.
                            continue;
                        }
                    }
                    engine_for_thread.increment_epoch();
                    next_tick = Some(std::time::Instant::now() + tick);
                }
            }));
            epoch_clock = Some(EpochClock { shared });
        }

        Ok(Self {
            engine,
            epoch_thread,
            epoch_clock,
            epoch_deadline: config
                .epoch_interruption
                .then_some(config.epoch_deadline_ticks),
            memory_limit: (config.max_wasm_memory_bytes > 0)
                .then_some(config.max_wasm_memory_bytes as usize),
        })
    }

    pub fn engine(&self) -> &Engine {
        &self.engine
    }

    /// Arm the store's epoch deadline so a runaway guest traps on the next
    /// epoch tick. Must be called immediately before every guest call (the
    /// deadline is consumed). No-op when epoch interruption is disabled.
    pub fn arm_epoch(&self, store: &mut wasmtime::Store<PluginData>) {
        if let Some(ticks) = self.epoch_deadline {
            store.set_epoch_deadline(ticks);
        }
    }

    /// Epoch deadline for a loaned store that is mid-call outside the host
    /// (`None` when epoch interruption is disabled).
    pub fn epoch_ticks(&self) -> Option<u64> {
        self.epoch_deadline
    }

    /// Mark a guest call as active so the epoch ticker runs only while work is
    /// in flight. Returns `None` when epoch interruption is disabled.
    pub(crate) fn enter_active_call(&self) -> Option<ActiveCallGuard> {
        self.epoch_clock.as_ref().map(EpochClock::enter)
    }

    /// Cloneable epoch clock handle for loaned guest calls.
    pub(crate) fn epoch_clock(&self) -> Option<EpochClock> {
        self.epoch_clock.clone()
    }

    pub fn store(
        &self,
        ctx: &Arc<PluginContext>,
        manifest: &PluginManifest,
        contributions: &Arc<ContributionRegistry>,
        subscriptions: &Arc<SubscriptionRegistry>,
    ) -> PluginData {
        let caps: CapabilitySet = manifest.capabilities.iter().cloned().collect();
        let limiter = match self.memory_limit {
            Some(bytes) => StoreLimitsBuilder::new().memory_size(bytes).build(),
            None => StoreLimits::default(),
        };
        PluginData {
            id: manifest.id.clone(),
            caps,
            ctx: ctx.clone(),
            contributions: contributions.clone(),
            subscriptions: subscriptions.clone(),
            wasi: WasiCtxBuilder::new()
                // Sandbox: no preopened dirs, no env, no args — the vault is
                // the only filesystem surface, via WIT calls (ADR-046).
                .inherit_stdout()
                .build(),
            table: ResourceTable::default(),
            limiter,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drop_is_prompt_with_idle_epoch_ticker() {
        let config = PluginConfig::default();
        let host = EngineHost::new(&config).expect("engine host");
        let started = std::time::Instant::now();
        drop(host);
        assert!(
            started.elapsed() < Duration::from_millis(5),
            "idle epoch ticker must not stall Drop: {:?}",
            started.elapsed()
        );
    }
}
