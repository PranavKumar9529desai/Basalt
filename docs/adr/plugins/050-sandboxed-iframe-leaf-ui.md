# ADR-050: Sandboxed Iframe Leaf UI — Third-Party Renderers for Custom Leaves

**Decision (TL;DR):** A plugin ships real leaf pixels as a self-contained `ui/` bundle (`index.html` entry, single-file build, zero app imports); the host mounts it in a `sandbox="allow-scripts"` iframe over `asset://` and bridges it over `postMessage`. No `ui/` dir = generic JSON host fallback, unchanged.

**Status:** Accepted (2026-09-26)
**Date:** 2026-09-26
**Extends:** [ADR-049](049-dynamic-plugin-leaf-types.md) (custom leaf registration), [ADR-048](048-plugin-workbench-integration-and-runtime.md) (event broker), [ADR-046](046-wasm-plugin-host.md) (WASM host)
**Relates:** [ADR-001](../ui-layout/001-sat-css-theme-tokens.md) (`--sat-*` tokens cross the bridge), [ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md) (plugin bundles own their markup)

---

## 1. Context & Problem

ADR-049 gave plugins leaf _registration_ (`ui::register-leaf` → `leafRegistry` → tab) but no leaf _rendering_: every custom leaf bottomed out in `PluginLeafHost`, a debug container pretty-printing guest JSON. A third party shipping only `manifest.json` + `plugin.wasm` could never produce a real pane — every pixel on screen was host-owned code (the calendar's `CalendarLeafHost` era). Obsidian parity (`registerView(type, factory)` + `ItemView.onOpen` owning its DOM) requires a UI supply path that keeps the WASM sandbox intact: guests cannot execute in the webview DOM.

Three architectures were considered (researched 2026-09-26: Obsidian `ItemView` factory docs, VS Code webview API guide, Tauri `asset://` scope docs):

1. **Declarative UI specs, host reconstructs** (the CM6 precedent, ADR-048 §5). Sandbox-clean and theme-free, but a new spec language has to cover grids, time axes, drag-drop — a framework project, not a pipeline.
2. **Guest-supplied JS bundles executed in the host webview.** Full power, no sandbox (CSP, supply chain, theme bridging, API versioning). Rejected — it replays Obsidian's no-permission model that ADR-046 was written to avoid.
3. **Sandboxed iframe + `postMessage` bridge** (VS Code webview model). Plugin ships markup, host ships isolation. The iframe cannot touch host DOM; the only channels are typed messages and the existing event bus. **Chosen.**

---

## 2. Decision

### 2.1 The `ui/` bundle contract

```
my-plugin/
├── Cargo.toml  manifest.json  src/lib.rs   # WASM guest (logic, CRUD, snapshots)
└── ui/                                     # web renderer (pixels)
    ├── package.json  vite.config.ts  index.html
    └── src/{main.tsx, App.tsx, bridge.ts, index.css}
```

- **Build:** `bun install && bun run build` → single inlined `dist/index.html` (JS + CSS, zero sibling assets via `vite-plugin-singlefile`). _(The example that served as this pipeline's proof — `plugins/examples/calendar/ui/` — was deleted when the calendar moved to core Markdown features, ADR-051. Use `plugins/template/` as the copy-me starter instead.)_
- **Install:** `scripts/install-plugin.sh` syncs `ui/dist/` to `<vault>/.basalt/plugins/<id>/ui/`.
- **Rules:** no imports from `apps/` or `packages/`; no remote resources (entry carries `default-src 'none'` CSP); snapshot JSON is the only data channel — the vault file stays the source of truth.

### 2.2 Discovery: `ui_dir` on the leaf record

- Host crate: `ContributionRegistry::register_leaf` stores the plugin dir; `leaves_of` sets `PluginLeafInfo.ui_dir` when `<plugin_dir>/ui/index.html` exists.
- App adapter: `AppRegistryAdapter::register_leaf` resolves the same path from the vault root (the host crate only sees the plugins dir) and forwards `ui_dir` over `plugin://registry/leaf`.
- Bridge: `usePluginBridge.registerLeafOnce` mounts `PluginIframeLeaf` when `ui_dir` is present, `PluginLeafHost` otherwise. Disable/uninstall disposal is unchanged (unregister by leaf type).

### 2.3 The iframe host & bridge (`shared/PluginIframeLeaf.tsx` + `ui/src/bridge.ts`)

- Mount: `convertFileSrc(<ui_dir>/index.html)` over Tauri's `asset://` protocol (already scoped `**`); `sandbox="allow-scripts"` blocks same-origin DOM access, forms, popups, top navigation. No dev server, no localhost port, CSP intact.
- host→iframe: `{ kind: "basalt:event", name, payload }` per snapshot on the three leaf channels; `{ kind: "basalt:theme", theme }` on theme change.
- iframe→host: `{ kind: "basalt:ready" }` on boot (triggers the snapshot request); `{ kind: "basalt:emit", name, payload }` for guest-bound ops, forwarded through the existing `dispatch_plugin_event` path. No new IPC, no WIT change (0.2.0 carries everything).

### 2.4 First proof: calendar migration (retired — see ADR-051)

The FullCalendar renderer lived briefly in `plugins/examples/calendar/ui/` as the pipeline proof (moved from `shared/CalendarLeafHost`, deleted). The calendar has since migrated to a core Markdown feature (ADR-051). The pipeline itself is unchanged.

---

## 3. Consequences

- **Positive:** Third parties can ship Obsidian-class panes with `manifest.json` + `plugin.wasm` + `ui/` and nothing else. The authoring guide §4.1 is the contract (calendar migrated to core, ADR-051).
- **Positive:** Backward compatible — plugins without `ui/` render exactly as before in the generic JSON host.
- **Positive:** Sandbox by construction — the iframe's only powers are `postMessage` and the guest's capability-gated WIT imports. A malicious renderer can at most lie about its own pixels.
- **Negative:** One iframe per open leaf (VS Code's own "use webviews sparingly" caveat applies); each bundle carries its own framework weight (~500KB for FullCalendar, inlined). Lazy mount (only when the leaf opens) keeps boot/TTI untouched.
- **Verification:** host suite (`leaves_of` carries `ui_dir`), `leaf_lab_guest` e2e (register → snapshot → command → tick re-emit → disable-detach), bridge unit contract (ready/emit/event/theme shapes), manual: installed vault copy renders the grid from `ui/index.html` with no app renderer present.
