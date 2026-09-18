//! `PluginHost` — the deep public interface (ADR-054 §5).
//!
//! Discovers every plugin under `ctx.plugins_dir`, compiles each wasm
//! component once (reused across enable/disable cycles), and drives the
//! lifecycle: instantiate → `init`, `deinit` on disable/shutdown. A failing
//! plugin is logged and marked `Failed { reason }`; boot continues with the
//! rest (ADR-054 §8: graceful degradation).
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
use crate::engine::{BasaltPlugin, EngineHost, PluginData};
use crate::registry_adapter::{ContributionRegistry, SubscriptionRegistry};
use crate::types::*;

/// The world's `plugin` interface exports, resolved once per component.
/// wasmtime 48 resolves `&str` names only at the component root, but the
/// exports nest under the interface instance (`basalt:plugin/plugin@0.2.0`),
/// so callers must drill down with `ComponentExportIndex` (T6 finding).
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
    /// Live instance (None when disabled or failed).
    instance: Option<(Store<PluginData>, Instance)>,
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
        } else if self.instance.is_some() {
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
            commands: contributions.commands_of(&self.manifest.id),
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

/// The plugin host: discovery + lifecycle + wasmtime for every installed
/// plugin, behind a five-method interface (ADR-054 §5).
pub struct PluginHost {
    ctx: Arc<PluginContext>,
    engine_host: EngineHost,
    /// Linker with WASI p2 + bindgen world registered — shared by all plugins.
    linker: Linker<PluginData>,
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
    /// ctx log port, marked `Failed { reason }`, and skipped (ADR-054 §5).
    pub fn boot(ctx: Arc<PluginContext>, config: &PluginConfig) -> Result<Self> {
        let discovery::Discover { ready, failed } = discovery::discover(&ctx.plugins_dir, config)?;

        let engine_host = EngineHost::new(config)?;
        let engine = engine_host.engine().clone();

        let mut linker: Linker<PluginData> = Linker::new(&engine);
        add_to_linker_sync(&mut linker)
            .map_err(|e| PluginError::Host(format!("WASI p2 linker: {e:#}")))?;
        BasaltPlugin::add_to_linker::<_, HasSelf<_>>(&mut linker, |data: &mut PluginData| data)
            .map_err(|e| PluginError::Host(format!("bindgen linker: {e:#}")))?;

        let mut runtimes: Vec<PluginRuntime> = Vec::with_capacity(ready.len() + failed.len());
        for (manifest, dir) in ready {
            let component_path = dir.join(COMPONENT_FILE);
            let compiled = std::fs::read(&component_path)
                .map_err(|e| format!("cannot read component: {e:#}"))
                .and_then(|bytes| {
                    Component::new(&engine, &bytes).map_err(|e| format!("compile: {e:#}"))
                });
            match compiled {
                Ok(component) => runtimes.push(PluginRuntime {
                    manifest,
                    dir,
                    component: Some(component),
                    instance: None,
                    failure: None,
                }),
                Err(reason) => {
                    ctx.log
                        .error(&format!("plugin `{}`: {reason}", manifest.id));
                    runtimes.push(PluginRuntime {
                        manifest,
                        dir,
                        component: None,
                        instance: None,
                        failure: Some(reason),
                    });
                }
            }
        }
        for f in failed {
            ctx.log.error(&format!("plugin `{}`: {}", f.id, f.reason));
            runtimes.push(PluginRuntime {
                manifest: fallback_manifest(&f.id),
                dir: f.dir,
                component: None,
                instance: None,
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
        let rt = &mut self.runtimes[idx];
        if rt.instance.is_some() || rt.failure.is_some() {
            return;
        }

        let id = rt.manifest.id.clone();
        let Some(component) = rt.component.clone() else {
            return; // discovery failure already recorded
        };
        let exports = match PluginExports::resolve(&component, &id) {
            Ok(e) => e,
            Err(e) => {
                let reason = e.to_string();
                rt.failure = Some(reason.clone());
                self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
                return;
            }
        };
        let data = self.engine_host.store(
            &self.ctx,
            &rt.manifest,
            &self.contributions,
            &self.subscriptions,
        );
        let mut store = Store::new(self.engine_host.engine(), data);
        store.limiter(|data| &mut data.limiter);
        self.engine_host.arm_epoch(&mut store);

        match self.linker.instantiate(&mut store, &component) {
            Ok(instance) => {
                let init = instance.get_typed_func::<(), ()>(&mut store, exports.init);
                match init.and_then(|f| {
                    self.engine_host.arm_epoch(&mut store);
                    f.call(&mut store, ())
                }) {
                    Ok(()) => {
                        rt.instance = Some((store, instance));
                        self.ctx.log.info(&format!("plugin `{id}`: Loaded"));
                    }
                    Err(e) => {
                        rt.failure = Some(format!("init failed: {e:#}"));
                        let reason = rt.failure.clone().unwrap_or_default();
                        self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
                    }
                }
            }
            Err(e) => {
                rt.failure = Some(format!("instantiation failed: {e:#}"));
                let reason = rt.failure.clone().unwrap_or_default();
                self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
            }
        }
    }

    /// Call the guest's `deinit` export (if the plugin is live) and drop its
    /// instance. Contributions/subscriptions are detached by the caller so
    /// both `shutdown` and `disable` share the teardown.
    fn unload(&mut self, idx: usize) {
        let rt = &mut self.runtimes[idx];
        if let Some((mut store, instance)) = rt.instance.take() {
            let id = rt.manifest.id.clone();
            self.engine_host.arm_epoch(&mut store);
            let exports = rt
                .component
                .clone()
                .map(|c| PluginExports::resolve(&c, &id))
                .transpose();
            match exports {
                Ok(Some(exports)) => {
                    if let Ok(deinit) =
                        instance.get_typed_func::<(), ()>(&mut store, exports.deinit)
                    {
                        if let Err(e) = deinit.call(&mut store, ()) {
                            self.ctx
                                .log
                                .warn(&format!("plugin `{id}`: deinit failed: {e:#}"));
                        }
                    }
                }
                Ok(None) => {}
                Err(e) => self.ctx.log.warn(&format!("plugin `{id}`: {e:#}")),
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
    /// on each live instance (dependents unload before their deps, ADR-054 §8).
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

    /// Route a command id to the owning plugin's `handle-command` export,
    /// resolving the owner from the contributions recorded at `init`.
    pub fn execute_command(&mut self, command_id: &str) -> Result<()> {
        let owner = self
            .contributions
            .owner_of_command(command_id)
            .ok_or_else(|| PluginError::Host(format!("no plugin owns command `{command_id}`")))?;

        let idx = self
            .index_of(&owner)
            .ok_or_else(|| PluginError::Unknown(owner.clone()))?;

        let rt = &mut self.runtimes[idx];
        let component = rt
            .component
            .clone()
            .ok_or_else(|| PluginError::Host(format!("plugin `{owner}` has no component")))?;
        let exports = PluginExports::resolve(&component, &owner)?;
        let (store, instance) = rt
            .instance
            .as_mut()
            .ok_or_else(|| PluginError::Host(format!("plugin `{owner}` is not loaded")))?;
        self.engine_host.arm_epoch(store);

        let handle_command = instance
            .get_typed_func::<(String,), ()>(&mut *store, exports.handle_command)
            .map_err(|e| {
                PluginError::Host(format!("plugin `{owner}`: no handle-command: {e:#}"))
            })?;
        let result = handle_command.call(&mut *store, (command_id.to_string(),));
        if let Err(e) = result {
            // A trap (runaway epoch, OOM ceiling) must not be recoverable from:
            // never reuse the instance. Mark Failed and detach contributions so
            // the dead plugin stops routing (T18 vectors 3/4).
            let reason = format!("plugin `{owner}`: handle-command: {e:#}");
            self.mark_failed(idx, &owner, reason.clone());
            return Err(PluginError::Host(reason));
        }
        Ok(())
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
        let idx = self
            .index_of(plugin_id)
            .ok_or_else(|| PluginError::Unknown(plugin_id.clone()))?;
        let rt = &mut self.runtimes[idx];
        let component = rt
            .component
            .clone()
            .ok_or_else(|| PluginError::Host(format!("plugin `{plugin_id}` has no component")))?;
        let exports = PluginExports::resolve(&component, plugin_id)?;
        let (store, instance) = rt
            .instance
            .as_mut()
            .ok_or_else(|| PluginError::Host(format!("plugin `{plugin_id}` is not loaded")))?;
        self.engine_host.arm_epoch(store);

        let handle_event = instance
            .get_typed_func::<(String, String), ()>(&mut *store, exports.handle_event)
            .map_err(|e| {
                PluginError::Host(format!("plugin `{plugin_id}`: no handle-event: {e:#}"))
            })?;
        let result = handle_event.call(&mut *store, (event.to_string(), payload.to_string()));
        if let Err(e) = result {
            // Same trap isolation as execute_command: a runaway subscriber is
            // failed and detached, never delivered to again (T18 vectors 3/4).
            let reason = format!("plugin `{plugin_id}`: handle-event: {e:#}");
            self.mark_failed(idx, plugin_id, reason.clone());
            return Err(PluginError::Host(reason));
        }
        Ok(())
    }

    /// Mark a plugin `Failed` and drop its instance after a trapped guest call
    /// (runaway epoch / memory ceiling — the store is unusable after a trap).
    /// Contributions and subscriptions are detached so a dead plugin stops
    /// routing. The plugin can still be re-enabled later (retries `init`).
    fn mark_failed(&mut self, idx: usize, id: &PluginId, reason: String) {
        {
            let rt = &mut self.runtimes[idx];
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
    /// be `Send` across the Tauri command/app threads (ADR-054 threading).
    #[test]
    fn host_is_send() {
        fn assert_send<T: Send>() {}
        assert_send::<PluginHost>();
    }
}
