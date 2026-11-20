# ADR-048: Plugin Workbench Integration and Extension Runtime

**Decision (TL;DR):** Plugin UI contributions split cleanly between code registries (views, commands) and reactive store slices (ribbon, status bar, modals); a bi-directional event broker connects WASM guests to webview state, while a declarative CM6 reconstructor isolates editor extensions within a dedicated compartment.

**Status:** Accepted (2026-09-18)  
**Date:** 2026-09-18  
**Extends:** [ADR-011](../foundations/011-registry-driven-workbench.md) (registry-driven workbench), [ADR-046](046-wasm-plugin-host.md) (WASM plugin host)  
**Relates to:** [ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md) (UI primitives), [ADR-004](../foundations/004-zustand-feature-state.md) (Zustand state), [ADR-005](../foundations/005-typescript-rust-responsibilities.md) (TS/Rust responsibility split)

---

## Context

ADR-046 established the WASM Component Model plugin host in Rust (`apps/plugins/host`). However, integrating the sandboxed guest components into the desktop app revealed 12 functional gaps across UI presentation, cross-feature orchestration, editor extensions, and host ports:

1. **UI presentation gaps (G1–G5):** Asynchronous dock view registrations landed in `viewRegistry` but never materialized into dock tabs (`SideDock`); ribbon icons, status bar items, and modal triggers had no UI renderers or state bindings; `PluginViewStub` rendered fixed text with no guest data channel.
2. **Application & layering gaps (A1–A4):** Feature boundaries forbid `features/plugins` importing `features/tabs`; boot-time snapshot loading raced component mounting; `plugin://event` messages had no webview listener; disable/enable cycles left orphan registrations.
3. **Editor package gaps (E1–E3):** `NoopEditor` host port; no CM6 reconstruction runtime to compile guest extension specs; no editor lifecycle events (active note, cursor move, save) delivered to guests.
4. **Host seams:** `MetadataPort` and `SearchPort` remained `Noop` stubs.

A naive approach would create separate OOP registry classes for every UI element (`RibbonRegistry`, `StatusBarRegistry`, `ModalRegistry`). That creates shallow abstraction sprawl, duplicate `Map` wrappers, and cumbersome pub/sub glue for simple text/icon state.

---

## Decision

### 1. Separation of Concerns: Structural Registries vs. Reactive UI State

Extension surfaces are divided strictly by their operational nature:

| Surface Type                   | Scope                                           | Mechanism                                | Rationale                                                                                                                    |
| :----------------------------- | :---------------------------------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| **Executable Code Registries** | `viewRegistry`, `commandService`                | Module-level Registry                    | Maps a string ID to heavy executable JS/React components or callbacks. Evaluated at registration time.                       |
| **Dynamic Workbench State**    | Ribbon items, Status bar widgets, Modal dialogs | Zustand Store Slices (`usePluginsStore`) | Fast-updating, transient UI data (e.g. Pomodoro timer ticking text). Avoids class sprawl and gives instant React reactivity. |

### 2. Deep Shared Orchestrator (`shared/pluginBridge.ts`)

Cross-feature wiring between `features/plugins`, `features/tabs`, `viewRegistry`, and `commandService` is owned entirely by `apps/desktop/src/renderer/shared/pluginBridge.ts`:

- **Boot Snapshot Reconciliation:** On startup or vault switch, loads `list_plugins()` snapshot and registers all declared commands and dock views before layout rendering.
- **Host event dispatch:** Subscribes to backend IPC events (`plugin://notice`, `plugin://registry/*`, `plugin://modal`, `plugin://event`, `plugin://editor/extension`) and routes payloads directly to store slices, registries, or the event bus.
- **Resource Disposer:** When a plugin is disabled or uninstalled, unregisters its commands, views, ribbon icons, status widgets, and CM6 compartment specs in a single unified pass.

### 3. Dynamic Reactive Views (`PluginViewHost`)

`packages/views`' `PluginViewStub` is replaced by `PluginViewHost.tsx` in `shared/`:

- Acts as a dynamic container rendering guest-supplied data.
- Subscribes to `${pluginId}:view:${viewId}` on the webview event bus.
- Emits `${pluginId}:view-mounted` and `${pluginId}:view-unmounted` to signal guest lifecycle.

### 4. Bi-Directional Event Broker (`PluginEventBus` & `EventsPort`)

- **Webview Event Bus (`shared/pluginEventBus.ts`):** Typed in-memory EventEmitter for webview components.
- **Host-to-Webview Bridge:** `AppEventsPort` emits `plugin://event` over host IPC; `usePluginBridge` dispatches into `pluginEventBus`.
- **Webview-to-Host Bridge:** Core app events (`workspace:active-note-changed`, `workspace:note-saved`, `editor:selection-changed`) invoke `dispatch_plugin_event`, routing to `PluginHost::dispatch_event` on a blocking task.

### 5. Declarative CM6 Extension Reconstructor

Plugins contribute editor behaviors without executing code inside the webview editor thread:

- **Spec Format:** `{ kind: "decoration" | "keymap" | "state-field" | "view-plugin" | "block-widget", jsonPayload: string }`. (`plugin-runtime.ts` implements the four core kinds; the ADR's earliest draft named a `gutter` kind that was never built.)
- **CM6 Runtime (`packages/editor/src/plugin-runtime.ts`):** Compiles JSON AST specs into native CodeMirror 6 `Extension`s — `Decoration.mark`/`Decoration.widget` ranges, `keymap.of()`, computed line decorations, and a lifecycle view plugin.
- **Compartment Isolation:** The editor mounts a dedicated `pluginExtensionsCompartment = new Compartment()`. Reconfiguration dispatches dynamic updates without restarting the editor state.

#### `block-widget` kind — plugin-contributed in-note fenced widgets

A plugin may claim a **free fence info token** (e.g. ` ```x-name ```` ) and render the block as a host-owned widget. This rides the existing single-renderer architecture (ADR-022) and the block-widget kernel (ADR-015 rule 14) — **no grammar, WIT, or fence-tag change**:

- **Matching rule:** the spec's `tag` must equal the first info token of the opening fence on a plain `FencedCode` node — parsed in one synchronous `parse` pass inside the widget tree walk, never async IPC. Built-in tags stay reserved: `dql`, `mermaid`, `tasks`, `math` claim their own typed nodes _before_ `FencedCode`, so a plugin can never hijack them. Tag comparison is lowercased.
- **Renderer contract (MVP):** the plugin supplies at most a `className` (scoping class on the wrapper) and an optional sanitized HTML `template` with a `{{body}}` placeholder. The host renders the _escaped_ raw block body into the template (or a default preformatted body), then runs the assembled HTML through `sanitizeHtml` before insertion. **Note content cannot inject markup** — the body is text-escaped, the template is DOMPurified, and both live in the renderer, not in plugin code.
- **Fail-harmlessly guarantee:** an empty/malformed payload or a mismatched tag returns `null` and falls through to the plain code block, consistent with the safe-editor promise below.
- **Editing contract:** like the HTML/mermaid widgets, live mode renders the widget only while the caret is outside the block; clicking it moves the caret inside and reveals the raw fenced source. Diffs through the block widget kernel (`registry.ts`) and per-surface `renderModeFacet`, so widgets work on open editors immediately — the compartment rebuilds decorations on spec change.
- **Phase 2 (deferred, no spec change):** live event-driven widget updates, per-plugin host renderer components (by widget id), and iframe-in-block surfaces (ADR-049 `PluginLeafHost` container as an embed target). A host renderer registry would extend the same `PluginBlockWidgetConfig` shape without breaking the declarative contract.

### 6. Concrete Host Ports (`core/plugins/ports/`)

- **`AppMetadataPort`:** Backed by `basalt_vault::Vault` — queries frontmatter, tags, backlinks, and outgoing links from the in-memory vault snapshot.
- **`AppSearchPort`:** Backed by `basalt_search::SearchState` — runs Tantivy BM25 queries and returns ranked snippet results.

---

## Architecture Flow

```
┌─────────────────────────────────────────────────────────────┐
│                       WASM Guest Plugin                     │
│  (apps/plugins/sdk: commands, events, status, editor specs)      │
└──────────────────────────────┬──────────────────────────────┘
                               │ WIT Contract (basalt:plugin@0.2.0)
┌──────────────────────────────▼──────────────────────────────┐
│                   apps/plugins/host                 │
│  • wasmtime Component Engine & Capability Enforcement       │
│  • AppVaultPort, AppStoragePort, AppNetPort                 │
│  • AppMetadataPort, AppSearchPort, AppEventsPort            │
└──────────────────────────────┬──────────────────────────────┘
                               │ host IPC (plugin://*)
┌──────────────────────────────▼──────────────────────────────┐
│                  apps/desktop/src/renderer/shared/                     │
│  • pluginBridge (Snapshot sync, host listener routing)     │
│  • pluginEventBus (Two-way pub/sub broker)                  │
│  • PluginViewHost (Reactive guest container)                │
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
┌──────────────▼──────────────┐┌──────────────▼───────────────┐
│     Workbench UI State      ││      Code Registries         │
│   (features/plugins/store)  ││   (@workspace/views, editor) │
│ • statusBarItems            ││ • viewRegistry               │
│ • ribbonItems               ││ • commandService             │
│ • activeModal               ││ • cm6ExtensionRuntime        │
└──────────────┬──────────────┘└──────────────┬───────────────┘
               │                              │
┌──────────────▼──────────────────────────────▼───────────────┐
│                     app-shell Presentation                  │
│ <StatusBar />    <Ribbon />    <SideDock />    <Overlays /> │
└─────────────────────────────────────────────────────────────┘
```

---

## Consequences

- **Zero Registry Sprawl:** UI surfaces that represent state (status bar, ribbon, modals) are managed as standard Zustand slices without hand-rolled registry classes.
- **Deterministic Lifecycle:** Enabling/disabling plugins triggers atomic resource allocation and disposal across registries, stores, and editor compartments.
- **Safe Editor Extension:** Plugins extend editor styling and shortcuts declaratively; malformed specs fail harmlessly without crashing the CM6 editor thread.
- **Fast Startup (TTI):** Plugin snapshot synchronization runs asynchronously after first paint; UI shells mount immediately with default layout.
- **Complete Host Surface:** `vault`, `metadata`, `search`, `storage`, `net`, `events`, and `ui` ports are fully backed by real engine adapters.
