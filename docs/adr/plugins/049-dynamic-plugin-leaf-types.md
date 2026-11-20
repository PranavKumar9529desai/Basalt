# ADR-049: Dynamic Plugin Leaf Types & Custom Document Surfaces

**Decision (TL;DR):** Plugins can register custom main-workspace leaf types (e.g. 3D viewers, TLDraw canvases, custom data tables) via an extensible `LeafKind` wire type, a WIT `ui::register-leaf` host export, and a frontend `PluginLeafHost` component container that manages file lifecycle and event synchronization.

**Status:** Accepted (2026-09-18)  
**Date:** 2026-09-18  
**Extends:** [ADR-011](../foundations/011-registry-driven-workbench.md) (registry-driven workbench), [ADR-044](../foundations/044-leaf-kind-resolution.md) (leaf-kind resolution), [ADR-046](046-wasm-plugin-host.md) (WASM plugin host), [ADR-048](048-plugin-workbench-integration-and-runtime.md) (plugin workbench integration)  
**Relates to:** [ADR-005](../foundations/005-typescript-rust-responsibilities.md) (TS/Rust responsibility split), [ADR-018](../foundations/018-tab-lifecycle-and-persistence.md) (tab lifecycle)

---

## 1. Context & Problem

Basalt's core document surfaces were previously fixed to four built-in leaf kinds: `markdown`, `drawing`, `canvas`, and `kanban` ([ADR-044](../foundations/044-leaf-kind-resolution.md)).

As the plugin ecosystem expands, community and first-party plugins require introducing **entirely new leaf kinds**:

1. **Custom Canvas / Whiteboard Leaves:** e.g., TLDraw canvas (`.tldraw`), Excalidraw alternatives, infinite graph editors.
2. **Specialized Asset Viewers:** e.g., Three.js / React Three Fiber 3D asset inspectors (`.gltf`, `.glb`, `.obj`), PDF annotators, audio/spectral visualizers (`.wav`, `.mp3`).
3. **Data & Structured Formats:** e.g., CSV/Parquet spreadsheet editors, custom database/dataview query surfaces, interactive Jupyter-style notebooks.

Three key architectural hurdles prevented dynamic custom leaves:

1. **Closed Rust Wire Enum:** `LeafKind` was a closed Rust enum (`Markdown | Drawing | Canvas | Kanban`). Unrecognized extensions or metadata failed serialization or defaulted to markdown.
2. **WIT UI Capability Gap:** WIT `0.1.0` exposed `ui::register-view` strictly for side-dock views. Main-pane workspace leaves (which have file bindings, tab persistence, dirty state, and split-pane lifecycles) had no WIT interface or host record.
3. **Rendering Boundary:** WebAssembly (Wasmtime) guest binaries cannot render React/WebGL directly. Leaf rendering requires executing in the webview DOM context, backed by host data APIs.

---

## 2. Decision

### 2.1 Extensible `LeafKind` Wire Type

`LeafKind` in `crates/basalt-types` is transformed into an open-ended kind supporting built-ins and custom plugin strings:

- Built-ins (`markdown`, `drawing`, `canvas`, `kanban`) retain their static constants and lowercase JSON serialization.
- Custom strings (e.g. `"tldraw"`, `"threejs-viewer"`) deserialize into `LeafKind::Custom(String)` without crashing metadata indexing or graph cache snapshots.

### 2.2 Canonical WIT Contract (`ui::register-leaf`)

`apps/plugins/sdk/wit/plugin.wit` gains leaf registration:

```wit
interface ui {
    /// Register a custom leaf type (main workspace tab/pane surface).
    /// leaf-type: stable unique id (e.g. "basalt.tldraw", "myplugin.3d-viewer")
    /// name: human-readable name for tab switchers
    /// extensions: file extensions associated with this leaf (e.g. [".gltf", ".glb"])
    /// icon: tabler icon name
    register-leaf: func(leaf-type: string, name: string, extensions: list<string>, icon: string);
}
```

### 2.3 Host Lifecycle & IPC Dispatch

1. `basalt-plugin-host` records `registered_leaves` in the plugin's `PluginRecord`.
2. When a guest calls `ui::register-leaf`, the host dispatches a `plugin://registry/leaf` IPC event to the webview containing `{ plugin_id, leaf_type, name, extensions, icon }`.
3. `PluginSnapshot` includes `leaves: Vec<PluginLeafSpec>`, ensuring warm loads and vault switches instantly register all plugin leaves before tabs render.
4. On plugin disable or deinit, registered leaves are unregistered from `leafRegistry` in one pass.

### 2.4 Frontend `PluginLeafHost` & `LeafRegistry`

1. `LeafRegistry` in `@workspace/views` dynamically stores the registered `LeafDescriptor`s and matches extensions via longest-suffix matching.
2. For WASM-driven dynamic leaves, `shared/PluginLeafHost.tsx` acts as the standard container:
   - Manages file content fetching via `vault.read-note` / `read_binary_file`.
   - Emits `${pluginId}:leaf-mounted` and `${pluginId}:leaf-data` events over `pluginEventBus`.
   - Listens for save and dirty-state events.
   - Embeds standard header controls (reload, split pane, close).
3. First-class JS/React plugin modules can register directly with `leafRegistry.register({ type, component, extensions })`.

---

## 3. Consequences

- **Positive:** Any plugin can declare custom file extensions and open dedicated full-pane tab leaves.
- **Positive:** Backward compatible — all built-in leaves (`markdown`, `drawing`, `canvas`, `kanban`) work identically.
- **Positive:** Sandboxed lifecycle — disabling a plugin cleanly detaches its custom leaves and unregisters extension associations.
- **Verification:** Tested via unit tests in `basalt-types`, `basalt-plugin-host`, `leaf-registry.test.ts`, and `resolveLeafType.test.ts`. End-to-end guest-side proof landed with Track 2: `basalt-plugin-leaf-lab` (a showcase guest) registers a custom leaf and streams live JSON onto the `<plugin-id>:leaf:<leaf-type>` channel; `apps/plugins/host/tests/leaf_lab_guest.rs` boots it and asserts registration → snapshot → tick-driven re-emit → disable detach. The gap that showcase surfaced — no `ui::open-leaf`, so a plugin could not open its own registered leaf — was closed by the `0.2.0` world bump (ADR-046 §"WIT world bump 0.2.0"): `ui::open-leaf` is now ownership-gated and live.
