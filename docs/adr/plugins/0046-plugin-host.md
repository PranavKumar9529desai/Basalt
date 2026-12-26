# Plugin host

- Status: accepted
- Absorbs: ADR-029

A plugin is a WASM component compiled against a versioned WIT world. A deep Rust module (`PluginHost`) discovers, hosts and unloads plugins; plugin contributions flow into the existing registries through the identical path first-party features use. The shell renders from registries and never imports plugin code. Capability-scoped access suffices because the plugin system serves the long tail — integrations, custom views, editor extensions, automation — while the popular Obsidian plugin features are already native.

### The module interface

`PluginHost` hides all behavior behind five lifecycle methods plus two dispatch/read seams: `boot(ctx: Arc<PluginContext>, config: &PluginConfig)`, `shutdown()`, `enable(id)`, `disable(id)`, `plugins()`, `execute_command(command_id)` (host→guest leg of `ui::register-command`) and `subscribers_of(event)`. `PluginContext` holds ten `Arc<dyn Port>` fields and is cloned into every per-plugin store; `&PluginConfig` makes engine tuning explicit and test-overridable, never a hidden global. `plugins()` returns an owned `Vec` — no cached mirror that could go stale on a lifecycle transition. `enable`/`disable` re-register/detach contributions and subscriptions.

**Invariants:**
- Discovery is per-plugin fallible: a bad manifest, unknown capability, missing component, broken dependency or cycle is logged, marked `Failed { reason }` and skipped; boot continues. Only an unreadable plugins directory fails boot.
- `shutdown` is infallible and unloads in reverse-dependency order; one plugin's failing `deinit` cannot block the rest.
- `execute_command` and `subscribers_of` belong to the interface: without them a registered command can never run and event delivery cannot ask who subscribed.
- Internal modules stay behind the seam: `PluginDiscovery`, `PluginLifecycle`, `WasmtimeEngine` (one shared compilation cache), `HostFunctions`, `RegistryAdapter`, `CapabilityEnforcer`. `PluginContext` carries ports only — vault, metadata, storage, logging, events, editor bridge, search, HTTP, registry adapter. The plugin settings contribution path is still open.

### The WIT world

`basalt:plugin@0.2.0` is the single source of truth for the contract; host and guest bindings are generated from it, and a host refuses components whose world it cannot satisfy. Interfaces: `vault` (read-note, list-notes, path-exists, write-note, create-note, delete-note, rename-note; write ops gated `vault:write`), `metadata` (frontmatter, all-tags, backlinks, outgoing-links), `editor` (register-extension; `editor:cm6`), `ui` (register-view, register-command, execute-command, add-ribbon-icon, add-status-bar, show-notice, show-modal, add-setting-tab, plus `open-leaf` and `prompt` in 0.2.0; `ui:register`), `net` (http-request; `net:http`), `storage` (get/set/delete/keys, Tier 3 `.basalt/plugins/<id>/data.json`; `storage:kv`), `search` (query; `search:query`), `logging`. The world also imports `events` and `types`; records are declared before their consumers. String paths, not resource handles (no stale-handle class); `result<T, string>` for fallible ops; `option<T>` for optional params.

### Manifest & capabilities

`manifest.json` declares `id`, `name`, `version`, `minBasaltVersion`, `apiVersion`, `dependencies`, `isDesktopOnly`, `capabilities`. The host validates the set at discovery, seeds the per-plugin `CapabilityGranter`, and returns `Err` for any WIT call whose capability is not granted: WASM memory isolation is the mechanical backstop, capabilities are the policy layer. A capability violation is logged and the plugin marked failed, never fatal to boot.

### Threading model

Three threads, message-passing; plugin code never on the app's hot paths. Webview (React, CM6, plugin UI) is never blocked by plugins (async IPC); the Rust host (napi) sends messages and never waits on plugin compute; one tokio blocking task per plugin runs WASM. A plugin panic or infinite loop is contained to its task and trapped by epoch interruption (`increment_epoch` on a ~100 ms timer).

### CM6 extension bridge

Plugins describe editor extensions as declarative JSON specs; the host reconstructs real CM6 `Extension` objects in the webview's `pluginExtensionsCompartment`, reconfiguring without restarting editor state. No plugin code executes in the webview. Arbitrary extension code is excluded by construction; the current mediated kind set and the single audited widget sink are defined by the plugin UI ADR. Richer kinds (e.g. DOM-accessing `ViewPlugin`) are deferred to later world versions.

**Conventions:**
1. Command ids are namespaced `x:action`, matching Obsidian's enforced prefixing.
2. Templates variables are the Obsidian syntax — `{{title}}`, `{{date}}`, `{{time}}`, with colon format overrides `{{date:YYYY-MM-DD}}`. The token set is a small Moment.js-compatible subset implemented locally in TypeScript — no Moment dependency (§Conventions 2).
3. Template expansion is a frontend concern — one TS implementation for both insert-at-cursor and daily-note creation. Rust never formats dates; Rust commands that need content receive it already-expanded (§Conventions 3).
4. Settings section rendering is declarative: a `SETTING_SPECS` map describes type/label/description/section and the generic `SettingsFields` component renders rows.
5. Rust file mutation goes through `commands/common.rs` — the single write contract (`resolve_parent_dir` + `write_markdown_note` wrapping register-self-write → write → vault cache → search index).

**First-party core plugins:** a core plugin is a self-contained domain contributing to any subset of surfaces — `commands.json` metadata + `commandDeclaration`/`defineCommand` through `ContributionHost` (no `registerCommand`), ribbon item, `SETTING_SPECS` section under group `core-plugins`, flat `x*` keys in `DEFAULTS`/`config.json`, `ViewDescriptor` entries on the hub's `app.views` registry, a per-plugin Rust command dir. The shell and shared layer are the only importers of feature code; features never import the shell or upstream layers.

**Invariants:**
- Host and guest are generated from one WIT file; version mismatches fail at instantiation, not at runtime. API additions are new `basalt:plugin@0.x.y` versions with a deprecation window; the host accepts a window of versions.
- Capability grants are enforced twice: policy check at the seam, memory isolation underneath. A plugin cannot touch anything outside its WIT imports.
- Phase 0 ships the full host-function surface, capability-gated and inert until a guest calls it; later phases deliver app-side integration (CM6 bridge, dock/ribbon/status rendering, event delivery). Phase labels track app-side integration, not host stubs.
- `ui::open-leaf` is ownership-gated: only leaves registered by that plugin may be opened.
- Any `wasm32-wasip2`-targeting language works with the same WIT world. The guest SDK crate exports the generated bindings and is kept in lockstep with the world.
- WASM execution on the blocking pool never touches the webview frame budget or Rust main thread; benchmark at ≥10 plugins before editor integration ships.

**Rejected — do not reintroduce:**
- Obsidian's unbundled JS in the renderer with full Node access and no permission model.
- A process-isolated extension host (VS Code model) — the WASM sandbox isolates in-process, and process isolation would forbid the direct CM6 declarative bridge.
- A JS→WASM authoring pipeline (Javy) — dropped; Javy's core modules, void-void exports and one-shot invocation are incompatible with the component-model world and stateful lifecycle.
- An Obsidian plugin compatibility layer (deferred), plugin-to-plugin direct calls, arbitrary CM6 extension code, mobile plugin support (desktop only).
- Auto-updates — updates are user-initiated (supply-chain lesson). Marketplace discovery/install is GitHub-based.

**Non-goals:** per-plugin settings namespaces in `config.json` (keys stay flat), org-capture-style escapes (`%^{prompt}`, `%?`), auto-applying templates to arbitrary new notes.
