//! `PluginHost` — instantiate + run ADR-046 WASM plugins.
//!
//! The one-call entry point is [`PluginHost::boot`], which discovers every
//! plugin under `ctx.plugins_dir`, compiles it, runs `init`, and records its
//! contributions; `shutdown` unloads in reverse dependency order. Runtime
//! management is `enable`/`disable`; `plugins()` snapshots status.
//!
//! Structure:
//! - `capabilities` — capability grants + enforcement (ADR-046 §Manifest & capabilities)
//! - `discovery` — scan plugin dirs, validate manifests, topo-sort deps
//! - `engine` — wasmtime engine + bindgen'd world (`basalt-plugin`)
//! - `host_functions` — WIT Host impls routing to app ports
//! - `host` — `PluginHost` (the external seam) + per-plugin lifecycle
//! - `registry_adapter` — host-internal contribution/subscription bookkeeping
//! - `types` — public types, ports, errors

pub(crate) mod capabilities;
pub(crate) mod discovery;
pub(crate) mod engine;
pub(crate) mod host;
pub(crate) mod host_functions;
pub(crate) mod registry_adapter;
pub mod types;

pub use host::{GuestCall, GuestRun, PluginHost};
pub use types::noop;
pub use types::{
    EditorPort, EventsPort, HttpResponseData, LogPort, MetadataPort, NetPort, PluginConfig,
    PluginContext, PluginError, PluginId, PluginInfo, PluginManifest, PluginStatus, PromptPort,
    RegistryAdapter, Result, SearchPort, StoragePort, VaultPort,
};
