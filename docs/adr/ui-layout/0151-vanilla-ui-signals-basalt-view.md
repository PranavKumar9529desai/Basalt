# ADR-0151: Vanilla UI, Signals, BasaltView, and the Single React Escape Root

- Status: accepted
- Date: 2026-12-24
- Cost claims: no
- Spec: issue #599
- Supersedes (in part): ADR-0139, ADR-0147, ADR-0134, ADR-0125
- Amends: ADR-0005, ADR-0011, ADR-0117 (file picker seam), ADR-0028, ADR-0030,
  ADR-0051, ADR-0092, ADR-0136

## Decision

### D1–D3 locked UI model

All first-party Basalt code is **pure Vanilla TypeScript** with a tiny signal
primitive and `@ui-sdk/core`-backed vanilla primitives. SolidJS is rejected.
React is quarantined to one host-owned, lazy React escape root used only for
temporary legacy views/modals during migration and third-party React-only
vendor islands (`@excalidraw/excalidraw` and `@xyflow/react`). After Stage 4 no
first-party React remains; only the quarantined vendor islands and escape root
may import React.

Calendar moves to the native vanilla `@fullcalendar/core` engine and deletes
`@fullcalendar/react`. Canvas keeps `@xyflow/react` as a lazy vendor island; a
native JSON Canvas engine is deferred unless profiling forces it.

### Signals and DOM bindings

One pure signal module lives in `@workspace/utils`: `signal`, `computed`,
`effect`, `untrack`, and `batch`. Required semantics: synchronous glitch-free
propagation, lazy computed, equality guard, cycle detection/error reporting,
safe disposal during effects, cleanup integration with `DisposableStore`, error
isolation, and no tracking outside a scope. Object/array reads avoid new
identity per read. There is no second signal implementation; local ephemeral
state stays local to views.

DOM binding helpers live in `@workspace/ui` layered on that core: `bindText`,
`bindAttr`, `bindClass`, `bindShow`, keyed list reconciliation, and virtualized
list binding over `@tanstack/virtual-core`. Every binding registers its cleanup
on the view's `DisposableStore`.

### Vanilla primitives

`packages/ui/src/components/ui/vanilla-primitive/` is the primary control layer
and expands over pinned `@ui-sdk/core` only through one thin adapter module that
owns all private renderer imports (including dialogs).

Before broad expansion, fix and test:

- authored attributes merge correctly with primitive class/style/data
  attributes instead of being clobbered;
- single isolated adapter owns every private renderer call;
- segmented controls support item updates or explicitly require recreation;
- dialog portal, backdrop, focus, and cleanup are tested;
- every adapter exposes agent descriptors with `ui_snapshot`/`ui_act` parity
  and `.agent.test.ts` coverage.

The agent bridge imports `@ui-sdk/core/agent`. Run a time-boxed spike on the
official `@ui-sdk/web` adapter against a shell control with agent parity,
dynamic update, and accessibility tests; record go/no-go. If it fails, stay
pinned on the core renderer adapter.

### Native `BasaltView` and `ViewHost`

`ViewDescriptor`'s primary contract is the native view factory and lifecycle;
React components are adapted only inside the temporary legacy bridge.

```ts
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

A leaf view mounts lazily on first visibility/activation. Once mounted it stays
mounted across tab switches, occlusion, and pane moves: reparenting moves DOM
hosts, never unmounts engines. `onShow`/`onHide` let heavy engines suspend and
resume. Disposal happens only on leaf close or view-type change. Views register
their passive view-state provider through the mount context; `ViewStateRegistry`
is the only harvester.

### Overlay host and React escape root

One host-owned shared React escape root, keyed by stable per-leaf host
elements, serves all quarantined React consumers. It is not a per-leaf React
root; reparenting or hiding a leaf never changes React keys or unmounts the
root. Canvas/Drawing modals, pickers, conflict banners, and context menus are
hoisted out of leaf containment into imperative host overlay layers.

`OverlayHost` is imperative and lazy: it owns the modal, picker, and notice
stack and mounts a remaining React modal component only while open. The
`LegacyViewBridge` is one typed, allowlisted compatibility surface owned by
the host/runtime; it never owns state, never becomes a second service locator,
has a deletion ledger, and is deleted in Stage 4 with absent-module tests.

### Agent surface and proof slice

Every interactive first-party native control mounts through a vanilla
primitive/agent descriptor adapter or a documented workspace descriptor helper.
Specialized workspace drag/tab controls may keep custom DOM but expose the same
agent descriptors and workspace probe tools. Vendor island controls not wrapped
in `@ui-sdk` are documented as coverage limits rather than claimed as agent
parity.

Dense Tier 3 views migrate only after a proof slice: one Settings Appearance
section and one Bases table/filter slice pass focus preservation, cleanup,
keyboard/a11y, `ui_snapshot`/`ui_act` parity, bundle cost, and frame timing.

TTI mark names, report shape, benchmark hooks, and agent probes remain stable
through migration. Persisted-data migration and the temporary legacy bridge are
the only compatibility code; no parallel framework or second signal system is
allowed.

## Verification

- Build gate proves no React in eager chunks and no first-party React after
  Stage 4 outside vendor islands/escape root.
- `vanilla-primitive.agent.test.ts` covers attribute merge, dialog portal
  cleanup, segmented item updates, and `ui_snapshot`/`ui_act` parity.
- Reparent/split/hide probes preserve view engine state and React vendor state;
  two simultaneous vendor leaves retain independent state.
- The Settings Appearance + Bases proof slice archives bundle and frame-timing
  measurements plus agent tests before bulk migration.
- Packaged 25k benchmarks compare TTI, typing, tab switch, and heap before and
  after each stage.
