//! Plugin lifecycle: per-plugin load → init → deinit.
//!
//! Root module of the host. `boot(ctx)` discovers + instantiates every
//! plugin; `shutdown()` unloads in reverse dependency order.
//!
//! Structure:
//! - `capabilities` — capability grants + enforcement (ADR-054 §7)
//! - `discovery` — scan plugin dirs, validate manifests, topo-sort deps
//! - `engine` — wasmtime engine + bindgen'd world (`basalt-plugin`)
//! - `host_functions` — WIT Host impls routing to app ports
//! - `lifecycle` — state machine (loading, running, unloading)
//! - `registry_adapter` — contribution bookkeeping (command/view routing)
//! - `types` — public types, ports, errors

pub mod capabilities;
pub mod discovery;
pub mod engine;
pub mod host_functions;
pub mod lifecycle;
pub mod registry_adapter;
pub mod types;

pub use types::{
    PluginConfig, PluginContext, PluginError, PluginId, PluginInfo, PluginManifest, PluginStatus,
    Result,
};
