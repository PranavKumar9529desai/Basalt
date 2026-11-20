# ADR-050: Sandboxed Iframe Leaf UI — Third-Party Renderers for Custom Leaves

**Decision (TL;DR):** A plugin ships real leaf pixels as a self-contained `ui/` bundle (`index.html` entry, single-file build, zero app imports); the Electron host mounts it in a `sandbox="allow-scripts"` iframe over the privileged `asset://` scheme and bridges it over `postMessage`. No `ui/` dir = generic JSON host fallback, unchanged.

**Status:** Accepted (2026-09-26); amended 2026-11-13 for the Electron runtime
**Date:** 2026-09-26
**Amended by:** [ADR-091](../foundations/091-desktop-runtime-migration-electron-napi.md) — the iframe decision is unchanged; the old scheme/CSP wording is replaced with the Electron host contract in §2.3.
**Extends:** [ADR-049](049-dynamic-plugin-leaf-types.md) (custom leaf registration), [ADR-048](048-plugin-workbench-integration-and-runtime.md) (event broker), [ADR-046](046-wasm-plugin-host.md) (WASM host)
**Relates:** [ADR-001](../ui-layout/001-sat-css-theme-tokens.md) (`--sat-*` tokens cross the bridge), [ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md) (plugin bundles own their markup)

---

## 1. Context & Problem

ADR-049 gave plugins leaf _registration_ (`ui::register-leaf` → `leafRegistry` → tab) but no leaf _rendering_: every custom leaf bottomed out in `PluginLeafHost`, a debug container pretty-printing guest JSON. A third party shipping only `manifest.json` + `plugin.wasm` could never produce a real pane — every pixel on screen was host-owned code (the calendar's `CalendarLeafHost` era). Obsidian parity (`registerView(type, factory)` + `ItemView.onOpen` owning its DOM) requires a UI supply path that keeps the WASM sandbox intact: guests cannot execute in the renderer DOM.

Three architectures were considered (researched 2026-09-26: Obsidian `ItemView` factory docs, VS Code webview API guide, Electron custom-protocol docs):

1. **Declarative UI specs, host reconstructs** (the CM6 precedent, ADR-048 §5). Sandbox-clean and theme-free, but a new spec language has to cover grids, time axes, drag-drop — a framework project, not a pipeline.
2. **Guest-supplied JS bundles executed in the host renderer.** Full power, no sandbox (CSP, supply chain, theme bridging, API versioning). Rejected — it replays Obsidian's no-permission model that ADR-046 was written to avoid.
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

- **Build:** `bun install && bun run build` → single inlined `dist/index.html` (JS + CSS, zero sibling assets via `vite-plugin-singlefile`). _(The example that served as this pipeline's proof — `apps/plugins/examples/calendar/ui/` — was deleted when the calendar moved to core Markdown features, ADR-051. `apps/plugins/examples/pomodoro/ui/` is the live example; `apps/plugins/template/` is the copy-me starter for the guest side.)_
- **Install:** `scripts/platform/install-plugin.sh` syncs `ui/dist/` to `<vault>/.basalt/plugins/<id>/ui/`.
- **Rules:** no imports from `apps/` or `packages/`; no remote resources; snapshot JSON is the only data channel — the vault file stays the source of truth. "No remote resources" is a review rule, not a host-enforced CSP; see §2.3 for exactly what the runtime does and does not enforce.

### 2.2 Discovery: `ui_dir` on the leaf record

- Host crate: `ContributionRegistry::register_leaf` stores the plugin dir; `leaves_of` sets `PluginLeafInfo.ui_dir` when `<plugin_dir>/ui/index.html` exists.
- App adapter: `AppRegistryAdapter::register_leaf` resolves the same path from the vault root (the host crate only sees the plugins dir) and forwards `ui_dir` over `plugin://registry/leaf`.
- Bridge: `usePluginBridge.registerLeafOnce` mounts `PluginIframeLeaf` when `ui_dir` is present, `PluginLeafHost` otherwise. Disable/uninstall disposal is unchanged (unregister by leaf type).

### 2.3 The iframe host, scheme, and bridge (`shared/components/PluginIframeLeaf.tsx` + `ui/src/bridge.ts`)

**Scheme.** `convertFileSrc(<ui_dir>/index.html)` from `@workspace/platform` builds an `asset://localhost/<encoded-path>` URL. `apps/desktop/src/main/protocol.ts` registers the `asset` scheme before `app.whenReady()` with `standard`, `secure`, `supportFetchAPI`, `corsEnabled`, `stream`, and `bypassCSP`; the handler serves the URL through `net.fetch(pathToFileURL(...))`. An absolute path is served as given; a relative path is resolved against the active vault root. No dev server, no localhost port, no extra IPC. _(Amended 2026-11-13: `convertFileSrc` is a renderer-side URL builder whose name survives from the pre-Electron port; the host mechanism is `protocol.handle`, and `bypassCSP` is dropped. See the Amendment.)_

**Sandbox.** The frame carries exactly `sandbox="allow-scripts"`. Without `allow-same-origin` the document gets an opaque origin, so it cannot read the host DOM, reach `window.basalt`, submit forms, open popups, or navigate the top frame. The only host-facing channel is `postMessage`; the host validates inbound messages by `event.source === frame.contentWindow` and by message shape. The host posts with `targetOrigin: "*"` because the sandboxed document has no stable origin to name.

**CSP.** The host does **not** inject a document CSP into the bundle. `bypassCSP` is a privilege of the scheme — it lets a page load `asset://` resources even when that page's own policy would block them — not a policy imposed on the plugin document. A bundle that adds `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; …">` is opting into defense in depth; the host does not verify that the meta tag exists. The sandbox bounds **host access**, not **network egress**: a bundle that calls `fetch()` can reach a remote origin and exfiltrate the snapshot payloads it is given. Host-enforced egress control would have to be implemented at the protocol/session layer (a CSP response header or request blocking), not assumed from `sandbox`.

**Bridge.**

- host→iframe: `{ kind: "basalt:event", name, payload }` per snapshot on the three leaf channels; `{ kind: "basalt:theme", theme }` on theme change.
- iframe→host: `{ kind: "basalt:ready" }` on boot (triggers the snapshot request); `{ kind: "basalt:emit", name, payload }` for guest-bound ops, forwarded through the existing `dispatch_plugin_event` path. No new IPC, no WIT change (0.2.0 carries everything).

### 2.4 First proof: calendar migration (retired — see ADR-051)

The FullCalendar renderer lived briefly in `apps/plugins/examples/calendar/ui/` as the pipeline proof (moved from `shared/CalendarLeafHost`, deleted). The calendar has since migrated to a core Markdown feature (ADR-051). The pipeline itself is unchanged.

---

## 3. Consequences

- **Positive:** Third parties can ship Obsidian-class panes with `manifest.json` + `plugin.wasm` + `ui/` and nothing else. The authoring guide §4.1 is the contract (calendar migrated to core, ADR-051).
- **Positive:** Backward compatible — plugins without `ui/` render exactly as before in the generic JSON host.
- **Positive:** The iframe cannot touch host DOM or `window.basalt`; a malicious renderer's messages are limited to what the bridge accepts, and it can at most lie about its own pixels. It can still use its own network stack (see §2.3), so bundles remain supply-chain code and must be reviewed.
- **Negative:** One iframe per open leaf (VS Code's own "use webviews sparingly" caveat applies); each bundle carries its own framework weight (~500KB for FullCalendar, inlined). Lazy mount (only when the leaf opens) keeps boot/TTI untouched.
- **Verification:** host suite (`leaves_of` carries `ui_dir`), `leaf_lab_guest` e2e (register → snapshot → command → tick re-emit → disable-detach), bridge unit contract (ready/emit/event/theme shapes), manual: installed vault copy renders the grid from `ui/index.html` with no app renderer present.

---

## Amendment — 2026-11-13

**The `convertFileSrc` / Tauri `asset://` prose is historical; the pattern is
not.** Three corrections, no change to the decision:

1. **`convertFileSrc` is a renderer-side string builder.** It lives in
   `packages/platform/src/index.ts`, percent-encodes each path segment, and
   returns `asset://localhost/<encoded-path>`. The name survives from the
   pre-Electron (Tauri) port; it neither reads files nor speaks to the OS.
2. **The host mechanism is `protocol.handle('asset', …)`.** `apps/desktop/src/main/protocol.ts`
   registers the scheme as privileged before `app.whenReady()` and serves each
   request through `protocol.handle` → `net.fetch(pathToFileURL(...))`. Any
   description of a Tauri `asset://` protocol handler or its scope config is
   historical and has no code behind it.
3. **`bypassCSP` is dropped** ([ADR-106](../editor/106-html-widget-embedding.md)
   §2), so the app CSP now enumerates `asset:` where it is actually used
   (`img-src`, `media-src`, `frame-src`) instead of exempting the whole scheme.
   The §2.3 CSP reasoning survives without `bypassCSP`: the host injects no
   document CSP into a plugin bundle, and the sandbox bounds host access, not
   egress. `asset:` is now enumerated in the app policy instead.

New constraint (not present when this ADR was written): an **`html` asset** — a
vault file that arrived by paste or drop and is listed in the
[ADR-084](../ui-layout/084-asset-format-capability-table.md) table — **never
resolves to `asset://`**. `asset://` serves absolute paths and is not a sandbox;
executed documents go through `widget://` with opaque ids and a response CSP
(ADR-106). Plugin `ui/` bundles are installed code outside the vault, are not
asset-table entries, and keep this ADR's leaf path unchanged.
