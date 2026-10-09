# WASM Plugin Host Architecture — Design Document

> **Status**: Design proposal (Wayfinder map pending)
> **Date**: 2026-09-16
> **Context**: ADR-011 Phase 5 (Plugin host), ADR-029 (Core plugins), ADR-030 (Settings)
> **Research**: `docs/research/plugin-systems/` (5 reports: Obsidian, VS Code, WASM runtimes, competitors, Tauri)

---

## 1. Problem Statement

Basalt needs a plugin system that lets third-party code extend the workspace. The research synthesis shows:

- **Obsidian's model** (unbundled JS, no sandbox, full Node.js access) is proven at scale (7,685 plugins) but has critical security gaps (PHANTOMPULSE RAT campaign, 2026).
- **VS Code's model** (separate Node.js process, proxy API, lazy activation) provides crash isolation but adds IPC overhead and can't directly extend the editor.
- **Zed's model** (WASM Component Model, wasmtime, WIT worlds) provides hard memory isolation, typed contracts, and proven production use — the emerging gold standard for Rust desktop apps.

Basalt should adopt the **Zed model** because:

1. We already have WASM infrastructure (`crates/basalt-wasm/` with `graph-wasm` and `frontmatter-wasm`).
2. We already implemented most popular Obsidian features natively (DQL, kanban, drawing, tasks, graph, templates, calendar). Plugins are for the **long tail** — integrations, custom views, editor extensions — not recreating the ecosystem.
3. WASM gives us **security for free**: plugins literally cannot escape their WIT imports.

---

## 2. What We Already Have

| Infrastructure                     | Location                                                                       | Relevance                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Registry-driven shell (ADR-011)    | `app-shell/registrations.ts`, `viewRegistry`, `leafRegistry`, `commandService` | Plugins register through identical path as first-party features                           |
| Core plugin architecture (ADR-029) | `features/*/`, `commands/*/`                                                   | The `registerView`, `addCommand`, `addRibbonIcon`, `addSettingTab` surfaces already exist |
| Three-tier settings (ADR-030)      | Tier 3: `.basalt/plugins/<id>/data.json`                                       | Plugin private storage already designed                                                   |
| WASM bridges                       | `crates/basalt-wasm/` (graph-wasm, frontmatter-wasm)                           | C-ABI WASM bridge pattern proven; wasmtime already a dependency                           |
| CM6 editor                         | `packages/editor/` with block-widget kernel (ADR-012/022/029)                  | Extension points: CM6 `Extension` objects, `Compartment` for mode switching               |
| Vault API                          | `crates/basalt-vault/`                                                         | Structured read/write through `Vault` type                                                |
| Search index                       | `crates/basalt-search/` (Tantivy + Nucleo)                                     | Query API for plugins                                                                     |

---

## 3. Design Exploration (Design It Twice)

### Design 1: Minimal Interface — 2 Entry Points

The deepest possible module. The shell calls one function, everything happens.

```rust
// crates/basalt-plugin-host/src/lib.rs — THE ENTIRE PUBLIC INTERFACE

pub struct PluginHost { /* hidden */ }

impl PluginHost {
    /// Discover, load, and initialize all plugins.
    /// Self-registers into provided registries. Returns handle for shutdown.
    pub fn boot(ctx: PluginContext) -> Result<Self, PluginError>;

    /// Gracefully unload all plugins in reverse-dependency order.
    pub fn shutdown(&mut self) -> Result<()>;
}

pub struct PluginContext<'a> {
    pub vault: &'a dyn VaultRead,           // port (category 1: in-process)
    pub vault_write: &'a mut dyn VaultWrite, // port (category 2: local-substitutable)
    pub settings: &'a PluginSettingsStore,   // port (category 2: Tier 3 storage)
    pub registries: &'a Registries,          // port (category 3: cross-seam to webview)
    pub search: &'a dyn SearchQuery,         // port (category 1: in-process)
    pub net: &'a dyn HttpClient,             // port (category 4: external)
}
```

**Depth**: Maximum. Discovery, manifest parsing, wasmtime engine lifecycle, per-plugin Store (WasiCtx + ResourceTable + CapabilityGranter), WIT contract enforcement, lifecycle management, error isolation, registry contribution routing — all hidden behind 2 methods.

**Caller experience**: `let host = PluginHost::boot(ctx)?;` ... `host.shutdown()?;`

**Problem**: No runtime control. Can't enable/disable individual plugins. Can't introspect which plugins loaded. No per-plugin error handling. If one plugin fails to init, the whole boot fails or silently drops it.

---

### Design 2: Flexible Interface — Rich Control

Fine-grained control over every aspect of plugin lifecycle.

```rust
pub struct PluginHost { /* hidden */ }

impl PluginHost {
    pub fn new(config: PluginConfig) -> Result<Self>;
    pub fn discover(&mut self, plugin_dir: &Path) -> Result<Vec<PluginManifest>>;
    pub fn load(&mut self, manifest: &PluginManifest) -> Result<PluginId>;
    pub fn init(&mut self, id: PluginId) -> Result<()>;
    pub fn enable(&mut self, id: PluginId) -> Result<()>;
    pub fn disable(&mut self, id: PluginId) -> Result<()>;
    pub fn unload(&mut self, id: PluginId) -> Result<()>;
    pub fn reload(&mut self, id: PluginId) -> Result<()>;
    pub fn status(&self, id: PluginId) -> PluginStatus;
    pub fn list(&self) -> Vec<PluginInfo>;
    pub fn capabilities(&self, id: PluginId) -> CapabilitySet;
    pub fn set_capabilities(&mut self, id: PluginId, caps: CapabilitySet) -> Result<()>;
    pub fn data_dir(&self, id: PluginId) -> PathBuf;
    pub fn shutdown(&mut self) -> Result<()>;
}
```

**Depth**: Low. Nearly every method is a thin delegation. The interface is as complex as the implementation. This is a **shallow module** — callers must learn 15+ methods and their ordering constraints.

**Caller experience**: The shell must orchestrate discovery → load → init → enable in sequence, handling errors per-plugin.

**Strength**: Maximum flexibility. Runtime enable/disable. Per-plugin introspection. Capability overrides.

---

### Design 3: Common Caller Optimized — Boot + Escape Hatch

Make the default case trivial; provide fine-grained control as an opt-in escape hatch.

```rust
// crates/basalt-plugin-host/src/lib.rs

/// The plugin host. Deep module: massive behavior behind minimal interface.
pub struct PluginHost { /* hidden */ }

impl PluginHost {
    /// Boot: discover all plugins, instantiate, init, register into registries.
    /// The one-call entry point. Handles errors per-plugin (logs and skips).
    pub fn boot(ctx: PluginContext) -> Result<Self, PluginError>;

    /// Graceful shutdown: unload all plugins in reverse-dependency order.
    pub fn shutdown(&mut self) -> Result<()>;

    // --- Escape hatches (below the boot line) ---

    /// Enable a previously disabled plugin at runtime.
    pub fn enable(&mut self, id: PluginId) -> Result<()>;

    /// Disable a plugin at runtime (calls onunload, detaches contributions).
    pub fn disable(&mut self, id: PluginId) -> Result<()>;

    /// List loaded plugins with status.
    pub fn plugins(&self) -> &[PluginInfo];
}

/// Dependencies injected at boot. All fields are ports (interfaces).
pub struct PluginContext<'a> {
    pub vault: &'a dyn VaultRead,
    pub vault_write: &'a mut dyn VaultWrite,
    pub settings: &'a PluginSettingsStore,
    pub registries: &'a Registries,
    pub search: &'a dyn SearchQuery,
    pub net: &'a dyn HttpClient,
}
```

**Depth**: High. `boot()` is the deep entry point — it hides discovery, parsing, wasmtime engine lifecycle, per-plugin Store creation, WIT contract enforcement, capability initialization, registry contribution routing, and error isolation. `enable()`/`disable()` are escape hatches that add flexibility without bloating the core interface.

**Caller experience**: `let host = PluginHost::boot(ctx)?;` — done. The shell doesn't know about individual plugins.

**Error isolation**: `boot()` doesn't fail if one plugin fails. It logs the error, skips the plugin, and continues. `plugins()` returns the list with status (`Loaded`, `Failed { reason }`, `Disabled`).

---

## 4. Comparison

| Dimension           | Design 1 (Minimal)      | Design 2 (Flexible)    | Design 3 (Common)                               |
| ------------------- | ----------------------- | ---------------------- | ----------------------------------------------- |
| **Entry points**    | 2                       | 15                     | 5                                               |
| **Depth**           | Maximum                 | Shallow                | High                                            |
| **Leverage**        | Highest per call site   | Lowest                 | High + escape hatch                             |
| **Runtime control** | None                    | Full                   | Enable/disable only                             |
| **Error isolation** | Binary (all-or-nothing) | Per-plugin             | Per-plugin (skips + logs)                       |
| **Learning curve**  | Trivial                 | Steep                  | Trivial for common case                         |
| **Testing**         | One mock, one test      | Many mocks, many tests | Mock for boot, focused tests for enable/disable |

---

## 5. Recommended Design: Design 3 (Common Caller Optimized)

**Why**: It has real depth (massive behavior behind `boot()`), trivial caller experience for the common case, and the escape hatches (`enable`/`disable`/`plugins`) cover runtime management without bloating the interface. The deletion test passes: delete `PluginHost` and complexity reappears across the shell, shared layer, and every feature that currently hardcodes registration.

---

## 6. Module Decomposition

The `PluginHost` is a deep module. Inside it, the implementation is composed of testable internal modules with clean seams:

```
┌──────────────────────────────────────────────────────────────────┐
│  PluginHost (external seam — the public interface)               │
│  boot() · shutdown() · enable() · disable() · plugins()         │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────┐  ┌──────────────────────┐              │
│  │  PluginDiscovery     │  │  PluginLifecycle      │              │
│  │  ─────────────────   │  │  ─────────────────    │              │
│  │  scan directory      │  │  init → onunload      │              │
│  │  parse manifest.json │  │  enable / disable     │              │
│  │  validate WIT world  │  │  error isolation      │              │
│  │  sort by deps        │  │  dependency ordering  │              │
│  └─────────┬───────────┘  └──────────┬───────────┘              │
│            │                         │                            │
│  ┌─────────▼─────────────────────────▼───────────┐              │
│  │              WasmtimeEngine                     │              │
│  │  ────────────────────────────────────────       │              │
│  │  one shared wasmtime::Engine                    │              │
│  │  Component cache (incremental compilation)      │              │
│  │  Pooling allocator                              │              │
│  │  Epoch interruption (100ms timer)               │              │
│  │                                                 │              │
│  │  ┌──────────────────────────────────────┐      │              │
│  │  │  PerPluginStore                       │      │              │
│  │  │  WasiCtx + ResourceTable              │      │              │
│  │  │  CapabilityGranter                    │      │              │
│  │  │  Preopened dirs (work dir only)       │      │              │
│  │  └──────────────────────────────────────┘      │              │
│  └─────────────────────────────────────────────────┘              │
│                                                                  │
│  ┌─────────────────────────────────────────────┐                │
│  │           HostFunctions (WIT imports)         │                │
│  │  ────────────────────────────────────────     │                │
│  │  vault::read, vault::write, vault::list       │                │
│  │  metadata::frontmatter, metadata::tags        │                │
│  │  editor::register_extension                   │                │
│  │  ui::register_view, register_command, ...     │                │
│  │  net::http_request                            │                │
│  │  storage::get, storage::set                   │                │
│  │  search::query                                │                │
│  │  log::info, log::warn, log::error             │                │
│  └──────────────┬──────────────────────────────┘                │
│                 │ calls into                                      │
│  ┌──────────────▼──────────────────────────────┐                │
│  │         RegistryAdapter                      │                │
│  │  ────────────────────────────                │                │
│  │  plugin register_view("my-panel", comp)      │                │
│  │    → viewRegistry.register(...)              │                │
│  │  plugin register_command("my-cmd", cb)       │                │
│  │    → commandService.register(...)            │                │
│  │  plugin add_ribbon_icon(icon, cb)            │                │
│  │    → ribbonRegistry.register(...)            │                │
│  │  plugin add_setting_tab(specs)               │                │
│  │    → settingsRegistry.register(...)          │                │
│  │  plugin register_editor_extension(cm6_ext)   │                │
│  │    → editorRegistry.register(...)            │                │
│  └──────────────────────────────────────────────┘                │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### Internal modules (all private, tested through `PluginHost`'s interface):

| Module               | Responsibility                                                                                                             | Seam (for tests)                            | Dependencies                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------- |
| `PluginDiscovery`    | Scan `.basalt/plugins/`, parse manifests, validate WIT worlds, topological sort by dependencies                            | Internal — test with mock filesystem        | Category 2 (local-substitutable: in-memory FS)        |
| `PluginLifecycle`    | Per-plugin state machine (Loaded→Initialized→Running→Disabled→Unloaded), error isolation, dependency-ordered init/teardown | Internal — test with stub WASM modules      | Category 1 (in-process)                               |
| `WasmtimeEngine`     | Shared engine, component compilation/caching, per-plugin Store creation, epoch interruption                                | Internal — test with minimal WIT components | Category 1 (in-process)                               |
| `HostFunctions`      | WIT-generated host function implementations that delegate to ports                                                         | Internal — test with mock ports             | Category 1 + Category 3 (ports for vault, registries) |
| `RegistryAdapter`    | Bridges plugin WIT calls to existing registries (viewRegistry, commandService, etc.)                                       | Internal — test with mock registries        | Category 3 (cross-seam to webview registries)         |
| `CapabilityEnforcer` | Checks plugin manifest capabilities against granted set, rejects unauthorized WIT calls                                    | Internal — test with capability sets        | Category 1 (in-process)                               |

---

## 7. The WIT World — Plugin Contract

The WIT world is the **single source of truth** for the plugin API. Both host and guest are generated from it.

```wit
// plugin.wit — Basalt Plugin API v0.1.0

package basalt:plugin@0.1.0;

/// The plugin's entry point. Implemented by every plugin.
interface plugin {
    /// Initialize the plugin. Called once after instantiation.
    init: func();

    /// Called when the plugin is disabled.
    deinit: func();
}

/// Vault access (read-only by default; write requires capability)
interface vault {
    /// Read a note's content.
    read-note: func(path: string) -> result<string, string>;

    /// List all notes in the vault (optionally filtered by directory).
    list-notes: func(dir: option<string>) -> list<string>;

    /// Check if a path exists.
    path-exists: func(path: string) -> bool;

    /// Write content to a note (requires vault:write capability).
    write-note: func(path: string, content: string) -> result<_, string>;

    /// Create a new note.
    create-note: func(path: string, content: string) -> result<_, string>;

    /// Delete a note (moves to trash).
    delete-note: func(path: string) -> result<_, string>;

    /// Rename/move a note.
    rename-note: func(from: string, to: string) -> result<_, string>;
}

/// Note metadata access
interface metadata {
    /// Get frontmatter for a note.
    frontmatter: func(path: string) -> result<map<string, string>, string>;

    /// Get all tags in the vault.
    all-tags: func() -> list<string>;

    /// Get backlinks for a note.
    backlinks: func(path: string) -> list<string>;

    /// Get outgoing links from a note.
    outgoing-links: func(path: string) -> list<string>;
}

/// Editor extension (bridges WASM → CM6 via C-ABI)
interface editor {
    /// Register a CM6 extension described as a declarative spec.
    /// The host reconstructs the CM6 Extension object on the webview side.
    register-extension: func(spec: extension-spec);
}

/// UI registration
interface ui {
    /// Register a sidebar view.
    register-view: func(view-id: string, title: string, icon: string);

    /// Register a command.
    register-command: func(command-id: string, title: string);

    /// Execute a command by id.
    execute-command: func(command-id: string);

    /// Register a ribbon icon.
    add-ribbon-icon: func(icon: string, tooltip: string, command-id: string);

    /// Register a status bar item.
    add-status-bar: func(text: string, tooltip: string);

    /// Show a notice (toast notification).
    show-notice: func(message: string, timeout-ms: option<u32>);

    /// Show a modal dialog.
    show-modal: func(title: string, body: string);
}

/// Network access (requires net:http capability)
interface net {
    /// Make an HTTP request.
    http-request: func(url: string, method: string, body: option<string>,
                       headers: option<map<string, string>>)
                       -> result<http-response, string>;
}

/// Persistent key-value storage (Tier 3: .basalt/plugins/<id>/data.json)
interface storage {
    /// Read a value by key.
    get: func(key: string) -> option<string>;

    /// Write a value by key.
    set: func(key: string, value: string);

    /// Delete a key.
    delete: func(key: string);

    /// List all keys.
    keys: func() -> list<string>;
}

/// Search index access (requires search:query capability)
interface search {
    /// Full-text search across the vault.
    query: func(text: string, limit: option<u32>) -> list<search-result>;
}

/// Logging
interface logging {
    log-info: func(message: string);
    log-warn: func(message: string);
    log-error: func(message: string);
}

/// Types used across interfaces
interface types {
    record extension-spec {
        kind: string,           // "decoration" | "state-field" | "view-plugin"
        json-payload: string,   // serialized CM6 extension descriptor
    }

    record http-response {
        status: u16,
        headers: map<string, string>,
        body: string,
    }

    record search-result {
        path: string,
        score: f64,
        snippet: option<string>,
    }
}

/// The world: what the host provides (imports) and the plugin exports.
world basalt-plugin {
    import vault;
    import metadata;
    import editor;
    import ui;
    import net;
    import storage;
    import search;
    import logging;
    import types;

    export plugin;
}
```

### Key WIT design decisions:

1. **String-based paths, not resource handles**: Simpler ABI, plugins don't hold stale handles. The host resolves paths on each call.
2. **JSON payloads for CM6 extensions**: The editor extension bridge passes serialized extension descriptors (decoration specs, state field configs) as JSON strings. The host reconstructs real CM6 `Extension` objects on the webview side. This avoids the WASM↔webview bridge complexity.
3. **Capability-gated writes**: `vault::write-note`, `net::http-request`, `search::query` are gated by capabilities declared in `manifest.json`. The host checks capabilities before forwarding the call.
4. **Result types for fallible operations**: Plugins get structured errors, not panics.
5. **Option types for optional params**: `list-notes(dir: option<string>)` — callers pass `null` for "all notes".

### T6 prototype findings (2026-09-16) — WIT corrections

    The above WIT block was validated by building a real sample plugin
    (throwaway `tmp-plugin-sdk/`, gitignored). The corrected WIT is preserved
    at `docs/research/plugin-systems/wit/plugin.wit` and MUST be the source
    when Phase 0 starts. Two defects found:

1. **`from` is a reserved WIT keyword.** `rename-note: func(from: string, to: string)`
   does not parse. Use `from-path`/`to-path`.
2. **Plugins cannot handle their own commands.** The world registers commands
   (`ui::register-command`) but has no export the host can call when the user
   triggers one. `execute-command` is plugin→host only. The prototype adds
   `export plugin::handle-command: func(command-id: string)` (Zed-style host
   routing); resolution options are recorded in the T6 ticket. Phase 0 must
   settle this before the world is versioned.
3. **Cross-interface types need `use` declarations** (`use types.{extension-spec};`
   inside `interface editor`), and the `types` interface must be declared
   before consumers.

Toolchain proven: `wit-bindgen = "0.62"` + `crate-type = ["cdylib"]` +
`cargo build --target wasm32-wasip2 --release` produces a real WASM component
(no cargo-component). Sample plugin: 48 lines of Rust, 80.7 KB component.

---

## 8. Plugin Manifest

```json
{
  "id": "zotero-citations",
  "name": "Zotero Citations",
  "version": "1.0.0",
  "minBasaltVersion": "0.1.0",
  "description": "Insert and manage Zotero citations in notes",
  "author": "example-dev",
  "apiVersion": "0.1.0",

  "capabilities": [
    "vault:read",
    "vault:write",
    "metadata:read",
    "editor:cm6",
    "ui:register",
    "net:http",
    "storage:kv",
    "search:query"
  ],

  "dependencies": {},
  "isDesktopOnly": false
}
```

The `capabilities` array is the **capability manifest**. The host:

1. Reads it at discovery time.
2. Validates it against the allowed capability set (what the WIT world supports).
3. Passes a `CapabilityGranter` to the per-plugin Store that only grants declared capabilities.
4. If a plugin calls a WIT function whose capability isn't granted, the host returns a `Err("capability not granted")` — the plugin never crashes.

---

## 9. CM6 Editor Extension Bridge

This is the hardest integration point. Plugin WASM code → CM6 Extension objects in the webview.

**The bridge pattern** (extending the existing `graph-wasm` / `frontmatter-wasm` C-ABI pattern):

```
WASM plugin exports: editor_extension_spec() -> JSON string
    ↓ (C-ABI read from WASM linear memory)
Rust host reads the JSON extension descriptor
    ↓ (Tauri IPC or direct injection)
TypeScript reconstructs CM6 Extension from the descriptor
    ↓
EditorController adds it to the shared extension Compartment
```

**Extension kinds** (declarative, not arbitrary CM6 code):

| Kind          | What it does                                        | JSON payload                    |
| ------------- | --------------------------------------------------- | ------------------------------- |
| `decoration`  | Marks text with CSS classes or widgets              | `{ from, to, class?, widget? }` |
| `state-field` | Adds state to the editor (read by other extensions) | `{ state, effects }`            |
| `view-plugin` | Adds a view-layer behavior (scroll handler, etc.)   | `{ plugin }`                    |
| `keymap`      | Adds keyboard shortcuts                             | `{ key, command }`              |

This is deliberately **not** arbitrary CM6 extension code. Plugins describe _what_ they want (a decoration, a keymap binding), and the host constructs the real CM6 `Extension`. This keeps plugins in the WASM sandbox — they can't inject arbitrary JavaScript into the webview.

For the 5% of cases that need richer CM6 integration (custom ViewPlugins with DOM manipulation), we can add a `view-plugin` kind that receives DOM access through a host-provided `ElementHandle` resource — but this is a v0.2 feature, not MVP.

---

## 10. Integration with Existing Architecture

### How `PluginHost::boot()` composes with ADR-011 registries

```rust
// In apps/tauri/src-tauri/src/lib.rs or shared/Boot.tsx equivalent

// At Rust-side boot:
let plugin_host = PluginHost::boot(PluginContext {
    vault: &vault,
    vault_write: &mut vault,
    settings: &plugin_settings_store,
    registries: &registries,        // viewRegistry, leafRegistry, etc.
    search: &search_index,
    net: &http_client,
})?;

// The host internally:
// 1. Scans .basalt/plugins/ for directories with manifest.json
// 2. Validates each manifest (capabilities, api version, deps)
// 3. Compiles WASM components (incremental cache)
// 4. Creates per-plugin Store (WasiCtx + ResourceTable + CapabilityGranter)
// 5. Instantiates each plugin, calls init()
// 6. Plugin's init() calls WIT imports:
//    - host.ui.register_view("zotero-panel", "Zotero", "book-open")
//    - host.ui.register_command("zotero:insert", "Insert Citation")
//    - host.editor.register_extension(...)
//    - host.ui.add_ribbon-icon("book-open", "Zotero", "zotero:insert")
//    - host.ui.add_setting_tab([...specs...])
// 7. RegistryAdapter routes these to existing registries
// 8. The shell renders everything from registries — unchanged
```

The key insight from ADR-011 holds: **the shell renders from registries; plugins contribute to registries. The shell imports no plugin code.** The plugin host is just another registry contributor — identical path as first-party features.

### How plugin settings work (ADR-030 Tier 3)

Plugin settings use the declarative `SettingItemSpec[]` pattern from ADR-029/037. When a plugin calls `host.ui.add_setting_tab(specs)`, the `RegistryAdapter` routes it to the settings registry. The settings modal renders the plugin's section under "Community plugins" — identical to how core plugin settings appear under "Core plugins".

Plugin private data (not settings) uses `host.storage.get/set` → `.basalt/plugins/<id>/data.json`.

---

## 11. File Structure

```
crates/
├── basalt-plugin-host/           ← NEW: the plugin host crate
│   ├── Cargo.toml                ← depends on wasmtime, wasmtime-wasi, serde, basalt-types
│   ├── wit/
│   │   └── plugin.wit            ← THE plugin contract (source of truth)
│   ├── src/
│   │   ├── lib.rs                ← PluginHost public interface (boot, shutdown, enable, disable, plugins)
│   │   ├── discovery.rs          ← PluginDiscovery: scan, parse, validate, sort
│   │   ├── lifecycle.rs          ← PluginLifecycle: state machine, error isolation
│   │   ├── engine.rs             ← WasmtimeEngine: shared engine, stores, epoch timer
│   │   ├── host_functions.rs     ← HostFunctions: WIT-generated host impl (vault, ui, etc.)
│   │   ├── registry_adapter.rs   ← RegistryAdapter: bridge WIT calls → existing registries
│   │   ├── capabilities.rs       ← CapabilityEnforcer: check grants before forwarding
│   │   └── types.rs              ← PluginId, PluginManifest, PluginStatus, PluginContext
│   └── tests/
│       ├── discovery_test.rs
│       ├── lifecycle_test.rs
│       └── integration_test.rs
│
├── basalt-wasm/                  ← EXISTING: C-ABI WASM bridges (unchanged)
│   ├── graph-wasm/
│   └── frontmatter-wasm/
│
apps/tauri/src-tauri/
├── src/
│   ├── lib.rs                    ← add .plugin(PluginHost::init()) to Tauri builder
│   └── commands/
│       └── plugin.rs             ← IPC commands for plugin management (enable/disable from frontend)

apps/tauri/src/
├── features/
│   └── plugins/                  ← NEW: frontend plugin management feature
│       ├── index.ts
│       ├── store.ts              ← plugin list, enable/disable state
│       └── components/
│           └── PluginManager.tsx  ← settings UI for managing plugins
```

---

## 12. Migration Path

### Phase 0: Foundation (this ADR)

- `crates/basalt-plugin-host/` with `PluginHost` interface
- WIT world definition (`plugin.wit`)
- Wasmtime engine with component cache
- PluginDiscovery + PluginLifecycle (Rust-side)
- HostFunctions for vault + metadata + storage + logging (the in-process ones)
- RegistryAdapter for commands + settings
- `boot()` + `shutdown()` + `plugins()` working end-to-end

### Phase 1: Editor Extensions

- HostFunctions for `editor::register_extension`
- CM6 extension bridge (WASM → declarative spec → CM6 Extension)
- `decoration` + `keymap` extension kinds

### Phase 2: Full UI

- HostFunctions for `ui::register_view` (dock panels)
- HostFunctions for `ui::add_ribbon_icon`, `ui::add_status_bar`
- CM6 `state-field` + `view-plugin` extension kinds

### Phase 3: Network + Search

- HostFunctions for `net::http_request`
- HostFunctions for `search::query`
- Capability enforcement for gated calls

### Phase 4: JS Plugin Support

- Javy or QuickJS→WASM compilation pipeline
- `basalt-plugin-js/` guest SDK for JS/TS authors
- Same WIT world, different compilation target

### Phase 5: Marketplace

- Plugin registry (GitHub-based, like Obsidian)
- In-app discovery and install
- Auto-update mechanism

---

## 13. Testing Strategy

Following the "interface is the test surface" principle:

| Module               | Test approach                                                         | Why                                                |
| -------------------- | --------------------------------------------------------------------- | -------------------------------------------------- |
| `PluginHost`         | Integration test: boot with mock plugins, verify registries populated | Tests the whole depth through the public interface |
| `PluginDiscovery`    | Unit test with in-memory filesystem + mock manifests                  | Category 2 dependency — local-substitutable        |
| `PluginLifecycle`    | Unit test with stub WASM modules (minimal WIT components)             | Category 1 — in-process                            |
| `WasmtimeEngine`     | Unit test with minimal WIT component                                  | Category 1 — in-process                            |
| `HostFunctions`      | Unit test with mock ports (mock vault, mock registries)               | Category 3 — ports at the seam                     |
| `RegistryAdapter`    | Unit test with mock registries                                        | Category 3 — cross-seam                            |
| `CapabilityEnforcer` | Unit test with capability sets                                        | Category 1 — in-process                            |

**No tests past the interface.** The internal modules are tested through `PluginHost`'s public methods. Internal seams are for the module's own tests, not exposed.

---

## 14. Risks and Mitigations

| Risk                                   | Impact                                                 | Mitigation                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WIT world API breaks plugins on update | High — ecosystem fragmentation                         | Versioned WIT worlds (`basalt:plugin@0.1.0`, `@0.2.0`). Host accepts multiple versions. Deprecation window.                                                             |
| CM6 extension bridge too restrictive   | Medium — limits what plugins can do in editor          | Start with declarative specs (decorations, keymaps). Add `view-plugin` kind in v0.2. Worst case: a `custom-render` kind that renders a React component in a CM6 widget. |
| Wasmtime cold start too slow           | Low — incremental compilation cache, pooling allocator | AOT precompilation during build. Benchmark at 10+ plugins. Zed proved this works at scale.                                                                              |
| Plugin ecosystem too small             | Medium — no plugins = no value                         | Ship with 3-5 first-party "showcase" plugins (Zotero, Notion sync, Pomodoro timer). The registry architecture makes first-party plugins identical to community ones.    |
| WASM plugin authors need Rust          | High — limits contributor pool                         | Phase 4 adds JS support via Javy. In the meantime, the WIT contract is simple enough that Rust plugins are ~50 lines for a command + settings plugin.                   |

---

## 15. Out of Scope (for this ADR)

- **Process-isolated extension host** (VS Code model) — explicitly ruled out. WASM sandbox provides equivalent safety in-process.
- **Obsidian plugin compatibility layer** — deferred to a future effort after our API stabilizes.
- **Plugin-to-plugin communication** — plugins can't call each other directly. They communicate through the vault (read/write notes), the event system (future: `host.on("vault:modify", ...)`), or shared storage.
- **Arbitrary CM6 extension code** — plugins describe extensions declaratively. The host constructs real CM6 objects. This is a deliberate safety constraint.
- **Mobile plugin support** — WASM plugins work on desktop only for now. Mobile Tauri is a separate concern.
