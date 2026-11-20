# ADR-046: WASM Plugin Host — Wasmtime Component Model, WIT Contract, Registry Integration

**Decision (TL;DR):** Plugin host as a deep Rust module (`PluginHost`) hosting third-party WASM components on wasmtime, contract-typed by a versioned WIT world, integrating through the existing ADR-011 registries

## Status

Accepted (2026-09-16)

## Extends

- [ADR-011](../foundations/011-registry-driven-workbench.md) (Registry-Driven Workbench — Phase 5: plugin host)
- [ADR-029](029-core-plugin-architecture.md) (Core Plugin Architecture — registration surfaces)
- [ADR-030](../foundations/030-settings-system-architecture.md) (Settings System — Tier 3 plugin storage)

## Context

Basalt's goal is an Obsidian-class workspace that third parties can extend. ADR-011 Phase 5 deferred the plugin host until registries were consumed by first-party features; ADR-029 defined the registration surfaces (views, commands, ribbon, settings) that plugins will share.

Research (2026-09-16, `docs/research/plugin-systems/`) surveyed the reference architectures:

- **Obsidian** — unbundled JS in the app's own renderer process, zero sandbox, full Node.js access. Proven at scale (7,685 community plugins) but the no-permission model is the ecosystem's persistent criticism and produced real incidents (2026 PHANTOMPULSE RAT malware campaign).
- **VS Code** — separate Node.js extension-host process, proxy API over IPC, lazy activation, no DOM access. Strong isolation but every API call pays serialization overhead, and extensions cannot directly extend the editor.
- **Zed** — WASM Component Model: extensions are Rust compiled to `wasm32-wasip2` components, hosted on wasmtime, contract-typed by versioned WIT worlds, per-extension `Store` with a `CapabilityGranter`, epoch-interruption scheduling. Production-shipping since 2024.

Basalt's position is unusual: the popular Obsidian plugin features are already native (Dataview→DQL, Excalidraw→drawing, Kanban, Tasks, Templates, Calendar, Graph, Mermaid, KaTeX, Canvas). The plugin system serves the **long tail** — integrations, custom views, editor extensions, automation — not the mainstream feature set. That changes the security calculus: capability-scoped access suffices, and WASM's mechanical sandbox makes "write-once security" the default rather than a review process.

Basalt already ships WASM infrastructure (`crates/basalt-wasm/`: `graph-wasm`, `frontmatter-wasm`, C-ABI bridges) and the registry spine plugins register into. The WASM component model is production-usable today: Rust 1.82 made `wasm32-wasip2` tier-2 (components build with plain `cargo build`), WASI 0.2 is stable, and wasmtime + wit-bindgen generate typed bindings on both sides from one WIT file.

## Decision

### Governing principle

**A plugin is a WASM component compiled against a versioned WIT world. A deep Rust module (`PluginHost`) discovers, hosts, and unloads plugins; plugin contributions flow into the existing registries through the identical path first-party features use. The shell renders from registries and never imports plugin code.**

### The module interface

`PluginHost` is the deep module (codebase-design vocabulary). Five lifecycle methods plus two dispatch/read seams, all behavior behind them:

```rust
pub struct PluginHost { /* private */ }

impl PluginHost {
    /// Discover all plugins, instantiate in dependency order, init, register contributions.
    /// Error isolation: a failing plugin is logged, marked `Failed { reason }`, skipped;
    /// boot continues (only an unreadable plugins dir fails boot).
    pub fn boot(ctx: Arc<PluginContext>, config: &PluginConfig) -> Result<Self, PluginError>;

    /// Graceful shutdown in reverse-dependency order. Infallible: one plugin's
    /// failing `deinit` is logged and the rest still unload.
    pub fn shutdown(&mut self);

    /// Runtime enable / disable (calls init / deinit, re-registers / detaches
    /// contributions and subscriptions).
    pub fn enable(&mut self, id: &str) -> Result<(), PluginError>;
    pub fn disable(&mut self, id: &str) -> Result<(), PluginError>;

    /// Snapshot of every plugin with status (Loaded | Failed{reason} | Disabled).
    pub fn plugins(&self) -> Vec<PluginInfo>;

    /// Route a command id to the plugin that registered it — the host→guest leg
    /// of `ui::register-command`.
    pub fn execute_command(&mut self, command_id: &str) -> Result<(), PluginError>;

    /// Plugin ids subscribed to `event` (T1). The delivery pass and the e2e test
    /// read this before dispatching `handle-event`.
    pub fn subscribers_of(&self, event: &str) -> Vec<PluginId>;
}
```

This refines the original five-method sketch (2026-09-16) after implementation clarified the shapes; the architecture is unchanged, but the earlier signatures no longer matched the code and were superseded:

- **`Arc<PluginContext>` + `&PluginConfig`.** `PluginContext` holds ten `Arc<dyn Port>` fields and is cloned into every per-plugin store, so `Arc` shares the one context rather than cloning the port set per call — and lets the app retain its own handle. Engine tuning (incremental cache, epoch timer) has to enter from the app somewhere; `&PluginConfig` makes it explicit and test-overridable instead of a hidden global.
- **`shutdown` returns `()`.** Teardown is infallible by design: one plugin's failing `deinit` must not block unloading the rest at app exit, so per-plugin errors are logged and skipped. A `Result` would advertise a decision the caller cannot act on.
- **`plugins()` returns an owned `Vec`.** `PluginInfo` is assembled on demand from internal runtime state; there is no stored slice to borrow. `&[PluginInfo]` would force a cached mirror of that state — a second source of truth invalidated on every lifecycle transition. Owned snapshots also serialize straight to the UI over IPC.
- **`enable`/`disable` borrow the id (`&str`).** The caller already holds the id (a command argument, a UI selection); taking `PluginId` by value would allocate just to look up. When `PluginId` becomes a newtype this becomes `&PluginId` — same borrow semantics.
- **`execute_command` + `subscribers_of` belong to the interface.** The original five-method sketch omitted the host→guest legs: without `execute_command` a registered command can never run, and event delivery has to ask who subscribed. Both are dispatch/read seams, not new state.

`PluginContext` carries only ports (interfaces): vault read/write, metadata, storage, logging, events, editor bridge, search, HTTP, and the registry adapter. (The plugin **settings** contribution path — §12 Phase 0's "commands + settings" — is still open; tracked in the plugin-system map.) The implementation composes internal modules with their own internal seams: `PluginDiscovery` (scan `.basalt/plugins/`, parse manifests, validate worlds, topological sort), `PluginLifecycle` (per-plugin state machine, error isolation), `WasmtimeEngine` (shared engine, incremental compilation cache, epoch timer), `HostFunctions` (WIT-generated host implementations), `RegistryAdapter` (routes WIT calls to existing registries), `CapabilityEnforcer` (grants from manifest capabilities).

### The WIT world — `basalt:plugin@0.2.0`

The world is the single source of truth for the plugin contract; host and guest bindings are generated from it. Versioned via the WIT package (`basalt:plugin@0.2.0`); a host refuses components whose world it cannot satisfy. The world is currently at **0.2.0** (bumped 2026-09-18, adding `ui::open-leaf` and `ui::prompt`; see §"WIT world bump 0.2.0" below).

| Interface  | Functions                                                                                                                   | Gated by                 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `vault`    | read-note, list-notes, path-exists, write-note, create-note, delete-note, rename-note                                       | write ops: `vault:write` |
| `metadata` | frontmatter, all-tags, backlinks, outgoing-links                                                                            | —                        |
| `editor`   | register-extension(declarative spec)                                                                                        | `editor:cm6`             |
| `ui`       | register-view, register-command, execute-command, add-ribbon-icon, add-status-bar, show-notice, show-modal, add-setting-tab | `ui:register`            |
| `net`      | http-request                                                                                                                | `net:http`               |
| `storage`  | get, set, delete, keys (Tier 3 `.basalt/plugins/<id>/data.json`)                                                            | `storage:kv`             |
| `search`   | query                                                                                                                       | `search:query`           |
| `logging`  | log-info, log-warn, log-error                                                                                               | —                        |

Design choices: string paths over resource handles (no stale-handle class); `result<T, string>` for fallible ops; `option<T>` for optional params; CM6 extensions as **declarative JSON specs**, not arbitrary editor code (see below).

### Manifest & capabilities

`manifest.json` in the plugin directory declares `id`, `name`, `version`, `minBasaltVersion`, `apiVersion`, `dependencies`, `isDesktopOnly`, and `capabilities: ["vault:read", "editor:cm6", …]`. The host validates the capability set at discovery, seeds the per-plugin `CapabilityGranter` with the declared grants, and returns `Err` for any WIT call whose capability is not granted. WASM memory isolation is the mechanical backstop; capabilities are the policy layer (Zed's `CapabilityGranter` pattern).

### Threading model

Three threads, message-passing, plugin code never on the app's hot paths:

- **Webview (Chromium)** — React, CM6 editor, plugin UI. Never blocked by plugins (async IPC).
- **Rust host (napi)** — commands, registry routing, host-function dispatch. Sends messages, never waits on plugin compute.
- **Plugin pool (tokio blocking tasks, one per plugin)** — WASM execution, host-function implementations. A plugin's panic or infinite loop is contained to its task and trapped by epoch interruption (wasmtime `increment_epoch` on a ~100ms background timer).

Editor extensions bridge as: WASM exports a declarative spec → host forwards via host event → webview TypeScript constructs the real CM6 `Extension` into the editor `Compartment`. No plugin code ever executes in the webview.

### CM6 extension bridge

Plugins describe editor extensions as JSON specs, hosting a fixed set of kinds: `decoration` (marks/widgets), `keymap` (key bindings), `state-field` (editor state), `view-plugin` (view behavior). The host reconstructs real CM6 `Extension` objects on the webview side — deliberately not arbitrary CM6 code, keeping plugin code inside the sandbox. Richer kinds (e.g. arbitrary `ViewPlugin` with DOM access) are deferred to later world versions.

### Migration path

- **Phase 0 (foundation)** — `apps/plugins/host/`; WIT world; wasmtime engine + cache; discovery + lifecycle; host functions for vault/metadata/storage/logging; registry adapter for commands + settings; `boot`/`shutdown` end-to-end.
- **Phase 1 (editor)** — `editor::register_extension`; CM6 bridge; `decoration` + `keymap` kinds.
- **Phase 2 (full UI)** — `ui::register_view` (dock panels), ribbon, status bar; `state-field` + `view-plugin` kinds.
- **Phase 3 (network + search)** — `net::http_request`, `search::query`, capability gating.
- ~~**Phase 4 (JS authors)** — Javy-style JS→WASM pipeline; same WIT world, different compilation target.~~ **Dropped 2026-09-16 by T2 decision** (wayfinder ticket): WASM-only plugins, no JS authoring path. Core plugins already cover the common feature set, AI-assisted Rust authoring lowers the bar for community plugins, and Javy's output (core modules, void-void exports, one-shot invocation) is incompatible with the component-model world and stateful plugin lifecycle. Any `wasm32-wasip2`-targeting language works with the same WIT world.
- **Phase 5 (marketplace)** — GitHub-based registry, in-app discovery/install/update (Obsidian model).

**On phase ordering (2026-09-17).** The WIT world is a _single versioned contract_: a guest component declares all its interfaces at compile time, so shipping world `0.1.0` with only the Phase 0 host functions would force a world bump the moment `editor`/`ui`/`net`/`search` landed — recompiling every guest. Phase 0 therefore implements the **full host-function surface** (capability-gated and inert until a guest calls it), while Phases 1–3 deliver the _app-side integration_ each interface needs: the CM6 bridge, dock/ribbon/status rendering, and the T1 event-delivery pass. Phase labels track app-side integration, not the presence of host stubs. (The world has since bumped to `0.2.0`; Phase 4 below remains dropped.)

## Non-goals

- **Process-isolated extension host** (VS Code model) — ruled out; the WASM sandbox provides equivalent isolation in-process, and process isolation would forbid the direct CM6 declarative bridge.
- **Obsidian plugin compatibility layer** — deferred until Basalt's own API stabilizes.
- **Plugin-to-plugin direct calls** — plugins interoperate through the vault, storage, and future events; no `app.plugins.plugins[id]` equivalent.
- **Arbitrary CM6 extension code** — declarative specs only; richer kinds are future world versions, not v0.1.0/v0.2.0.
- **Mobile plugin support** — desktop only for the foreseeable future.
- **Auto-updates** — user-initiated updates by design (Obsidian's supply-chain lesson).

## Consequences

- **Security by construction**: a plugin cannot touch anything outside its WIT imports; capability grants are enforced twice (policy check at the seam, memory isolation underneath).
- **The shell is untouched**: plugins hit the same registries as first-party features (ADR-011), rendered identically; "plugin story is the architecture, not a separate project" is now literal.
- **Type safety at the boundary**: host and guest both generated from one WIT file; version mismatches fail at instantiation, not at runtime.
- **Performance**: WASM execution on a blocking pool never touches the webview frame budget or Rust main thread; cold compile cached by wasmtime's incremental compilation cache; the editor hot path runs wholly in the webview once constructed. Benchmark at ≥10 plugins before Phase 1 ships.
- **WIT world is a versioned contract**: API additions are new `basalt:plugin@0.x.y` versions; the host accepts a window of versions with a deprecation path.
- **New crate** `apps/plugins/host/` in the workspace; new frontend feature `features/plugins/` (manager UI + IPC) lands with Phase 0.
- **Guest SDK** (a `basalt-plugin-sdk` crate exporting the generated guest bindings + helpers) is the companion artifact — the author-facing contract, kept in lockstep with the WIT world.

## See also

- `docs/research/plugin-systems/plugin-host-architecture.md` — full design document (module decomposition, WIT world detail, threading flows, risks).
- `docs/research/plugin-systems/` — the five research reports this decision is grounded in.
