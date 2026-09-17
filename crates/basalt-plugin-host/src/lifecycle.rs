//! Plugin lifecycle: per-plugin load → init → deinit.
//!
//! Each plugin is a wasm component file loaded from disk, compiled once
//! into a `Component` (reused across enable/disable cycles), and kept in
//! a `Linker` keyed to the crate's `basalt-plugin` world. Instantiation
//! creates a `Store<PluginData>` + `Instance`, then calls the plugin's
//! `init()` export. Shutdown walks the dependency graph in reverse order
//! calling `deinit()`.
//!
//! A failing plugin is logged and marked `Failed { reason }`; boot
//! continues with the remaining plugins (ADR-054 §8: graceful degradation).

use std::path::PathBuf;
use std::sync::Arc;

use wasmtime::component::{Component, ComponentExportIndex, HasSelf, Instance, Linker};
use wasmtime::Store;
use wasmtime_wasi::p2::add_to_linker_sync;

use crate::discovery;
use crate::engine::{BasaltPlugin, EngineHost, PluginData};
use crate::registry_adapter::ContributionRegistry;
use crate::types::*;

/// The world's `plugin` interface exports, resolved once per component.
/// wasmtime 48 resolves `&str` names only at the component root, but the
/// exports nest under the interface instance (`basalt:plugin/plugin@0.1.0`),
/// so callers must drill down with `ComponentExportIndex` (T6 finding).
struct PluginExports {
    init: ComponentExportIndex,
    deinit: ComponentExportIndex,
    handle_command: ComponentExportIndex,
}

const PLUGIN_IFACE: &str = "basalt:plugin/plugin@0.1.0";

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
        })
    }
}

/// Per-plugin runtime state held by the lifecycle manager.
struct PluginRuntime {
    manifest: PluginManifest,
    dir: PathBuf,
    /// Compiled component — reusable across enable/disable cycles.
    component: Component,
    /// Live instance (None when disabled or failed).
    instance: Option<(Store<PluginData>, Instance)>,
    /// Failure reason, if instantiation/init failed.
    failure: Option<String>,
}

impl PluginRuntime {
    fn info(&self) -> PluginInfo {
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
        }
    }
}

/// Lifecycle manager for all plugins loaded from a directory.
pub struct PluginLifecycle {
    ctx: Arc<PluginContext>,
    engine_host: EngineHost,
    /// Linker with WASI p2 + bindgen world registered — shared by all plugins.
    linker: Linker<PluginData>,
    /// Runtimes in topological (dep) order.
    runtimes: Vec<PluginRuntime>,
}

impl PluginLifecycle {
    /// Discover + compile + init every plugin in `ctx.plugins_dir`.
    ///
    /// Errors only on discovery-level failures (bad manifest, missing
    /// component, dependency cycle). Per-plugin instantiation/init failures
    /// are isolated: logged through the ctx log port, marked Failed, boot
    /// continues.
    pub fn boot(ctx: Arc<PluginContext>, config: &PluginConfig) -> Result<Self> {
        let discovered = discovery::discover(&ctx.plugins_dir)?;

        let engine_host = EngineHost::new(config)?;
        let engine = engine_host.engine().clone();

        let mut linker: Linker<PluginData> = Linker::new(&engine);
        add_to_linker_sync(&mut linker)
            .map_err(|e| PluginError::Host(format!("WASI p2 linker: {e}")))?;
        BasaltPlugin::add_to_linker::<_, HasSelf<_>>(&mut linker, |data: &mut PluginData| data)
            .map_err(|e| PluginError::Host(format!("bindgen linker: {e}")))?;

        let mut runtimes: Vec<PluginRuntime> = Vec::with_capacity(discovered.len());
        for (manifest, dir) in discovered {
            let component_path = dir.join(COMPONENT_FILE);
            let bytes = std::fs::read(&component_path).map_err(|e| PluginError::Wasm {
                id: manifest.id.clone(),
                message: format!("cannot read component: {e}"),
            })?;
            let component = Component::new(&engine, &bytes).map_err(|e| PluginError::Wasm {
                id: manifest.id.clone(),
                message: format!("compile: {e}"),
            })?;
            runtimes.push(PluginRuntime {
                manifest,
                dir,
                component,
                instance: None,
                failure: None,
            });
        }

        let mut lifecycle = Self {
            ctx,
            engine_host,
            linker,
            runtimes,
        };

        // Initialize in dependency order; errors are isolated per plugin.
        let ids: Vec<PluginId> = lifecycle
            .runtimes
            .iter()
            .map(|r| r.manifest.id.clone())
            .collect();
        for id in ids {
            lifecycle.init_plugin(&id);
        }

        Ok(lifecycle)
    }

    /// Instantiate + call `init` for one plugin. Failures are logged, not
    /// propagated (boot must always complete).
    fn init_plugin(&mut self, plugin_id: &str) {
        let idx = match self
            .runtimes
            .iter()
            .position(|r| r.manifest.id == plugin_id)
        {
            Some(i) => i,
            None => return,
        };
        let rt = &mut self.runtimes[idx];
        if rt.instance.is_some() || rt.failure.is_some() {
            return;
        }

        let id = rt.manifest.id.clone();
        let exports = match PluginExports::resolve(&rt.component, &id) {
            Ok(e) => e,
            Err(e) => {
                let reason = e.to_string();
                rt.failure = Some(reason.clone());
                self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
                return;
            }
        };
        let data = self.engine_host.store(&self.ctx, &rt.manifest);
        let mut store = Store::new(self.engine_host.engine(), data);

        match self.linker.instantiate(&mut store, &rt.component) {
            Ok(instance) => {
                let init = instance.get_typed_func::<(), ()>(&mut store, exports.init);
                match init.and_then(|f| f.call(&mut store, ())) {
                    Ok(()) => {
                        rt.instance = Some((store, instance));
                        self.ctx.log.info(&format!("plugin `{id}`: Loaded"));
                    }
                    Err(e) => {
                        rt.failure = Some(format!("init failed: {e}"));
                        let reason = rt.failure.clone().unwrap_or_default();
                        self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
                    }
                }
            }
            Err(e) => {
                rt.failure = Some(format!("instantiation failed: {e}"));
                let reason = rt.failure.clone().unwrap_or_default();
                self.ctx.log.error(&format!("plugin `{id}`: {reason}"));
            }
        }
    }

    /// Shut down all plugins in reverse dependency order, calling `deinit()`
    /// on each live instance (dependents unload before their deps, ADR-054 §8).
    pub fn shutdown(&mut self) {
        for rt in self.runtimes.iter_mut().rev() {
            if let Some((mut store, instance)) = rt.instance.take() {
                let id = rt.manifest.id.clone();
                match PluginExports::resolve(&rt.component, &id) {
                    Ok(exports) => {
                        if let Ok(deinit) =
                            instance.get_typed_func::<(), ()>(&mut store, exports.deinit)
                        {
                            if let Err(e) = deinit.call(&mut store, ()) {
                                self.ctx
                                    .log
                                    .warn(&format!("plugin `{id}`: deinit failed: {e}"));
                            }
                        }
                    }
                    Err(e) => self.ctx.log.warn(&format!("plugin `{id}`: {e}")),
                }
                self.ctx.log.info(&format!("plugin `{id}`: unloaded"));
            }
        }
    }

    /// Snapshot status of every plugin, in dependency order.
    pub fn plugins(&self) -> Vec<PluginInfo> {
        self.runtimes.iter().map(|rt| rt.info()).collect()
    }

    /// Route a command id to the owning plugin's `handle-command` export
    /// (via the contribution registry).
    pub fn execute_command(
        &mut self,
        registry: &ContributionRegistry,
        command_id: &str,
    ) -> Result<()> {
        let owner = registry
            .owner_of_command(command_id)
            .ok_or_else(|| PluginError::Host(format!("no plugin owns command `{command_id}`")))?;

        let idx = self
            .runtimes
            .iter()
            .position(|r| r.manifest.id == owner)
            .ok_or_else(|| PluginError::Unknown(owner.clone()))?;

        let rt = &mut self.runtimes[idx];
        let exports = PluginExports::resolve(&rt.component, &owner)?;
        let (store, instance) = rt
            .instance
            .as_mut()
            .ok_or_else(|| PluginError::Host(format!("plugin `{owner}` is not loaded")))?;

        let handle_command = instance
            .get_typed_func::<(String,), ()>(&mut *store, exports.handle_command)
            .map_err(|e| PluginError::Host(format!("plugin `{owner}`: no handle-command: {e}")))?;
        handle_command
            .call(&mut *store, (command_id.to_string(),))
            .map_err(|e| PluginError::Host(format!("plugin `{owner}`: handle-command: {e}")))?;
        Ok(())
    }
}
