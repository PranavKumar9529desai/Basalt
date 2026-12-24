# ADR-0147: React-Free Workspace Shell, Hub Workspace Events, and Local Tab Activation

> **Amended by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0150](../foundations/0150-feature-runtime-and-package-purity.md), and [ADR-0151](0151-vanilla-ui-signals-basalt-view.md):**
> the React-free workspace package, workspace hub event topics, leaf-local
> signals, and local class-swap tab activation stand. Shell-side
> `LeafPortalHost` and React chrome islands (`LeafHeader`, `StatusBar`) are
> replaced by native shell chrome and one host-owned lazy React escape root.

- **Status:** proposed
- **Date:** 2026-12-22
- **Cost claims:** yes
- **Amends:** [ADR-0139](0139-unified-imperative-workspace-and-app-hub.md), [ADR-0118](0118-tab-strip-motion.md), [ADR-0140](../foundations/0140-data-flow-architecture.md)
- **Spec:** issue #582

## Decision

The workspace feature package is React-free and Zustand-free. `LeafPortalHost`
moves to the app shell as the React adapter that portals leaf views into
`leaf.contentEl`; React remains only for leaf content, chrome islands such as
`LeafHeader` and menus, and a small post-paint `StatusBar` island. Recents leave
Zustand and become a plain hub/runtime model persisted with the workspace
snapshot. [derived: ADR-0139 §2.2, ADR-0140]

Workspace lifecycle flows through the App hub's typed event bus. `Workspace`
receives an injected event sink and emits identity/kind-only topics:
`workspace:active-leaf-changed`, `workspace:active-note-changed`,
`workspace:leaves-changed`, `workspace:tabs-changed` and
`workspace:layout-changed`. Consumers pull authoritative state from the
`Workspace`/leaf objects after notification. Leaf-local signals ride the stable
leaf handle: `onDidChangeVisibility`, `onDidChangeState`,
`onDidBecomeVisible` and `onDidBecomeHidden`. Events fire synchronously after
the coherent state and DOM commit; pointer motion emits no per-frame events.
`Workspace.subscribe`, the global change version, constructor callbacks, the
visibility `MutationObserver` bridge and broad workspace subscriptions are
deleted with no compatibility path. [derived: `workspaceEvents.ts`, ADR-0140]

Tab activation is a local class swap on the old and new tab headers and leaf
containers. It performs no header reflow, rect capture, overflow measurement,
full-tree visibility pass, whole-tree layout recomputation, frameless pass,
focus call, or React commit in the activation frame. [hypothesis: verified by
`frame_probe tabs` on a live instance; no archived scorecard yet] Overflow
recomputes on structural tab changes and container resize only. [derived:
`WorkspaceTabs.ts`] Existing measured-FLIP reflow remains for open, close and
reorder. [derived: ADR-0118]

Structured lifecycle rules:

- Opening commits the shell/tab first; content mount, disk hydration and editor
  measurement complete asynchronously with an explicit loading state and never
  show the previous leaf's content. [hypothesis: `EditorView` loading state;
  shell-first route is synchronous for indexed paths]
- Closing removes the tab and selects the fallback synchronously; dirty-buffer
  flush, state drop and prune run off the click frame, a failed save keeps the
  buffer, and quit/vault-switch barriers still block on pending flushes. [derived:
  editor close/prune tests, `controller.prune()` save-failure guard]
- `controller.prune()` runs on tab removal; editor activation catch-up and
  CodeMirror `requestMeasure()` ride leaf visibility events and schedule after
  paint. Leaf hiding stays `hidden`/`display:none` until measurement shows that
  another strategy is needed. [derived: `useEditor.ts`; hiding strategy is
  issue #582 Out of Scope]
- StatusBar removes `useDeferredValue`, hides/dissociates the previous note's
  stats synchronously through the DOM/style path, and pulls new stats after
  paint. [hypothesis: stale-count guard verified by component tests] Hidden dock
  views subscribe to nothing hot and render zero times on activation. [hypothesis:
  covered by activation React-commit budget]
- Selection motion is instant: no whole-leaf opacity animation, no active-tab
  background/color crossfade, and no active-only font-weight or padding shift.
  [derived: `workspace.css`] Stacked panes keep the slide through cached
  geometry and compositor scroll/transform work with no per-scroll rect reads or
  culling toggles. [derived: `slidingGeometry.ts`; stacked activation measured
  separately]

## Verification

- Local unit/integration checks at the Workspace tree, App hub/view-services,
  editor visibility/close-safety, builder model, StatusBar and motion seams.
  [derived]
- The durable `frame_probe` `tabs` surface alternates 20 warmed switches at
  200ms and reports frame gaps, synchronous layout reads
  (`getBoundingClientRect`/`getComputedStyle`), workspace mutations outside the
  old/new headers and leaves, and activation-frame React commits. [derived:
  `probe-tabs.ts`, `frame_probe` catalog]
- It runs in dev and `VITE_BENCH=1` builds. [hypothesis: dev run recorded in
  the implementation session; packaged build run pending]
- `tab_reflow_probe` stays the motion gate for open, close and reorder.
  [derived: `tab-strip-reflow.ts`]
