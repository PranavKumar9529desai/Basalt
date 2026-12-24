# ADR-0139: Unified Imperative Workspace Tree & Headless App Hub

> **Superseded in part by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0150](../foundations/0150-feature-runtime-and-package-purity.md), [ADR-0151](0151-vanilla-ui-signals-basalt-view.md), and [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> the imperative workspace tree, zero-dependency `DragController`, and
> push-invalidation/pull-on-read model stand. `AppRuntime`/`LeafPortalHost`/
> `ViewServices`, per-leaf React views, v4 snapshot, and module-owned command/
> keybinding services are replaced by `BasaltHost`/`VaultRuntime`/`AppHub`,
> native `BasaltView` + single React escape root, v5 snapshot, and per-host
> factories. Amendments below are history.

> **Amended by [ADR-0147](0147-react-free-workspace-hub-invalidation.md):**
> the workspace package is now React/Zustand-free, `LeafPortalHost` lives in
> the app shell, workspace lifecycle uses hub topics plus leaf-local signals,
> and tab activation is a local DOM swap without reflow.

> **Implementation corrections (../../../ARCHITECTURE.md)):**
> `LeafPortalHost` lives in the app shell; the workspace package is
> React/Zustand-free (ADR-0147). `App` has no `commands`/`metadata` field:
> commands live in `@workspace/commands`, and `App` owns `events`, `recents`,
> `directTransport`, `endpoints`, `vault`, `views`, `documentAuthority`,
> `workingCopies`, `viewStates`, `settings`, `plugins` with optional
> `workspace`/`keymap`/`editorControllers`. View registration is
> `registerBuiltinViews` → `registerAppViews` → `app.views`, not a top-level
> `viewRegistry`. The `features/workspace` barrel is enforced by
> `check-workspace-barrel-surface.mjs` (38 curated exports), not the 36-name list
> below. Persistence debounce is 1000 ms (`PersistenceController.ts`). `ViewServices`/
> `PickerServices` are per-vault runtime bags installed by `AppRuntime`; the
> no-vault splash has none. The body below is decision history where it differs.

**Decision (TL;DR):** Basalt's workspace becomes one imperative DOM tree — `Workspace` over `WorkspaceItem` → `WorkspaceParent` → `WorkspaceSplit` / `WorkspaceSidedock` / `WorkspaceRoot` / `WorkspaceTabs` / `WorkspaceLeaf` plus `WorkspaceRibbon` — where the main area and both side docks are first-class recursive splits, all leaf views mount through one React tree via `LeafPortalHost` (`createPortal(<LeafView leaf={leaf} />, leaf.contentEl)`) so a move never unmounts, one zero-dependency pointer `DragController` replaces `@dnd-kit/*` across every surface, and layout persists as a single v4 `WorkspaceSnapshot`. Above it, one headless `App` hub (`app.vault`, `app.endpoints`, `app.workspace`, `app.views`, `app.commands`, `app.keymap`, `app.events`) replaces the fragmented singletons and six mirror stores with push-invalidation / pull-on-read data flow over the Rust `core` utility process.

- **Date:** 2026-12-14
- **Status:** proposed
- **Cost claims:** yes
- **Amends:** ADR-0005 (state decision tree), ADR-0011 (one `ViewDescriptor` registry), ADR-0043 (workspace geometry), ADR-0044 (`app.views` resolution), ADR-0056 (snapshot envelope), ADR-0090 (snapshot schema, pinned-`Mod+W`), ADR-0118 (motion seam)
- **Supersedes (in part):** ADR-0088 (workspace store dataflow), ADR-0126 (Tier 2 `WorkspaceRuntime` and the mirror Zustand feeds)
- **Spec:** issue #445; implementation slices #447–#452

---

## 1. Context & Verified Defects

Basalt today runs two incompatible workspace models. The main area is a recursive split tree (`root: LayoutNode`, `SplitNode`/`LeafNode`, `activePaneId`), while the left and right docks are a flat `docks: Record<ViewSide, DockState>` of dock groups with their own tab model that carries no `VaultPath`, title, history or view mode. The cost is structural, not cosmetic:

1. **Cross-surface docking is impossible by construction.** A note, canvas, graph or Bases leaf has no representation in `DockState.groups`, and a dock view (File Explorer, Backlinks, Outgoing Links, Outline, Calendar) has no representation in `LayoutNode`. Dragging either direction, or left dock → right dock, has no legal destination — so users cannot build the layouts Obsidian users build every day. [derived]
2. **Dock splits do not exist.** `DockGroupState` is a flat vertical stack; a dock pane cannot be recursively split, so two dock views never coexist at once and dropping on a dock pane edge is not a gesture. [derived]
3. **Reparenting risks unmounting.** Individually mounted React trees per pane/dock mean any move that changes the React parent destroys and remounts the subtree: CodeMirror 6 loses scroll, selection, undo history and the unsaved buffer; Graph loses camera; File Explorer loses expansion. [derived]
4. **Two DnD pipelines, two vocabularies, one dependency.** `useTabDnD` and `useDockDnd` (plus the old `lib/dnd/`) duplicate threshold, shield, overlay and abort logic; `@dnd-kit/core` + `@dnd-kit/sortable` are a third-party geometry model layered over Basalt's own pointer handling. [derived]
5. **Chrome runs through React.** Splits, sashes, tab strips, docks and drag previews subscribe to stores, so tab switches and 60 fps resizes reconcile React trees that only ever change DOM geometry. [hypothesis]
6. **Data flow is fragmented.** Eight disconnected singletons (`workspaceRuntime`, `AppEventBridge`, `workbenchServices`, `workspacePersistence`, `editorControllerRegistry`, `workingCopyRegistry`, `viewStateRegistry`, `routerInvalidator`) and six mirror Zustand stores eagerly duplicate Rust-owned vault/metadata state into JavaScript; they drift, they fetch for hidden views, and they obscure ownership. The `MessagePort` transport underneath them also drops bulk arguments, copies buffers instead of transferring them, fails to re-sync after a `core` respawn, and double-fires focus revision checks. [derived]

The documentation is part of the defect: ADR-0043 (dock of groups), ADR-0126 (`WorkspaceRuntime` + mirror stores), ADR-0088 (`useWorkspaceStore`), ADR-0011 (`placement`) and ADR-0090/0056 (v2/v3 snapshots) described the model being replaced, so an agent reading the ADR set could rebuild the old architecture in good faith.

## 2. Decision

### 2.1 One imperative workspace hierarchy

Every region of the workspace is the same recursive tree of imperative DOM classes, owned by one `Workspace`:

| Class | Role |
| --- | --- |
| `WorkspaceItem` | base: `id`, `parent`, `containerEl`, `getRoot()`, `getContainer()`, `recomputeChildrenDimensions()`, `serialize()`, `onResize()`, `detach()` |
| `WorkspaceParent extends WorkspaceItem` | children collection: `children`, `insertChild()`, `removeChild()`, `replaceChild()`, `forEach()` |
| `WorkspaceSplit extends WorkspaceParent` | `direction: "horizontal" \| "vertical"`, `dimension: number \| null`, owned `<hr>` trailing-boundary sashes with double-click reset to equal flex; unwraps synchronously when a non-root split drops to one child |
| `WorkspaceRoot extends WorkspaceSplit` | `.workspace-split.mod-root`; always keeps at least one `WorkspaceTabs` pane |
| `WorkspaceSidedock extends WorkspaceSplit` | `.workspace-split.mod-sidedock.mod-left-split` / `.mod-right-split`; `collapsed`, `size` (px), `expand()` / `collapse()` / `toggle()` (140 ms width transition), auto-collapse when emptied, vertical axis only |
| `WorkspaceTabs extends WorkspaceParent` | pane: ordered `WorkspaceLeaf` children, `currentTab`, `stacked` (windowed stack tabs), imperative tab strip header, tab overflow trigger, `.workspace-tab-container` |
| `WorkspaceLeaf extends WorkspaceItem` | `tabHeaderEl` + `containerEl` (`.view-header` + `.view-content` = `contentEl`), `viewType`, `state`, `pinned`, `history: LeafHistory`, `working` re-entrancy guard, `isVisible()`, `isInSidedock()`, `setViewState()`, `setPinned()`, `detach()` |
| `WorkspaceMenus` | overflow and context menus owned by the tab strip (`WorkspaceTabs` delegates menu construction here) |
| `WorkspaceRibbon` | far-left quick-access bar; its dock toggle buttons are drop targets for collapsed docks |
| `Workspace` | owns `rootSplit`, `leftSplit`, `rightSplit`, `leftRibbon`, `activeLeaf`, `mostRecentNavigationLeaf`, `layoutReady`; one `queueMicrotask`-coalesced `requestUpdateLayout`, 10 ms `requestLayoutChangeEvents`, 1000 ms `requestSaveLayout`; `getLeaf()`, `iterateAllLeaves()`, `getLeavesOfType()`, `revealLeaf()`, `detachLeavesOfType()`, `setActiveLeaf()`, `onLayoutReady()` |

Invariants:

- **Axis constraint.** A `WorkspaceSidedock` never hosts a horizontal child split; only `"center"` (tab insert) and `"top"`/`"bottom"` (vertical split) are legal there. A narrow dock must not degrade into side-by-side slivers.
- **Split axis.** `"horizontal"` means `flex-direction: row` (children side by side, X-axis sash drag) and `"vertical"` means `flex-direction: column` (children stacked, Y-axis sash drag) — `.workspace-split.mod-horizontal` / `.mod-vertical` in `workspace.css`. The v4 snapshot stores the same `direction` strings, so the persisted axis and the painted axis cannot drift apart.
- **Synchronous self-pruning.** `WorkspaceParent.removeChild()` prunes empty panes and unwraps single-child splits synchronously across `main`, `left`, and `right` (with `pruneDegenerate()` after hydration); no degenerate branch survives a close, a move, or a hydration.
- **Chrome is CSS.** A leaf adopts dock presentation purely through descendant scoping (`.mod-root` vs `.mod-sidedock` / `.mod-top`): icon-only tabs, hidden `.view-header`, compact margins and `sat-type-*` roles. No per-surface component variant exists.
- **Focus and history.** Non-navigation views never overwrite `mostRecentNavigationLeaf` or the active note target; `Escape` in a non-navigation dock view returns focus to `mostRecentNavigationLeaf`; each `WorkspaceLeaf` keeps its own `LeafHistory` across moves; `Mod+W` unpins a pinned leaf and closes an unpinned one.
- **Leaf allocation.** Opening a note reuses the active unpinned navigation leaf, opens a new tab when the active leaf is pinned or a modifier is held, and splits only when asked. Pinned tabs and dock tool views are never overwritten.
- **Windowed stack tabs** stay: only the active leaf and its immediate neighbours stay mounted, distant tabs render as spine proxies, and the overflow menu reaches every tab.

### 2.2 `LeafPortalHost`: one React tree, zero-unmount reparenting

Existing React views (Markdown editor, File Explorer, Graph, Canvas, Bases, Backlinks, Outgoing Links, Outline, Calendar, Bookmarks, plugin iframe, asset preview) are **not rewritten**. One top-level `LeafPortalHost` sits inside the app's provider tree — preserving error boundaries, `@workspace/ui` providers and theme context — subscribes to `app.workspace` leaf mount/unmount events, and renders one portal per mounted leaf:

```tsx
createPortal(<LeafView leaf={leaf} />, leaf.contentEl, leaf.id)
```

A move, split or dock transfer reparents `leaf.containerEl` directly in the DOM while snapshotting and restoring scroll positions of scrollable descendants through a `WeakMap<HTMLElement, { top: number; left: number }>`. `leaf.id` and `leaf.contentEl` are stable, so React never unmounts the view. The host owns the pane-body DOM contract (`[data-basalt-pane-body][data-pane-id]`, `data-state-key`) around every view. Mount props name the leaf (`leafId` = `leaf.id`) and, where the host provides it, the hosting pane (`paneId` = the `WorkspaceTabs` container id, glossary-correct) plus `pane`/`tab`/`app`; editor, canvas, and plugin stacks key registrations by `leafId` only. `DockTabContext` is deleted: views read `leaf.pinned`, `leaf.isVisible()` and `leaf.isInSidedock()` from the leaf instance passed by the host, subscribing through `leaf.events` when they need change notification.

### 2.3 One `ViewDescriptor` registry

The separate leaf and view registrations collapse into one `ViewDescriptor` on `app.views`: stable `type`, `component`, extension contract, chrome capabilities, and `navigation: boolean` (default `true` for notes, canvas, graph and bases; `false` for tool views such as File Explorer, Backlinks, Outgoing Links, Outline, Calendar, Bookmarks, Tags and Search). `navigation` is the single fact that decides whether focusing a leaf updates the active note target. There is no second registry, no `placement` fork between "dock view" and "leaf", and no component switch in the shell.

### 2.4 One zero-dependency pointer `DragController`

`@dnd-kit/core` and `@dnd-kit/sortable` are removed with `useTabDnD`, `useDockDnd` and `lib/dnd/`. One imperative pointer `DragController` handles every surface (`main`, `left`, `right`, ribbon, collapsed dock toggles):

- Drag threshold, full-viewport drag shield over iframes/editors, `Escape` / `pointercancel` abort with no layout mutation.
- Bounding-rect hit-testing over `rootSplit`, `leftSplit`, `rightSplit`, collapsed dock toggles and ribbon edges.
- Sidedock constraint as in §2.1; non-stacked tab strips split on the top third and insert on the bottom two-thirds, so reordering never accidentally splits.
- Pane-body outer edge wedges are `Math.max(dim / 3, 40)` px; centre inserts into the pane's tab strip.
- One morphing `.workspace-drop-overlay` (`position: fixed`, `transition: all 100ms ease-in-out`) between a 10 px tab-insertion pill and the split-zone box, plus a `.workspace-fake-target-overlay` that hides the real pane and slides a clone into the complement rectangle.
- Sash drags and dock resizes write DOM styles inside `requestAnimationFrame` and commit once on pointer-up; no React render and no store write per frame.

Motion is CSS/token driven: 140 ms dock width, 200 ms root tab transitions, `prefers-reduced-motion` honoured.

### 2.5 One v4 `WorkspaceSnapshot`

Layout serializes as a single envelope stored in Rust `WorkspaceDb`:

```ts
type WorkspaceSnapshotV4 = {
  version: 4;
  main: SerializedWorkspaceNode;
  left: SerializedSidedock;
  right: SerializedSidedock;
  active: string | null;
  vaultTree?: { expandedPaths: string[]; sortOrder?: string };
};
```

Split nodes carry `direction`, optional `dimension` and children; tabs nodes carry `currentTab`, optional `stacked` and leaf children; leaf nodes carry `pinned` and `{ type, state }`. A dedicated migration module performs the one-way **v3 → v4** mapping on boot (v3 `root` + `TabModel` → `main`; v3 `docks.left`/`docks.right` `DockGroupState[]` → vertical sidedock trees, preserving `VaultPath` normalization and pin flags). Hydration validates the envelope and falls back to the last-known-good record or registry defaults on corruption, never deleting user state. Saves stay debounced (1000 ms), gated until initial hydration completes, and flush immediately on quit or vault switch. The quit and vault-switch barriers pass `forceHarvest: true` to `flush`, so the write harvests live view states (`file_view_states`: scroll, cursor, graph camera) into the snapshot even when layout geometry stayed clean; idle background drains stay gated on layout dirtiness, so an unchanged boot writes nothing. `WorkspaceDb`'s tables and recovery ladder are unchanged: `root`/`docks` were already opaque JSON.

### 2.6 Headless `App` hub with push-invalidation / pull-on-read

Eight singletons collapse into one constructor-injected `App`:

```ts
interface App {
  readonly events: EventBus;
  readonly transport: CoreTransport;
  readonly vault: VaultClient;
  readonly workspace: Workspace;
  readonly views: ViewRegistry;
  readonly commands: CommandService;
  readonly keymap: KeymapService;
  readonly settings: SettingsClient;
  readonly plugins: PluginHostClient;
  dispose(): void;
}
```

- **One teardown.** `App` owns a `DisposableStore`; vault switches and HMR dispose and rebuild deterministically.
- **`AppRuntime` is the sole session owner.** `createAppRuntime` (`app-shell/appRuntime.ts`) holds every session-lifetime subscription on one `DisposableStore` disposed with the runtime: the `bindSettingsClient(app.settings)` projection binding, plugin leaf-extension sync against `app.views`, the plugin bridge against `App.plugins`, closed-leaf history tracking, the `installViewServices` / `installPickerServices` module singletons (cleared on dispose), and the hub-event handlers. The route loader returns boot data only; session wiring moved out of `bootstrapSession` so cold boot and vault switches have one lifecycle, and a second runtime creation disposes the first. A vault switch consumes the `BootResult` that `queries.set_vault` already returns (stashed for the loader), so the switch runs one vault-load sequence instead of a redundant second `boot` query.
- **Deterministic `vault:reset` clearing.** The runtime's `vault:reset` handler resets vault-scoped UI/query state regardless of dock mounting: vault explorer selection, search results and previews, template recents and picker, onboarding status, the bookmarks presentation snapshot, and the plugins ephemeral store plus the `App.plugins` registry snapshot. Dock components stay pull-on-read; the central handler is the backstop for closed docks.
- **`App.settings` authority.** `SettingsClient` holds the merged `DEFAULTS ⊕ app ⊕ vault` map (seeded from the boot payload at hub construction); `set` lands locally and emits `settings:changed` synchronously, then persists, rolling back on rejection. The Zustand settings store is a passive projection bound by the runtime, and runtime reads (e.g. `fileSortOrder`) come from `app.settings`. See ADR-0030 §6.
- **Push invalidation, pull on read.** Rust remains the single source of truth. Rust emits targeted invalidation events (file modify/rename/delete, index update, active leaf change); visible views pull from `app.vault` / `app.endpoints` on mount and on those events. The six mirror Zustand stores are deleted. Hidden and collapsed views perform zero fetches and zero state updates.
- **Transport fixes land first (Phase 1).** Bulk arguments survive the `MessagePort` (typed sort-order argument included), binary frames post as structured clones (Electron `MessagePortMain` transfer lists only accept `MessagePort` objects; documented as the platform floor), a `core` crash respawn re-syncs the active vault and generation counter, `indexing-complete` and theme-bundle events are wired, window-focus revision checks are deduplicated, and app-origin saves (`origin: "app"`) skip external-change invalidation.
- **The hub is a plain object, not a React context.** Leaf views receive what they render through props and `leaf`; nothing broadcasts app state through context.

### 2.7 Landing order and governance

Implementation lands as bounded slices, not one drop: transport (#447), App hub (#448), persistence v4 (#449), workspace tree + portal (#450), drag controller (#451), app-shell/commands/agent-tools cutover (#452). This ADR, the amended ADRs, `GLOSSARY.md`, `CONVENTIONS.md`, `AGENTS.md`, `docs/conventions/frontend.md` and `oxlint-plugins/basalt-architecture.mjs` land first so every slice has one written target.

Lint keeps its existing force and gains the shell boundary: `no-sidebar-vocabulary`, `no-strip-vocabulary`, `max-file-lines`, `no-unregistered-listeners`, `--sat-*` / `sat-type-*` enforcement and the React-view `@workspace/ui` adapter contract all stay green. Imperative modules under `features/workspace/core|dnd|persistence` build DOM directly (the JSX-only raw-element rules do not inspect them) and carry no React; the gesture modules own their window listeners through one `DisposableStore`, which is why they are the sole listener-ledger exemption. The v3→v4 migration module is the only compatibility code, per the no-legacy-code rule.

### 2.8 Finalized deep-module map and machine-enforced guardrails

The landed module map (each module deep: small interface, geometry owned inside):

| Area | Modules |
| --- | --- |
| `core/` tree | `WorkspaceItem` / `WorkspaceParent` (base + children collection and mutation), `WorkspaceSplit` / `WorkspaceRoot` / `WorkspaceSidedock` (axis splits, sashes, dock collapse), `WorkspaceLeaf` / `WorkspaceTabs` / `WorkspaceMenus` (leaf-owned tab headers, overflow/context menus), `Workspace` / `WorkspaceRibbon` (coordinator + far-left bar) |
| `dnd/` | `DragController` (one pointer gesture owner), `hitTest` (pure bounding-rect geometry → typed `DropTarget`), `DropOverlay` (morphing pill/box overlay) |
| `portal/` | `LeafPortalHost` (the one React tree; portals keyed by `leaf.id` into `leaf.contentEl`) |
| `persistence/` | v4 snapshot schema + hydration/migration (the only compatibility code) |

The public surface is the narrowed `features/workspace/index.ts` barrel: the tree classes, `WORKSPACE_SNAPSHOT_VERSION`, `useRecentsStore`, `LeafPortalHost` and `DragController`, plus their public types (36 names). Internals such as `hitTest`, `DropOverlay`, scroll-offset snapshots and tree normalizers stay behind feature-deep imports.

Seven workspace guardrails are machine-enforced in `bun run lint` (five oxlint rules at `"error"` in `.oxlintrc.json`, two check scripts):

1. `basalt/no-react-in-workspace-core` — `core|dnd|persistence` imports no React/UI runtime (type-only imports and the pure-SVG `@workspace/ui` subpaths exempt).
2. `basalt/no-wildcard-dom-walk-in-workspace` — no `querySelectorAll("*")` / `getElementsByTagName("*")` walks in `features/workspace`; the shell keeps direct handles and a tab index.
3. `basalt/no-workspace-tree-mutation-outside-core` — tree construction and `insertChild`/`moveChild`/`removeChild`/`replaceChild` happen only in `core/`; other surfaces call the public `Workspace` API.
4. `basalt/no-json-stringify-in-portal-render` — no `JSON.stringify` in the `LeafPortalHost` render path.
5. `basalt/no-duplicate-view-metadata` — no local `VIEW_TYPE_GLYPHS` / `NON_NAVIGATION_*` copies; view facts come from the one registry.
6. `scripts/checks/check-workspace-css-contract.mjs` — `.workspace-leaf` declares `contain: strict`, no duplicate identical selector blocks per nesting context in `workspace.css`, no raw Obsidian CSS variables in `workspace.css`/`dnd.css`, and `appRuntime.ts` imports no `tab-chrome.css`.
7. `scripts/checks/check-workspace-barrel-surface.mjs` — the workspace barrel exports exactly the curated allowlist; a leaked internal helper or a dropped export fails lint.

## 3. Consequences

**Positive.** Any leaf lives in any pane, including recursive splits inside a dock; moves preserve editor/scroll/camera/expansion state [derived]; drag geometry is Basalt's own and identical on every surface [derived]; workspace chrome stops reconciling React [derived]; one snapshot restores the whole workspace [derived]; one `App` object replaces eight singletons and six mirror stores, so ownership is greppable and hidden views cost nothing [hypothesis].

**Negative / cost.** The imperative layer is hand-written DOM and needs its own tests (self-pruning, hit-testing, sash math, migration) [derived]; the React shell components (`AppShell`, `Workspace.tsx`, `SideDock`, `DockGroup`, `DockTab`, `PaneTopBar`, tab strip DnD hooks) are deleted in the cutover slice, which is a large, strictly ordered change; every agent tool that reports workspace chrome must learn the new DOM [hypothesis].

**Risks and mitigations.** Portal reparenting bugs are the highest-risk area, so `LeafPortalHost` keys by `leaf.id` and reparenting asserts scroll restore [hypothesis]; migration correctness is covered by v3 fixture snapshots; drag regressions are covered by pure hit-test unit tests plus the `agent:dev` `layout_audit` + `agent:screenshot` behavioral probe.

## 4. Verification targets

- Zero unmount/remount on leaf moves: editor scroll, selection, undo history and unsaved buffer survive a main ↔ dock ↔ split move. [hypothesis]
- No React render on sash drag, dock resize or pointer drag of a tab. [derived]
- 60 fps drag/resize at 25k notes; sub-16 ms typing and hidden-view silence with heavy leaves open. [hypothesis]
- v3 → v4 migration restores every legacy tab, pin and dock width losslessly; corrupt snapshots recover without deleting vault data. [hypothesis]
- `AppRuntime.dispose()` leaves zero session subscriptions behind (settings projection, plugin sync/bridge, closed-leaf tracking, service singletons) and `vault:reset` clears vault-scoped stores with every dock closed; `flush({ forceHarvest: true })` writes `file_view_states` on a clean layout while a plain flush writes nothing. [derived]
- Behavioural proof at ≥25k notes is required before promotion from `proposed` to `accepted`, archived under `docs/benchmarks/` (the ADR-evidence rule in `docs/adr/README.md`).

## 5. Alternatives rejected

- **Keep `root` + `docks` and add cross-dock transfer gestures.** Rejected: the two models differ in tab shape (no `VaultPath`/history/view mode in a dock), so every transfer needs a lossy conversion, and dock recursion stays impossible.
- **One React tree per pane, with panes re-parented in React.** Rejected: changing a React parent unmounts the subtree — the exact regression this ADR exists to prevent.
- **Keep `@dnd-kit/*` and add a dock sensor.** Rejected: the geometry model must know leaf/root/sidedock constraints and morph between tab-pill and split-box; a generic sensor cannot express that without duplicating Basalt's own hit-testing anyway.
- **Keep mirror stores and sync them harder.** Rejected: mirror stores are the drift; push-invalidation with pull-on-read has one writer (Rust) and one read path.
- **Bump the snapshot to v4 without migrating v3.** Rejected by the no-data-loss rule; existing users would lose their workspace on upgrade.
