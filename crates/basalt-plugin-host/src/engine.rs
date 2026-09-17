//! Wasmtime engine + per-plugin store construction.
//!
//! One shared `Engine` across all plugins (compilation cache reuse), a
//! per-plugin `Store` with WASI p2 context + table. Epoch interruption is
//! opt-in via `PluginConfig`; when enabled the host drives `increment_epoch`
//! on a background timer and every plugin store gets a fresh deadline per
//! call (runaway plugin → trap, contained to its task — ADR-054 threading).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use crate::registry_adapter::{ContributionRegistry, SubscriptionRegistry};
use crate::types::*;
use wasmtime::component::bindgen;
use wasmtime::{Config, Engine};
use wasmtime_wasi::{ResourceTable, WasiCtx, WasiCtxBuilder, WasiView};

// Generate typed host bindings from the canonical WIT. Single source of
// truth lives in the SDK crate; path is relative to this crate.
// Sync bindings (async is default: wasmtime host functions are sync).
bindgen!({
    path: "../basalt-plugin-sdk/wit/plugin.wit",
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

/// Shared engine + optional epoch-pulse thread.
pub struct EngineHost {
    engine: Engine,
    epoch_thread: Option<thread::JoinHandle<()>>,
    epoch_running: Arc<AtomicBool>,
}

impl Drop for EngineHost {
    fn drop(&mut self) {
        // Stop the epoch pulse so the thread (and the engine it holds) is
        // released instead of looping on the detached handle forever.
        self.epoch_running.store(false, Ordering::Relaxed);
        if let Some(handle) = self.epoch_thread.take() {
            let _ = handle.join();
        }
    }
}

impl EngineHost {
    pub fn new(config: &PluginConfig) -> anyhow::Result<Self> {
        let mut cfg = Config::new();
        cfg.wasm_component_model(true);
        // Sync-only world (the bindgen! above generates sync host bindings and
        // WASI p2 is linked with add_to_linker_sync); no async support needed.
        if config.epoch_interruption {
            cfg.epoch_interruption(true);
        }
        let engine = Engine::new(&cfg)?;

        let epoch_running = Arc::new(AtomicBool::new(false));
        let mut epoch_thread = None;
        if config.epoch_interruption {
            epoch_running.store(true, Ordering::Relaxed);
            let running = epoch_running.clone();
            let engine = engine.clone();
            let tick = Duration::from_millis(config.epoch_tick_ms);
            epoch_thread = Some(thread::spawn(move || {
                while running.load(Ordering::Relaxed) {
                    engine.increment_epoch();
                    thread::sleep(tick);
                }
            }));
        }

        Ok(Self {
            engine,
            epoch_thread,
            epoch_running,
        })
    }

    pub fn engine(&self) -> &Engine {
        &self.engine
    }

    pub fn store(
        &self,
        ctx: &Arc<PluginContext>,
        manifest: &PluginManifest,
        contributions: &Arc<ContributionRegistry>,
        subscriptions: &Arc<SubscriptionRegistry>,
    ) -> PluginData {
        let caps: CapabilitySet = manifest.capabilities.iter().cloned().collect();
        PluginData {
            id: manifest.id.clone(),
            caps,
            ctx: ctx.clone(),
            contributions: contributions.clone(),
            subscriptions: subscriptions.clone(),
            wasi: WasiCtxBuilder::new()
                // Sandbox: no preopened dirs, no env, no args — the vault is
                // the only filesystem surface, via WIT calls (ADR-054).
                .inherit_stdout()
                .build(),
            table: ResourceTable::default(),
        }
    }
}
