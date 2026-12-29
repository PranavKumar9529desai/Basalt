//! `PluginHost` — the deep public interface (ADR-046 §The module interface).
//!
//! Discovers every plugin under `ctx.plugins_dir`, compiles each wasm
//! component once (reused across enable/disable cycles), and drives the
//! lifecycle: instantiate → `init`, `deinit` on disable/shutdown. A failing
//! plugin is logged and marked `Failed { reason }`; boot continues with the
//! rest (ADR-046: graceful degradation).
//!
//! Discovery, the wasmtime engine, the linker and the per-plugin state are
//! all hidden behind `boot`/`shutdown`/`enable`/`disable`/`plugins`
//! (architecture doc §6: internal modules, one external seam).

use std::path::PathBuf;
use std::sync::Arc;

use wasmtime::component::{Component, ComponentExportIndex, HasSelf, Instance, Linker};
use wasmtime::Store;
use wasmtime_wasi::p2::add_to_linker_sync;

use crate::discovery;
use crate::engine::{BasaltPlugin, EngineHost, EpochClock, PluginData};
use crate::registry_adapter::{ContributionRegistry, SubscriptionRegistry};
use crate::types::*;

/// The world's `plugin` interface exports, resolved once per component.
/// wasmtime 48 resolves `&str` names only at the component root, but the
/// exports nest under the interface instance (`basalt:plugin/plugin@0.2.0`),
/// so callers must drill down with `ComponentExportIndex` (T6 finding).
#[derive(Clone, Copy)]
struct PluginExports {
    init: ComponentExportIndex,
    deinit: ComponentExportIndex,
    handle_command: ComponentExportIndex,
    handle_event: ComponentExportIndex,
}

const PLUGIN_IFACE: &str = "basalt:plugin/plugin@0.2.0";

impl PluginExports {
    fn resolve(component: &Component, id: &PluginId) -> Result<Self> {
        let iface = component
            .get_export_index(None, PLUGIN_IFACE)
            .ok_or_else(|| PluginError::Wasm {
                id: id.clone(),
                message: format!("missing interface export `{PLUGIN_IFACE}`"),
            })?;
        let func = |name: &str| {
            component
                .get_export_index(Some(&iface), name)
                .ok_or_else(|| PluginError::Wasm {
                    id: id.clone(),
                    message: format!("missing function export `{name}` on `{PLUGIN_IFACE}`"),
                })
        };
        Ok(Self {
            init: func("init")?,
            deinit: func("deinit")?,
            handle_command: func("handle-command")?,
            handle_event: func("handle-event")?,
        })
    }
}

/// Per-plugin runtime state held by the lifecycle manager.
struct PluginRuntime {
    manifest: PluginManifest,
    dir: PathBuf,
    /// Compiled component — reusable across enable/disable cycles. `None` when
    /// the plugin failed discovery (bad manifest / missing component).
    component: Option<Component>,
    /// Resolved world exports cached once per component (avoids re-walking the
    /// component export table on every call / enable / disable).
    exports: Option<PluginExports>,
    /// Live instance (None when disabled, failed, or loaned out for a guest
    /// call — see [`PluginHost::take_guest_call`]).
    instance: Option<(Store<PluginData>, Instance)>,
    /// True while a til the plugin's store is loaned out to a running guest
    /// call. The plugin still reports `Loaded`, but rejects a second
    /// concurrent `take_guest_call`/`enable`/`disable`/`unload`.
    executing: bool,
    /// Failure reason, if discovery/instantiation/init failed.
    failure: Option<String>,
}

/// Minimal manifest for a plugin that failed before its manifest could be
/// parsed, so its failure is still reportable through `plugins()`.
fn fallback_manifest(id: &PluginId) -> PluginManifest {
    PluginManifest {
        id: id.clone(),
        name: id.to_string(),
        version: "0.0.0".to_string(),
        min_basalt_version: "0.0.0".to_string(),
        api_version: "0.2.0".to_string(),
        description: String::new(),
        author: String::new(),
        homepage: String::new(),
        capabilities: Vec::new(),
        dependencies: Vec::new(),
    }
}

impl PluginRuntime {
    fn info(&self, contributions: &ContributionRegistry) -> PluginInfo {
        let status = if let Some(reason) = &self.failure {
            PluginStatus::Failed {
                reason: reason.clone(),
            }
        } else if self.instance.is_some() || self.executing {
            // A loaned store still reports Loaded (the plugin is alive, just
            // mid-call) — only a clean disable shows Disabled.
            PluginStatus::Loaded
        } else {
            PluginStatus::Disabled
        };
        PluginInfo {
            id: self.manifest.id.clone(),
            name: self.manifest.name.clone(),
            version: self.manifest.version.clone(),
            capabilities: self.manifest.capabilities.iter().cloned().collect(),
            status,
            dir: self.dir.clone(),
            commands: contributions
                .commands_of(&self.manifest.id)
                .into_iter()
                .map(|(command_id, title, icon)| PluginCommandInfo {
                    command_id,
                    title,
                    icon,
                })
                .collect(),
            views: contributions
                .views_of(&self.manifest.id)
                .into_iter()
                .map(|(view_id, title, icon)| PluginViewInfo {
                    view_id,
                    title,
                    icon,
                })
                .collect(),
            leaves: contributions.leaves_of(&self.manifest.id),
        }
    }
}

/// One supervised guest call on a plugin's live store, loaned out of the
/// global host lock (ADR-046 liveness). A blocking port call (`ui::prompt`,
/// `net::http`) inside the guest then waits only on its own store — every
/// other plugin, registry read and admin command proceeds. The store is
/// `take()`n by [`PluginHost::take_guest_call`], the guest runs outside the
/// host's lock, and [`PluginHost::return_guest_call`] reinstalls it.
pub struct GuestCall {
    idx: usize,
    id: PluginId,
    exports: PluginExports,
    store: Store<PluginData>,
    instance: Instance,
    epoch_ticks: Option<u64>,
    epoch_clock: Option<EpochClock>,
}

/// Result of a loaned guest export call. A `Trapped` result is unrecoverable —
/// the store must be dropped and the plugin marked Failed (T18 vectors 3/4).
pub enum GuestRun {
    Done,
    Trapped(String),
}

impl GuestCall {
    fn arm_epoch(&mut self) {
        if let Some(ticks) = self.epoch_ticks {
            self.store.set_epoch_deadline(ticks);
        }
    }

    /// Run `handle-command` on the loaned store.
    pub fn run_command(&mut self, command_id: &str) -> GuestRun {
        let _active = self.epoch_clock.as_ref().map(EpochClock::enter);
        self.arm_epoch();
        match self
            .instance
            .get_typed_func::<(String,), ()>(&mut self.store, self.exports.handle_command)
        {
            Ok(handle_command) => match handle_command
                .call(&mut self.store, (command_id.to_string(),))
            {
                Ok(()) => GuestRun::Done,
                Err(e) => GuestRun::Trapped(format!("plugin `{}`: handle-command: {e:#}", self.id)),
            },
            Err(e) => GuestRun::Trapped(format!("plugin `{}`: handle-command: {e:#}", self.id)),
        }
    }

    /// Run `handle-event` on the loaned store (trap semantics as
    /// [`GuestCall::run_command`]).
    pub fn run_event(&mut self, event: &str, payload: &str) -> GuestRun {
        let _active = self.epoch_clock.as_ref().map(EpochClock::enter);
        self.arm_epoch();
        match self
            .instance
            .get_typed_func::<(String, String), ()>(&mut self.store, self.exports.handle_event)
        {
            Ok(handle_event) => match handle_event
                .call(&mut self.store, (event.to_string(), payload.to_string()))
            {
                Ok(()) => GuestRun::Done,
                Err(e) => GuestRun::Trapped(format!("plugin `{}`: handle-event: {e:#}", self.id)),
            },
            Err(e) => GuestRun::Trapped(format!("plugin `{}`: handle-event: {e:#}", self.id)),
        }
    }
}

/// The plugin host: discovery + lifecycle + wasmtime for every installed
/// plugin, behind a five-method interface (ADR-046 §The module interface).
pub struct PluginHost {
    ctx: Arc<PluginContext>,
    /// Created lazily only when discovery found at least one valid plugin.
    engine_host: Option<EngineHost>,
    /// Linker with WASI p2 + bindgen world registered — shared by all plugins.
    linker: Option<Linker<PluginData>>,
    /// Runtimes in topological (dep) order.
    runtimes: Vec<PluginRuntime>,
    /// Command/view → owning plugin, populated by `ui::register-*` (used to
    /// route `execute_command` back to the owner's `handle-command` export).
    contributions: Arc<ContributionRegistry>,
    /// Per-plugin event subscriptions, populated by `events::on` (T1).
    subscriptions: Arc<SubscriptionRegistry>,
}

impl PluginHost {
    /// Discover + compile + init every plugin in `ctx.plugins_dir`.
    ///
    /// Only a broken plugins directory fails boot. Every per-plugin problem
    /// (bad manifest, unknown capability, missing component, broken
    /// dependency, cycle, compile, instantiate, init) is logged through the
    /// ctx log port, marked `Failed { reason }`, and skipped (ADR-046 §The module interface).
    pub fn boot(ctx: Arc<PluginContext>, config: &PluginConfig) -> Result<Self> {
        let discovery::Discover { ready, failed } = discovery::discover(&ctx.plugins_dir, config)?;

        let mut runtimes: Vec<PluginRuntime> = Vec::with_capacity(ready.len() + failed.len());
        let (engine_host, linker) = if ready.is_empty() {
            (None, None)
        } else {
            let engine_host = EngineHost::new(config)?;
            let mut linker: Linker<PluginData> = Linker::new(engine_host.engine());
            add_to_linker_sync(&mut linker)
                .map_err(|e| PluginError::Host(format!("WASI p2 linker: {e:#}")))?;
            BasaltPlugin::add_to_linker::<_, HasSelf<_>>(&mut linker, |data: &mut PluginData| data)
                .map_err(|e| PluginError::Host(format!("bindgen linker: {e:#}")))?;
            let engine = engine_host.engine();
            for (manifest, dir) in ready {
                let component_path = dir.join(COMPONENT_FILE);
                let compiled = std::fs::read(&component_path)
                    .map_err(|e| format!("cannot read component: {e:#}"))
                    .and_then(|bytes| {
                        Component::new(engine, &bytes).map_err(|e| format!("compile: {e:#}"))
                    });
                match compiled {
                    Ok(component) => runtimes.push(PluginRuntime {
                        manifest,
                        dir,
                        component: Some(component),
                        exports: None,
                        instance: None,
                        executing: false,
                        failure: None,
                    }),
                    Err(reason) => {
                        ctx.log
                            .error(&format!("plugin `{}`: {reason}", manifest.id));
                        runtimes.push(PluginRuntime {
                            manifest,
                            dir,
                            component: None,
                            exports: None,
                            instance: None,
                            executing: false,
                            failure: Some(reason),
                        });
                    }
                }
            }
            (Some(engine_host), Some(linker))
        };
        for f in failed {
            ctx.log.error(&format!("plugin `{}`: {}", f.id, f.reason));
            runtimes.push(PluginRuntime {
                manifest: fallback_manifest(&f.id),
                dir: f.dir,
                component: None,
                exports: None,
                instance: None,
                executing: false,
                failure: Some(f.reason),
            });
        }

        let mut host = Self {
            ctx,
            engine_host,
            linker,
            runtimes,
            contributions: Arc::new(ContributionRegistry::default()),
            subscriptions: Arc::new(SubscriptionRegistry::default()),
        };

        // Initialize in dependency order; errors are isolated per plugin.
        let ids: Vec<PluginId> = host
            .runtimes
            .iter()
            .map(|r| r.manifest.id.clone())
            .collect();
        for id in ids {
            host.init_plugin(&id);
        }

        Ok(host)
    }

    /// Index of the runtime for `plugin_id`, if present.
    fn index_of(&self, plugin_id: &PluginId) -> Option<usize> {
        self.runtimes
            .iter()
            .position(|r| r.manifest.id == *plugin_id)
    }

    /// Instantiate + call `init` for one plugin. Failures are logged, not
    /// propagated (boot must always complete).
    fn init_plugin(&mut self, plugin_id: &PluginId) {
        let Some(idx) = self.index_of(plugin_id) else {
            return;
        };
        if self.runtimes[idx].instance.is_some() || self.runtimes[idx].failure.is_some() {
            return;
        }
        let id = self.runtimes[idx].manifest.id.clone();
        let Some(component) = self.runtimes[idx].component.clone() else {
            return; // discovery failure already recorded
        };
        let exports = match self.runtimes[idx].exports {
            Some(exports) => exports,
            None => match PluginExports::resolve(&component, &id) {
                Ok(exports) => {
                    self.runtimes[idx].exports = Some(exports);
                    exports
                }
                Err(e) => {
                    let reason = e.to_string();
                    self.runtimes[idx].failure = Some(reason.clone());
                    self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
                    return;
                }
            },
        };
        let manifest = self.runtimes[idx].manifest.clone();
        let init_result: std::result::Result<(Store<PluginData>, Instance), String> = {
            let Some(engine_host) = self.engine_host.as_ref() else {
                return;
            };
            let Some(linker) = self.linker.as_ref() else {
                return;
            };
            let data = engine_host.store(
                &self.ctx,
                &manifest,
                &self.contributions,
                &self.subscriptions,
            );
            let mut store = Store::new(engine_host.engine(), data);
            store.limiter(|data| &mut data.limiter);
            engine_host.arm_epoch(&mut store);
            let _active = engine_host.enter_active_call();
            match linker.instantiate(&mut store, &component) {
                Ok(instance) => {
                    let init = instance.get_typed_func::<(), ()>(&mut store, exports.init);
                    match init.and_then(|f| {
                        engine_host.arm_epoch(&mut store);
                        f.call(&mut store, ())
                    }) {
                        Ok(()) => Ok((store, instance)),
                        Err(e) => Err(format!("init failed: {e:#}")),
                    }
                }
                Err(e) => Err(format!("instantiation failed: {e:#}")),
            }
        };
        match init_result {
            Ok((store, instance)) => {
                self.runtimes[idx].instance = Some((store, instance));
                self.ctx.log.info(&format!("plugin `{id}`: Loaded"));
            }
            Err(reason) => {
                self.runtimes[idx].failure = Some(reason.clone());
                self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
            }
        }
    }

    /// Call the guest's `deinit` export (if the plugin is live) and drop its
    /// instance. Contributions/subscriptions are detached by the caller so
    /// both `shutdown` and `disable` share the teardown.
    fn unload(&mut self, idx: usize) {
        let Some((mut store, instance)) = self.runtimes[idx].instance.take() else {
            return;
        };
        let id = self.runtimes[idx].manifest.id.clone();
        if let Some(engine_host) = self.engine_host.as_ref() {
            engine_host.arm_epoch(&mut store);
        }
        let Some(exports) = self.runtimes[idx].exports else {
            return;
        };
        let _active = self
            .engine_host
            .as_ref()
            .and_then(EngineHost::enter_active_call);
        if let Ok(deinit) = instance.get_typed_func::<(), ()>(&mut store, exports.deinit) {
            if let Err(e) = deinit.call(&mut store, ()) {
                self.ctx
                    .log
                    .warn(&format!("plugin `{id}`: deinit failed: {e:#}"));
            }
        }
    }

    /// Detach a plugin's contributions and subscriptions (T1 cleanup) and drop
    /// its instance. Shared by `shutdown` and `disable`.
    fn teardown(&mut self, idx: usize) {
        self.unload(idx);
        let id = self.runtimes[idx].manifest.id.clone();
        self.contributions.remove_plugin(&id);
        self.subscriptions.remove_plugin(&id);
    }

    /// Shut down all plugins in reverse dependency order, calling `deinit()`
    /// on each live instance (dependents unload before their deps, ADR-046).
    pub fn shutdown(&mut self) {
        for idx in (0..self.runtimes.len()).rev() {
            self.teardown(idx);
            let id = self.runtimes[idx].manifest.id.clone();
            self.ctx.log.info(&format!("plugin `{id}`: unloaded"));
        }
    }

    /// Enable a disabled (or retry a failed) plugin: instantiate + `init`.
    /// Errors if the plugin is already loaded, unknown, or fails to init.
    pub fn enable(&mut self, plugin_id: &PluginId) -> Result<()> {
        let idx = self
            .index_of(plugin_id)
            .ok_or_else(|| PluginError::Unknown(plugin_id.clone()))?;
        if self.runtimes[idx].instance.is_some() {
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` is already loaded"
            )));
        }
        if self.runtimes[idx].executing {
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` is busy executing a call"
            )));
        }
        self.runtimes[idx].failure = None;
        self.init_plugin(plugin_id);
        match &self.runtimes[idx].failure {
            Some(reason) => Err(PluginError::Wasm {
                id: plugin_id.clone(),
                message: reason.clone(),
            }),
            None => Ok(()),
        }
    }

    /// Disable a plugin: call `deinit`, detach its contributions and
    /// subscriptions (T1 cleanup), drop the instance. Re-enabling re-runs
    /// `init` from the cached component. Errors only if the plugin is unknown.
    pub fn disable(&mut self, plugin_id: &PluginId) -> Result<()> {
        let idx = self
            .index_of(plugin_id)
            .ok_or_else(|| PluginError::Unknown(plugin_id.clone()))?;
        if self.runtimes[idx].executing {
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` is busy executing a call"
            )));
        }
        self.teardown(idx);
        self.ctx
            .log
            .info(&format!("plugin `{plugin_id}`: disabled"));
        Ok(())
    }

    /// Snapshot status of every plugin, in dependency order.
    pub fn plugins(&self) -> Vec<PluginInfo> {
        self.runtimes
            .iter()
            .map(|rt| rt.info(&self.contributions))
            .collect()
    }

    /// Plugins subscribed to `event` (T1). Drives the event delivery pass;
    /// also the observable seam for tests.
    pub fn subscribers_of(&self, event: &str) -> Vec<PluginId> {
        self.subscriptions.subscribers_of(event)
    }

    /// The plugin that registered `command_id`, if any. Resolved before a
    /// command's store is loaned so the global host lock is held only briefly.
    pub fn command_owner(&self, command_id: &str) -> Option<PluginId> {
        self.contributions.owner_of_command(command_id)
    }

    /// Loan `plugin`'s live store out of the host for ONE supervised guest
    /// call. The store is `take()`n so the caller can drop the global host
    /// lock and run the guest — including any blocking port call inside it
    /// (`ui::prompt`, `net::http`) — without stalling other plugins or admin
    /// commands. The plugin is marked `executing` while the store is out:
    /// still reported Loaded, but a second concurrent loan, `enable`,
    /// `disable` or `unload` is rejected. Finish with
    /// [`PluginHost::return_guest_call`].
    pub fn take_guest_call(&mut self, plugin_id: &PluginId) -> Result<GuestCall> {
        let idx = self
            .index_of(plugin_id)
            .ok_or_else(|| PluginError::Unknown(plugin_id.clone()))?;
        let rt = &mut self.runtimes[idx];
        if rt.executing {
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` is busy executing a call"
            )));
        }
        let Some((store, instance)) = rt.instance.take() else {
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` is not loaded"
            )));
        };
        let Some(exports) = rt.exports else {
            rt.instance = Some((store, instance));
            return Err(PluginError::Host(format!(
                "plugin `{plugin_id}` has no resolved exports"
            )));
        };
        rt.executing = true;
        let epoch_ticks = self.engine_host.as_ref().and_then(EngineHost::epoch_ticks);
        let epoch_clock = self.engine_host.as_ref().and_then(EngineHost::epoch_clock);
        Ok(GuestCall {
            idx,
            id: plugin_id.clone(),
            exports,
            store,
            instance,
            epoch_ticks,
            epoch_clock,
        })
    }

    /// Return a loaned store to its plugin after the supervised call. A
    /// trapped result drops the store and marks the plugin Failed (same trap
    /// policy as [`PluginHost::execute_command`]); a clean result is
    /// re-installed as the live instance.
    pub fn return_guest_call(&mut self, call: GuestCall, run: GuestRun) {
        match run {
            GuestRun::Done => {
                let rt = &mut self.runtimes[call.idx];
                rt.executing = false;
                rt.instance = Some((call.store, call.instance));
            }
            GuestRun::Trapped(reason) => self.mark_failed(call.idx, &call.id, reason),
        }
    }

    /// Route a command id to the owning plugin's `handle-command` export,
    /// resolving the owner from the contributions recorded at `init`. Runs on
    /// the loaned store (see [`PluginHost::take_guest_call`]).
    ///
    /// Synchronous convenience for tests and host-internal dispatch. Callers
    /// holding the app's global host lock should loan the store themselves and
    /// release the lock during the call, so a blocking port call (`ui::prompt`)
    /// cannot stall the rest of the host.
    pub fn execute_command(&mut self, command_id: &str) -> Result<()> {
        let owner = self
            .command_owner(command_id)
            .ok_or_else(|| PluginError::Host(format!("no plugin owns command `{command_id}`")))?;
        let mut call = self.take_guest_call(&owner)?;
        let run = call.run_command(command_id);
        let result = match &run {
            GuestRun::Done => Ok(()),
            GuestRun::Trapped(reason) => Err(PluginError::Host(reason.clone())),
        };
        self.return_guest_call(call, run);
        result
    }

    /// Deliver `payload` for `event` to every subscribed plugin, sequentially,
    /// mirroring `execute_command`'s owner resolution. One subscriber's trap is
    /// logged and skipped — delivery continues (a failing plugin must not break
    /// the rest). Plugins that are Failed/Disabled are skipped the same way
    /// `execute_command` rejects them: their instance is gone, so the guard is
    /// the shared `is_not_loaded` shape, just logged instead of propagated.
    pub fn dispatch_event(&mut self, event: &str, payload: &str) {
        let subscribers = self.subscriptions.subscribers_of(event);
        for sub in subscribers {
            match self.call_handle_event(&sub, event, payload) {
                Ok(()) => {}
                Err(e) => self
                    .ctx
                    .log
                    .warn(&format!("event `{event}` -> `{sub}`: {e:#}")),
            }
        }
    }

    fn call_handle_event(
        &mut self,
        plugin_id: &PluginId,
        event: &str,
        payload: &str,
    ) -> Result<()> {
        let mut call = self.take_guest_call(plugin_id)?;
        let run = call.run_event(event, payload);
        let result = match &run {
            GuestRun::Done => Ok(()),
            GuestRun::Trapped(reason) => Err(PluginError::Host(reason.clone())),
        };
        self.return_guest_call(call, run);
        result
    }

    /// Mark a plugin `Failed` and drop its instance after a trapped guest call
    /// (runaway epoch / memory ceiling — the store is unusable after a trap).
    /// Contributions and subscriptions are detached so a dead plugin stops
    /// routing. The plugin can still be re-enabled later (retries `init`).
    fn mark_failed(&mut self, idx: usize, id: &PluginId, reason: String) {
        {
            let rt = &mut self.runtimes[idx];
            rt.executing = false;
            rt.instance = None;
            rt.failure = Some(reason);
        }
        self.contributions.remove_plugin(id);
        self.subscriptions.remove_plugin(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The app holds `PluginHost` behind a mutex in managed state, so it must
    /// be `Send` across the command/app threads (ADR-046 threading).
    #[test]
    fn host_is_send() {
        fn assert_send<T: Send>() {}
        assert_send::<PluginHost>();
    }

    #[test]
    fn empty_plugins_dir_boots_without_engine_host() {
        use crate::types::noop::{
            NoopEditor, NoopEvents, NoopLog, NoopMetadata, NoopNet, NoopPrompt, NoopRegistry,
            NoopSearch, NoopStorage, NoopVault,
        };

        let dir = tempfile::tempdir().expect("tempdir");
        let ctx = Arc::new(PluginContext {
            plugins_dir: dir.path().to_path_buf(),
            vault_root: PathBuf::new(),
            real_vault_root: PathBuf::new(),
            registry: Arc::new(NoopRegistry),
            vault: Arc::new(NoopVault),
            metadata: Arc::new(NoopMetadata),
            storage: Arc::new(NoopStorage),
            log: Arc::new(NoopLog),
            events: Arc::new(NoopEvents),
            editor: Arc::new(NoopEditor),
            search: Arc::new(NoopSearch),
            net: Arc::new(NoopNet),
            prompt: Arc::new(NoopPrompt),
        });
        let host = PluginHost::boot(ctx, &PluginConfig::default()).expect("boot");
        assert!(host.plugins().is_empty());
        assert!(
            host.engine_host.is_none(),
            "an empty plugin directory must not construct a Wasmtime engine"
        );
    }
}
