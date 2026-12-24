# 04 — UI Layer, Vanilla TS + Signals, and React Exit Strategy

> Grounded in the UI census across `apps/desktop/src/renderer/` and
> `packages/ui/`, `@ui-sdk/core`, `vanilla-primitive/`, `shared/agent/`, and
> `apps/plugins/sdk/wit/plugin.wit`. Final contract: ADR-0151.

## 1. Codebase Census by Tier

### Tier 1 — Boot, Host, Shell Chrome, Overlays & Plugin Hosts

- Already pure TS: `features/workspace/` (34 `.ts` files), command palette,
  file picker, prompt surfaces.
- Shell chrome moves to native vanilla DOM + `@ui-sdk/core` vanilla primitives:
  `WindowControls`, `VaultProfile`, `StatusBar`, `VaultTransitionOverlay`,
  `BootFailureScreen`, `VaultSplash`, `LeafHeader`, overlay gating, theme/tag
  style hosts.
- Plugin UI hosts (`PluginViewHost`, `PluginLeafHost`, `PluginIframeLeaf`,
  `HtmlWidgetView`) become native `BasaltView` mounts; WASM plugins use pure
  declarative WIT RPC and never ship React.

### Tier 2 — Hot / Boot-Critical Views

- `empty`, `file-explorer` (virtualized over columnar `VaultTreeIndex`),
  `markdown` (CodeMirror 6 imperative engine; React only a thin mount wrapper),
  `graph` (WebGL + native Rust graph session), `calendar` (native
  `@fullcalendar/core`).
- Migrating these to native `BasaltView` means **no React loads on boot,
  typing, tab switching, file browsing, or graph navigation**.

### Tier 3 — Dense Stateful Data/Form/Board Views

- `bases`, `folder-view`, `settings`, `kanban`, plus secondary dock views
  (`backlinks`, `outgoing-links`, `tags`, `bookmarks`, `search`, `assets`,
  `recent-files`). These migrate after a proof slice; see §5.

### Third-Party React-Only Vendor Islands

- `features/drawing` (`@excalidraw/excalidraw`) — React-only upstream.
- `features/canvas` (`@xyflow/react`) — React-only component layer; a native
  JSON Canvas engine is deferred unless profiling forces it.
- `@fullcalendar/react` is NOT a requirement: Calendar moves to native
  `@fullcalendar/core` and the React wrapper is deleted.
- Vendor islands load lazily only when their leaf opens and live under the one
  host-owned React escape root. Their unwrapped controls are documented agent
  coverage limits, not claimed parity.

## 2. Locked Decision: 100% Pure Vanilla TS + Signals

All first-party Basalt code is **pure Vanilla TypeScript** using:

1. one pure signal core in `@workspace/utils`: `signal`, `computed`, `effect`,
   `untrack`, `batch` — synchronous/glitch-free, lazy computed, equality guard,
   cycle detection/error, safe disposal during effects, cleanup with
   `DisposableStore`, error isolation, no tracking outside a scope;
2. DOM binding helpers in `@workspace/ui` over that core: `bindText`,
   `bindAttr`, `bindClass`, `bindShow`, keyed list reconciliation, virtualized
   list binding over `@tanstack/virtual-core`;
3. `@ui-sdk/core`-backed `vanilla-primitive/` controls with agent descriptors.

There is no second signal implementation; local ephemeral state stays local to
views. React is quarantined to one lazy host-owned escape root for temporary
legacy views/modals and the two vendor islands. SolidJS is rejected (avoid a
third rendering model, dual JSX toolchain, and agents breaking reactivity).
At Stage 4 every first-party React view/modal and every legacy React hook is
deleted; `@workspace/views` is removed.

## 3. Vanilla Primitives & Agent Surface

- `packages/ui/src/components/ui/vanilla-primitive/` already proves
  `createAgent()`/`ui_snapshot`/`ui_query`/`ui_act` parity for basic mounts.
- Fix before expansion: authored attributes merge correctly with primitive
  class/style/data attributes; all private `@ui-sdk/core/renderer` imports live
  in one adapter module (including dialogs); segmented controls support item
  updates or explicitly require recreation; dialog portal/backdrop/focus/
  cleanup are tested. Every adapter has `.agent.test.ts` parity.
- The agent bridge imports `@ui-sdk/core/agent`; run a time-boxed spike on
  official `@ui-sdk/web` with agent parity, dynamic update, and accessibility
  tests and record go/no-go. Stay pinned to `@ui-sdk/core` if it fails.
- Every interactive first-party native control mounts through a
  vanilla-primitive/agent descriptor adapter or documented workspace descriptor
  helper. Specialized workspace drag/tab controls may keep custom DOM but expose
  the same agent descriptors and probe tools.

## 4. Native `BasaltView`, `ViewHost`, Overlay Host & Escape Root

`ViewDescriptor`'s primary contract is the native view factory/lifecycle;
legacy React components are adapted only inside the temporary bridge.

```ts
interface ViewMountContext {
  readonly app: AppHub;
  readonly leaf: WorkspaceLeafHandle;
  readonly disposables: DisposableStore;
}

interface BasaltView {
  readonly type: string;
  mount(containerEl: HTMLElement, ctx: ViewMountContext): void;
  updateState?(state: unknown): void;
  onShow?(): void;
  onHide?(): void;
  getViewState?(): unknown;
  dispose(): void;
}
```

- Lazy first-visible mount; once mounted a view stays mounted across tab
  switches, occlusion, and pane moves. Reparenting moves DOM hosts; it never
  remounts or disposes the engine. `onShow`/`onHide` suspend/resume heavy
  engines. Dispose only on leaf close or view-type change.
- Views register passive view-state providers through context;
  `ViewStateRegistry` is the sole harvester.
- **Single React escape root:** host-owned, keyed by stable per-leaf host
  elements, shared by remaining legacy views/modals and vendor islands; one
  React runtime, one portal/context boundary. Reparenting/hiding moves host DOM,
  never React keys/roots.
- **Imperative lazy `OverlayHost`:** owns the modal/picker/notice stack and
  mounts a remaining React modal only while open. Canvas/Drawing modals,
  pickers, conflict banners, context menus, recovery, settings, search, export,
  template/task pickers and plugin notices route through host overlay/notice
  services, never clipped by `.workspace-leaf { contain: strict; }`.
- **`LegacyViewBridge`:** one typed, allowlisted compatibility surface owned by
  host/runtime with a deletion ledger; never a second service locator and never
  owns state. Deleted in Stage 4 with absent-module tests.

## 5. Tier 3 Proof Slice Before Bulk Migration

Dense views port only after one **Settings Appearance section** and one
**Bases table/filter slice** pass:

- focus preservation and cleanup;
- keyboard/a11y and `ui_snapshot`/`ui_act` parity;
- bundle cost and frame timing;
- no React commit on hot interactions.

Only then migrate remaining Tier 3 views feature-by-feature behind lint
allowlists with deletion tests. Retire Zustand, `@fullcalendar/react`, and
`@ui-sdk/react` from first-party features. Excalidraw/XYFlow stay lazy vendor
islands.

## 6. Verification

- Production build proves zero React/`@ui-sdk/react` in eager/entry chunks;
  booting markdown + file explorer requests no React/vendor chunk.
- `vanilla-primitive.agent.test.ts` covers attribute merge, dialog cleanup,
  segmented updates, and agent parity.
- Reparent/split/hide probes preserve engine state and vendor React state; two
  simultaneous vendor leaves keep independent state.
- Proof-slice acceptance archives focus, cleanup, keyboard/a11y, agent,
  bundle, and frame timing.
- Packaged 25k benchmarks archive TTI, typing, tab switch, tree decode/memory,
  IPC timings, and heap attribution per stage.
