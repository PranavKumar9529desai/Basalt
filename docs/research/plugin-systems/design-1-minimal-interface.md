# Design 1: A Minimal Interface for the WASM Plugin Host

**Date:** 2026-09-16
**Design thread:** `basalt-plugin-host` module interface — "minimize the interface"
**Constraint honored:** 1–3 entry points. **Result: 3** (`boot`, `invoke`, `Drop`).
**Companion research:** `wasm-plugin-runtime.md` (wasmtime/WIT/Component Model), `obsidian-plugin-architecture.md` (registry lifecycle), ADR-011 / ADR-029 / ADR-030.

---

## The pitch

> **The one thing the shell does with plugins is boot the host.**
> The Module discovers, validates, isolates, initializes, capability-gates, and
> persists every plugin, then delivers one typed contribution batch into the
> existing registries — `viewRegistry`, `leafRegistry`, `commandService`,
> `settingsRegistry`. The shell never enumerates plugins, never touches a
> plugin's store, never routes a registry call, and never learns a plugin's id
> in production code. It holds the host, forwards one inbound channel, and
> drops it at exit.

```rust
// The entire seam, in full.
let _host = PluginHost::boot(HostDeps { vault, search, sink, net: None })?;
// … keep it alive; invoke() when the frontend calls back; Drop at shutdown.
```

Everything else — discovery, manifests, wasmtime engine, per-plugin Stores,
WIT host functions, capability enforcement, lifecycle, Tier-3 persistence,
contribution routing, CM6 extension assembly — is **behind the seam**.

---

## 1. The Interface

### 1.1 The seam (what callers import)

One crate: `crates/basalt-plugin-host`. It is the only thing the shell imparts
knowledge from; the only other consumer of its types is the frontend mirror
package (`packages/plugins`), which imports the _data_ types, never the
implementation.

```rust
//! basalt-plugin-host — the Module: everything behind the seam.

/// The host. Opaque handle; `!Clone`; `Send + Sync` (all guest work happens
/// on the Module's own plugin thread and is serialized per plugin).
pub struct PluginHost { /* private */ }

/// Everything the Module needs from the app. One struct, constructed by the
/// shell. Fields are the *capabilities*; adding one is a field change, never
/// a method change.
pub struct HostDeps {
    /// Vault filesystem capability, rooted at the vault. Required.
    pub vault: Arc<dyn VaultApi>,
    /// Full-text / DQL search capability. Required.
    pub search: Arc<dyn SearchApi>,
    /// Outbound channel: one contribution batch at boot, event batches after.
    /// The Module never reaches into the shell; the sink is the only exit.
    pub sink: Arc<dyn ContributionSink>,
    /// Host-proxied HTTP. `None` = the net capability is linked but every
    /// call is denied ("capability not granted"). Present = enforced through
    /// the adapter's `allowed_hosts` policy.
    pub net: Option<Arc<dyn NetApi>>,
}

impl PluginHost {
    /// THE entry point. Scans `.basalt/plugins`, validates manifests, filters
    /// by the vault-tier `enabled_plugins` set, instantiates each enabled
    /// plugin into its own wasmtime Store, runs guest `init`, routes
    /// contributions, pushes one `ContributionBatch` to `sink`, returns.
    /// Environment errors only — plugin failures ride the batch as reports.
    pub fn boot(deps: HostDeps) -> Result<PluginHost, BootError>;

    /// THE inbound channel. Every frontend callback funnels here as a
    /// versioned call: run command, editor round-trip, enable/disable, list.
    pub fn invoke(&self, call: PluginCall) -> Result<serde_json::Value, InvokeError>;
}

impl Drop for PluginHost { /* teardown, see §1.5 */ }
```

**Three entry points.** Why not `new()` + `boot()` + `shutdown()`:
an un-booted host is not a valid state (there is nothing to hold or cancel),
so `new` folds into `boot` — construction and activation are one atomic act
returning `Result<Self>`. `shutdown` folds into `Drop` — teardown is
deterministic resource release and Rust already calls `Drop` for free; a
`shutdown()` method exists only if teardown must be _reversible_, which a
plugin host never is.

Counted strictly: **2 named methods + `Drop`**; if `Drop` is not counted as
an entry point, the seam is **2 methods and 1 struct**.

### 1.2 Inbound calls (the `invoke` channel)

The frontend never builds plugin-by-plugin IPC commands. One Tauri command
(`plugin_invoke`) bridges one enum:

```rust
pub enum PluginCall {
    /// Community-plugins pane: installed plugins, versions, enabled state,
    /// load reports (including failed/skipped).
    ListPlugins,
    /// Persist (vault-tier setting) and live-apply an enable/disable change.
    SetEnabled { plugin_id: String, enabled: bool },
    /// Guest callback: run command `command_id` in `plugin_id`.
    /// `args` is an opaque JSON string; WIT-level types stay small.
    RunCommand { plugin_id: String, command_id: String, args: String },
    /// Editor-API round-trip: the editor lives in the webview, so editor
    /// imports from a guest are relayed here and answered with the result.
    Editor { plugin_id: String, op: String, payload: String },
}

pub enum EditorOp {
    GetActiveFile,                  // -> Option<String>
    GetCursor,                      // -> { line, ch }
    ReplaceRange { range: Range, text: String }, // -> ()
    // …grows by variant, not by entry point.
}
```

### 1.3 Outbound data (the sink payload)

One delivery type, one message per boot + one per lifecycle change. The
frontend mirror package (`packages/plugins`) mirrors these as TS and commits
them into the existing registries — the registries are TS-only today, so
"self-registration" is a typed hand-off across the IPC boundary, not a Rust
call into a TS object.

```rust
pub struct ContributionBatch {
    pub additions: Vec<Contribution>,
    pub removals:  Vec<ContributionRef>,  // exact inverse refs (plugin/id pairs)
    pub reports:   Vec<PluginReport>,     // per-plugin Loaded | Skipped{why} | Failed{err}
}

pub enum Contribution {
    Command      { plugin: String, id: String, title: String, icon: Option<String> },
    View         { plugin: String, id: String, name: String, side: ViewSide, closable: bool },
    Leaf         { plugin: String, id: String, name: String },
    Settings     { plugin: String, section: String, group: SettingsGroup, specs: Vec<SettingItemSpec> },
    Ribbon       { plugin: String, id: String, icon: String, title: String },
    EditorExtension(ExtensionSpec), // declarative CM6 descriptor — see §3.8
}

pub struct PluginReport {
    pub plugin_id: String,
    pub version: String,
    pub status: PluginStatus,   // Loaded | Skipped { reason } | Failed { error }
    pub capabilities: Vec<Capability>,
}
```

Invariants on the batch, by construction:

- **Namespacing is enforced inside the Module.** Every contribution id is
  rewritten to `plugin:view-id` / `plugin:command-id` before it leaves. The
  host refuses (reports) a plugin that registers a raw id colliding with a
  first-party id, instead of relying on the registries' overwrite-warn.
- **Additions are grouped per plugin**, in deterministic load order
  (manifest directory sorted by plugin id), contributions in guest
  registration order.
- **Removals are the exact inverse** — a disable or teardown emits the
  precise refs to unregister, so the frontend can clear only plugin-sourced
  entries and leave first-party registrations untouched.
- **Failure is data, not control flow.** A broken third-party plugin must
  not fail the app; it surfaces as `PluginReport::Failed` in the batch and
  in `ListPlugins`.

### 1.4 Error modes

**`BootError` — environment-level only.** Plugin-level failures never reach
`boot()`'s `Result`; they ride the batch.

| Error              | Meaning                                                     |
| ------------------ | ----------------------------------------------------------- |
| `AlreadyBooted`    | `boot()` called twice — shell programming error             |
| `VaultUnavailable` | vault capability gave no root                               |
| `Engine`           | wasmtime engine/compile setup failed (config, cache dir)    |
| `Io`               | `.basalt/plugins` unreadable (missing = `Ok`, zero plugins) |

**`InvokeError` — serialized to the frontend with a stable `kind` string.**

| Error                           | Meaning                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `NotReady`                      | `invoke` before the host finished booting                         |
| `UnknownPlugin` / `Disabled`    | routing guard                                                     |
| `UnknownCommand`                | command id not in that plugin's registered table                  |
| `CapabilityDenied`              | capability-granter refused a host import                          |
| `GuestTrap { plugin, message }` | wasm trap — message is the plugin's, never trusted beyond display |
| `BudgetExceeded`                | epoch deadline / fuel exhausted (infinite loop cut)               |
| `Io`                            | tier-3 persistence failure                                        |

### 1.5 Ordering (the lifecycle, as callers experience it)

**Boot (`boot()`), in order:**

1. Resolve `.basalt/plugins` (missing → empty vault → `Ok`, zero plugins).
2. Read vault-tier `enabled_plugins` from settings (Tier 2; disablement is a
   setting, never a directory absence).
3. Parse + validate manifests (id form, semver, `min_api_version`, declared
   capabilities). Invalid → `Skipped` report, continue.
4. Ensure the shared engine (once per process): component model, incremental
   compilation cache (keyed by module hash, persisted — restarts skip
   recompilation), pooling allocator, epoch interruption. Start the epoch
   ticker task once.
5. Per enabled plugin: compile (parallel across plugins), instantiate
   `Store` (WasiCtx + ResourceTable + `CapabilityGranter`), check guest
   `api-version` compatibility, arm the granter, call guest `init` under an
   epoch budget (registration-only contract — heavy work is invoked lazily,
   never in `init`).
6. Assemble one `ContributionBatch` (additions grouped per plugin + reports);
   push to the sink. The sink may buffer until the frontend's boot handshake
   completes — delivery timing is the sink's concern, ordering is the
   Module's guarantee.
7. Return `Ok(host)`. First paint is not gated (ADR-013/046): contributions
   commit whenever the batch arrives; docks/palette gain entries live.

**Runtime (`invoke`)**: per-plugin serialization on the Module's plugin
thread (a wasmtime `Store` is not `Send`; each plugin's store lives on that
thread and all calls into it are ordered). Capability checks re-run on every
host import — defense in depth, not just boot-time trust.

**Teardown (`Drop`)**, reverse of boot:
for each plugin, reverse order: call guest `unload` (best-effort under
budget; never panics), drop the store (guest memory and leased resources
die), then push the removal batch best-effort (sink may already be gone —
no-op). Stop the epoch ticker when the last host drops.

**Enable/disable at runtime** is a first-class host-internal operation
(unload → drop store → fresh instantiate → init → delta batch add/remove),
same as Obsidian's toggle. It costs the Module nothing new; the seam does
not grow.

### 1.6 Performance contract (what callers may rely on)

- **Boot is bounded and cache-warm after first run.** Compile cache makes
  repeat boots cheap; `init` runs under an epoch budget so no plugin can
  stall startup (a deliberate deviation from Obsidian, which gates the whole
  app on plugin load — the research doc's §7.1 notes this is Obsidian's
  worst startup hazard).
- **Steady-state host-call overhead is the Canonical ABI crossing** — small,
  constant; plugin work is expected to be I/O-bound (vault/search) where the
  crossing is noise.
- **Memory is capped per plugin** by the pooling allocator and fuel/store
  budgets; a runaway plugin is cut by `BudgetExceeded`, never by OOM.
- **Editor round-trips cost one sink hop + one invoke hop** (`Editor` relay).
  Editor ops are user-initiated, not per-keystroke — acceptable; if a plugin
  ever needs hot-path editor sync, a dedicated channel can be added _inside
  the sink_ without changing the seam.

---

## 2. Usage example

The Module is consumed in exactly two places: the Rust shell (boot + bridge)
and the frontend mirror (commit + client). Everything else in the app is
unaware plugins exist.

### 2.1 Rust shell — `apps/tauri/src-tauri`

```rust
// app_state.rs: one new slot.
pub struct AppState {
    // …existing fields…
    pub plugins: RwLock<Option<Arc<PluginHost>>>,
}

// boot pipeline (commands/boot.rs, after vault + search are live):
let vault_api = Arc::new(VaultApiImpl::new(state.vault.clone()));     // Adapter, §4
let search_api = Arc::new(SearchApiImpl::new(state.search.clone()));  // Adapter, §4
let sink = Arc::new(TauriSink::new(app.handle()));                    // Adapter, §4
let host = PluginHost::boot(HostDeps {
    vault: vault_api,
    search: search_api,
    sink,
    net: None, // default-deny until a NetAdapter lands
})?;
*state.plugins.write() = Some(Arc::new(host));

// The single bridge command. This is the ONLY tauri command the host needs.
#[tauri::command]
fn plugin_invoke(state: State<'_, AppState>, call: PluginCall)
    -> Result<serde_json::Value, InvokeError>
{
    state.plugins.read().as_ref().ok_or(InvokeError::NotReady)?.invoke(call)
}
```

`lib.rs` gains `plugin_invoke` in `generate_handler`. That is the whole Rust
surface. No per-plugin commands, no plugin manager service, no registry code
in the shell.

### 2.2 Frontend mirror — `packages/plugins`

```ts
// The frontend seam: one commit function, one client, one generic view.
commitContributions(batch); // -> viewRegistry/leafRegistry/commandService/settingsRegistry
pluginClient.listPlugins(); // -> PluginInfo[]        (Community plugins pane)
pluginClient.setEnabled(id, enabled); // -> void                (toggle, live)
runPluginCommand(plugin, command, args); // -> invoke('plugin_invoke', RunCommand…)
```

- `commitContributions` registers a **single generic `PluginView` component**
  (parameterized by `plugin`+`view` id) for `View`/`Leaf` contributions; the
  view's content protocol is a separate design (declarative markdown/HTML in
  v1; sandboxed iframe + postMessage bridge as the interactive escape hatch)
  — the seam does not change either way.
- `EditorExtension` specs are compiled by `editorBridge` into real CM6
  `Extension` objects using existing `packages/editor` primitives (§3.8).
- Command entries in `commandService` carry the `{plugin, id}` token; the
  callback is `runPluginCommand` → `plugin_invoke`. The palette works
  exactly as it does for first-party commands (ADR-029 naming
  `plugin:command-id` is preserved and enforced by the Module).

---

## 3. What the implementation hides behind the seam

Everything from here down is the **Module**. None of it is knowable from
outside, and none of it leaks: no plugin id, no store, no engine, no WIT
type appears in the shell's vocabulary.

1. **Discovery & manifests** — `.basalt/plugins/<id>/manifest.json` scan;
   id/name/version/semver/`min_api_version` validation; declared
   capabilities; unique-id enforcement. (Obsidian research §2.)
2. **Engine lifecycle** — one shared `wasmtime::Engine` per process:
   component model, incremental compilation cache persisted to the OS cache
   dir, pooling allocator, epoch interruption with a background ticker,
   parallel compilation, fuel + `max_wasm_stack` budgets. Tuned once; every
   plugin benefits. (Runtime research §4, §8.)
3. **Per-plugin isolation** — each plugin is a fresh `Store` with
   `WasiCtxBuilder` (no stdio inheritance, no inherited env, plugin data dir
   preopened read-write _only_ when the `storage` capability is granted),
   `ResourceTable`, and a `CapabilityGranter`. Guest memory, tables, and
   leased resources die with the store.
4. **WIT host functions** — `wasmtime::component::bindgen!` glue
   implementing the world's imports: vault, search, net, storage, editor
   relay. Typed both directions by the Canonical ABI; a plugin whose world
   mismatches fails at instantiation with a clear error, not at runtime.
5. **Lifecycle state machine** — discovered → loaded → initialized →
   enabled → (disabled/unloaded); enabled set from vault-tier settings;
   runtime toggle = unload/reload preserving Tier-3 data; per-plugin
   `PluginReport`s throughout.
6. **Capability enforcement** — manifest-declared capabilities gating the
   granter; every host import re-checks per call; net is host-proxied with
   `allowed_hosts` policy instead of WASI sockets (Extism's pattern, runtime
   research §6); vault access is whole-vault-or-none in v1.
7. **Registry contribution routing** — manifest `contributes` + init-time
   registrations → one typed `ContributionBatch`; id namespacing enforced;
   first-party collision → skipped-with-report. The Module owns the
   translation from plugin API vocabulary (ADR-029's `addCommand`,
   `addRibbonIcon`, `addSettingTab`, `registerView`) to registry descriptors
   — honor the exact ADR-029 surface inside the WIT `ui` interface.
8. **CM6 extension bridging** — plugins export **declarative extension
   specs** (view extensions, decorations, keymaps as versioned data), the
   Module forwards them in the batch, and `editorBridge` compiles them into
   CM6 `Extension` objects on the frontend. The graph-wasm lesson that
   transfers is _flat, versioned, pointer-free descriptors_; literal
   linear-memory sharing with the webview would require an in-browser
   runtime, which conflicts with the WASI 0.2 + wasmtime-in-Rust + vault
   constraints — see §5.
9. **Tier-3 persistence** — `.basalt/plugins/<id>/data.json` behind the
   `storage` import: atomic temp+rename writes, serialized per plugin,
   `on-external-change` notification to the guest. (ADR-030 Tier 3.)
10. **Concurrency** — one plugin thread (stores are single-threaded), an
    inbound channel that `invoke` posts to, and a `Send + Sync` facade so
    the shell can hold the host in `AppState` without a runtime.

---

## 4. Dependency strategy and adapters

```
┌────────────────────────────────────────────────────────────┐
│ apps/tauri/src-tauri        (shell: boots host + bridges)  │
│   VaultApiImpl  SearchApiImpl  TauriSink  NetApiImpl(soon) │  Adapters
└──────────────┬─────────────────────────────────────────────┘
               │ depends on
┌──────────────▼─────────────────────────────────────────────┐
│ crates/basalt-plugin-host   (the Module — the Seam)        │
│   wasmtime (+wasi p2, component, pooling, epoch, cache)    │
│   bindgen! over the WIT world   │  HostDeps / PluginCall   │
│   ContributionBatch data types  │  ContributionSink trait  │
└──────────────┬─────────────────────────────────────────────┘
               │ .wit files are THE contract, shared verbatim
┌──────────────▼──────────────┐   ┌──────────────────────────┐
│ (future) basalt-plugin-sdk  │   │ packages/plugins (TS)    │
│ guest bindings for authors  │   │ mirrors batch types;     │
│                             │   │ commitContributions etc. │
└─────────────────────────────┘   └──────────────────────────┘
```

- **`basalt-plugin-host` depends on:** wasmtime + wasmtime-wasi (p2),
  serde/serde_json, thiserror, futures/tokio (wasmtime-wasi's host side).
  That's it. **Deliberately not:** tauri, any frontend package, any `basalt-*`
  crate, any DI container. The Module's only external-facing types are its
  own; its only couplings are the narrow capability traits.
- **The WIT files are the source of truth.** Host bindings are generated
  inside the Module; a future guest SDK is generated from the _same_ files —
  one contract, two generated sides (runtime research §2, §9).
- **Adapters live in `src-tauri`, one per capability trait:** `VaultApiImpl`
  wraps `basalt_vault::Vault` and registers plugin writes into
  `AppState.self_writes` so they do not re-trigger the watcher or reindex —
  plugin writes are app-initiated writes, and the existing marker set already
  exists for exactly this. `SearchApiImpl` wraps `basalt_search::SearchState`.
  `TauriSink` posts batches over a tauri channel event to the frontend.
  `NetApiImpl` is future work, default-deny until then.
- **The editor is its own adapter and it is the webview.** Editor state does
  not exist in Rust, so the editor import relays through the sink and
  answers via `invoke` — no Rust adapter needed, capability follows state.
- **Frontend mirror (`packages/plugins`)** depends on `packages/views`,
  `packages/commands`, the settings registry, and `packages/editor` — and on
  nothing from the Rust host.

---

## 5. Trade-offs

### Where leverage is high (the depth this interface buys)

| Leverage                                                                                                      | Consequence                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One `boot()` = discovery + validation + engine + isolation + capabilities + lifecycle + persistence + routing | The shell cannot get plugin handling wrong: there is no plugin handling for it to write. Any future hardening (net policy, path scoping, new caps) is a field or an adapter, never a caller change. |
| Per-plugin failure isolation                                                                                  | A broken third-party plugin becomes a `PluginReport`, not a bricked app — the opposite of Obsidian's gate-the-app startup and untrusted-JS-in-the-DOM model (research §3, §7).                      |
| Capability enforcement centralized behind the seam                                                            | The one place that must be audited is one place. Vault-or-nothing in v1 keeps the granter minimal; path scoping later is internal.                                                                  |
| Engine/cache/epoch tuned once                                                                                 | Every plugin gets incremental-compile restarts, pooling allocator, and infinite-loop protection for free.                                                                                           |
| Contributions ride existing registries                                                                        | Zero new UI surface at the shell; ADR-011/036/037 vocabulary and behavior are reused as-is — the plugin story is the architecture, not a bolt-on.                                                   |
| `boot`/`invoke`/`Drop` only                                                                                   | The seam is documentable in one page; a new engineer's correct first move is the same as the veteran's.                                                                                             |

### Where leverage is thin (honest costs)

- **The `Editor` relay pays two hops** (sink out, invoke in) for editor
  ops, and guest commands cross as opaque JSON strings rather than WIT
  structs. The WIT _shape_ is checked; the command _payload_ is
  schema-versioned JSON. Accepted: commands are user-initiated and rare;
  the alternative (rich WIT types per command) bloats the world and the
  plugin SDK. Mitigation: versioned spec types mirrored in TS.
- **Declarative UI contributions cap interactivity.** A WASM plugin cannot
  hand the shell a React component; v1 views are metadata + a generic
  `PluginView` rendering declarative content. The interactive escape hatch
  (sandboxed iframe + postMessage bridge) is a real subsystem deferred to a
  later design — the seam is already shaped for it, so the deferral is safe,
  but it is a genuine ceiling on v1 plugin power.
- **C-ABI-in-the-webview (graph-wasm precedent) does not transfer
  literally.** graph-wasm shares linear memory because it runs in-browser.
  This host is wasmtime-in-Rust per the WASI 0.2 + WIT + vault constraints,
  so the CM6 bridge crosses as _typed data, not memory_. The seam defines a
  versioned `EditorExtension` descriptor either way; whichever side lowers
  it is an implementation choice behind the seam. The deviation is
  deliberate and flagged: literal C-ABI sharing would forfeit WASI, the
  component model, and Rust-side vault access.
- **One outbound sink is a single delivery lane.** High-frequency plugin
  events (progress streams) would contend with batches. Mitigation: the
  sink interface is one method, but its implementation may use priority
  lanes internally; no seam change required.
- **`ListPlugins`/`SetEnabled` are admin surface the frontend must know.**
  They are the price of the Community-plugins pane (ADR-030) — minimal, and
  folded into the single `invoke` rather than grown as commands.

**Net:** maximum depth per unit of interface. The seam privileges the
90%-case (boot, contribute, run, toggle, teardown) over every exotic case;
the exotica — net, path-scoped vault, interactive views, hot-path editor
sync — are all reachable as fields, adapters, or sink-internal changes, none
of which grow the three entry points.

## 6. The guest contract (WIT world, sketch)

Part of the Interface: plugin authors are callers of the Module too. The
world is deliberately small and registration-shaped, mirroring ADR-029:

```wit
package basalt:plugin@0.1.0;

interface vault   { read, write, stat, list, rename, delete }
interface search  { query: func(q: string) -> result<list<search-hit>> }
interface net     { request: func(req: http-request) -> result<http-response> } // host-proxied, allowed_hosts-gated
interface storage { load, save }        // Tier-3 data.json, atomic
interface editor  { get-active-file, get-cursor, replace-range }  // relayed to webview
interface ui {
    register-command:       func(cmd: command-spec);
    register-view:          func(view: view-spec);
    register-settings:      func(section: settings-spec);
    add-ribbon-icon:        func(item: ribbon-spec);
    register-editor-extension: func(ext: extension-spec);
}
world plugin {
    import vault; import search; import net; import storage; import editor; import ui;
    export api-version: func() -> string;      // checked at instantiation
    export init:   func();                     // registration-only, epoch-budgeted
    export unload: func();
    export run-command:         func(id: string, args: string) -> result<string, command-error>;
    export run-editor-callback: func(id: string, payload: string) -> result<string, editor-error>;
}
```

Rule of thumb for the Module's future evolution: **changes that add WIT
functions are fine; changes that add entry points are not.** New
capabilities arrive as new imports + adapters + optional `HostDeps` fields;
the shell's 3-entry-point contract stands until a caller genuinely needs
something the Module does not already do at boot, invoke, or drop.

## 7. Non-goals (deliberately excluded from this thread)

- Plugin distribution/install/update (a later thread; `invoke(ListPlugins)`
  and manifest discovery already give it data to work with).
- Interactive view protocol (iframe bridge) — deferred, seam-compatible.
- Net capability v1 (default-deny) and path-scoped vault grants.
- Hot-reload on file change (host-internal reload exists; watching plugin
  dirs for dev reload is a future worker).
- Any DI container, plugin manager service, or per-plugin IPC surface in the
  shell — everything a caller could need is `boot`, `invoke`, `Drop`.
