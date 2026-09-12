# ADR-051: Obsidian-Style Side Docks — Dock Groups, Icon Strips, and View Affordances

**Status:** Accepted (2026-09-12)
**Date:** 2026-09-12
**Extends:** ADR-018 (Registry-Driven Workbench — view registry, dock vocabulary), ADR-032 (Split Pane Layout Tree — layout as serializable state), ADR-003 (shadcn/Radix over raw markup), ADR-025 (Tab Lifecycle & Persistence)
**Supersedes:** the `section` flag on `ViewDescriptor` (removed); the `rightSidebarOpen` workspace key (replaced by dock state)
**Sources:** Obsidian Help (Sidebar, Tabs, Workspace), Obsidian Developer Docs (Workspace tree, `WorkspaceSidedock`, `registerView`), Obsidian Forum #92093, `obsidian-right-sidebar-icons` plugin, Trentopedia "Understanding Side Panels in Obsidian". Links in §9.

---

## 1. Context & Motivation

### 1.1 What Obsidian's right dock actually is

Obsidian's sidebars are not a pile of panels. The workspace is a **tree**: a
`Workspace` root with three special split nodes — *left*, *right* (both
`WorkspaceSidedock`, a subclass of `WorkspaceSplit`), and *root*. The defining
constraint of a side dock is that **its direct children must be tab-group
items** — so a dock is a vertical stack of *tab groups*, and each group shows
**one active view at a time**, switched by an **icon-only tab strip**
(tooltips on hover, active icon highlighted).

Observed UX properties (all from the official Help / dev docs):

1. **Tab strips show only icons; hover shows the view name as a tooltip.**
2. **One view visible per group.** Clicking an icon activates that group's tab.
3. **Multiple groups stack vertically** — drag a tab icon above/below a group
   edge (highlighted drop zone) to create a new group; drop on the tab area to
   merge into that group.
4. **Close via right-click menu** on the tab icon; some views are
   non-closable (only the plugin can be disabled).
5. **Drag to reorder** icons within a group; **drag a dock tab into the main
   editor** to open it there ("some tabs can only be in one of the sidebars").
6. **Pin semantics:** a pinned pane stays focused on the last selected note;
   an unpinned pane follows the active note. A note dragged into the sidebar
   stays there (a "pinned note").
7. **Contextual auto-open:** selecting a tag opens the Tags tab; the
   command palette can open any registered tab.
8. **Collapse/expand** via a corner/edge control; width is drag-resizable;
   the whole composition **persists**.
9. **Views are registry contributions**: plugins call
   `registerView(type, viewCreator)`; the shell knows no view internals. The
   default right dock (Backlinks, Outline) is just a couple of registered core
   views.

The internal model is the source of the UX: a dock leaf = one container for a
registered *view type*; the dock itself is generic.

### 1.2 Basalt's current right dock — the three problems

Today Basalt's right dock (ADR-018) renders every registered right-side view
as a **stacked section** (`SideDock` "stacked mode", triggered by the
`section: true` flag on each descriptor):

1. **Everything, all at once.** Backlinks, Tags, Calendar, Assets, and
   TableControls all render simultaneously in one vertical column — each with
   its own collapsible drawer header. Obsidian shows **one** view per group;
   ours shows five. At Obsidian's bar this reads as clutter, and vertical
   space is permanently consumed by panels the user doesn't want visible.
2. **Every icon is permanent chrome.** The dock header is a row of toggle
   buttons — one per registered view — and there is no close, reorder, pin,
   or auto-open. Registered ≠ wanted; there is no way to *not* see a view.
3. **Contextual tooling is docked.** `table-controls` (insert row/column,
   delete, align, move) is a dock section that mutates the active editor
   cursor. These actions already exist inline in the table widget
   (`packages/editor/src/block-widgets/table-widget.ts` uses
   `insertColumnRight` etc.) and in `shared/commands/tableCommands`. Obsidian
   never docks table mutations — format tooling lives on the table surface,
   not in a sidebar.

Collapsed, the right dock renders **nothing** (no edge strip, no rail); the
only affordances are the header-band toggle and the ribbon Backlinks button.

**Product bar:** Obsidian-parity right dock UX — icon strips, one view per
group, close/reorder/pin/auto-open, and Obsidian's collapsed state (hidden;
the header-band toggle and ribbon commands are the only affordances).
Overflow beyond 8 tabs gets a dropdown. Preserve Basalt's performance
posture: no new IPC, no per-keystroke work, views lazy-mount, 25k-vault gates
untouched.

---

## 2. Decision

Replace the stacked-sections dock with an Obsidian-style **dock-of-groups**
model: a dock is a vertical stack of **dock groups**; each group holds an
ordered list of **dock tabs** (instances of registered views) and renders
exactly one active tab at a time, switched by an icon-only strip.

```mermaid
flowchart TD
    Dock{Right dock}
    Dock --> G1{Dock group 1}
    Dock --> G2{Dock group 2}
    G1 --> T1a[tab: backlinks]
    G1 --> T1b[tab: calendar]
    G2 --> T2a[tab: assets]
    G1 -.active.- T1a
```

### 2.1 Vocabulary (CONVENTIONS §1.6 additions)

| Term | Means | Canonical examples |
| ---- | ----- | ------------------ |
| **dock group** | One vertical stack level inside a dock: an icon tab strip + one active dock tab | `DockGroupState`, `DockGroupStrip` |
| **dock tab** | An open instance of a registered view inside a dock group | `DockTabState`, `useDockTabContext` |

Existing terms **view** and **dock** are unchanged. The `section` concept is
**removed** — no synonyms, no leftover naming (`SidebarSection` is deleted).

### 2.2 Registry descriptor evolution — `packages/views/src/types.ts`

`ViewDescriptor` keeps `type/name/icon/side/component/headerActions` and gains
optional affordance fields:

```ts
export interface ViewDescriptor {
  type: string;
  name: string;
  icon: ViewIconType;
  side: ViewSide;
  component: ComponentType<Record<string, never>>;
  headerActions?: ViewHeaderActionsType;
  /** Default true. False = never closable from the dock (the only way to
   * remove it is unregistering the view). Obsidian's non-closable-tab rule. */
  closable?: boolean;
  /** Default true. False = registered but not opened at boot (e.g. views
   * opened only by command or auto-open). */
  defaultOpen?: boolean;
  /** Sides this view may be docked to. Default: [side] at registration. */
  dockable?: ViewSide[];
  /** Default true. False = the dock never offers pin for this view. */
  canPin?: boolean;
  /** Default true. When true, the group body stays mounted after first
   * activation (hidden via CSS) so scroll/state survive tab switches;
   * unmounted only on close. */
  keepAlive?: boolean;
}
```

- **`section` is deleted** from the interface, from `SideDock`, and from all
  registrations in the same commit — no migration shim, no dead branch.
- All new fields are optional and additive; existing registrations compile
  unchanged.

### 2.3 Dock state model — `features/tabs`

Docks are workspace layout, so they live in the tabs store (the existing
single store for layout + persistence — `features/tabs/store/core.ts` +
`persistence.ts`, ADR-032/ADR-025). Add a `docks` slice (new file
`features/tabs/store/core/docks.ts` following the existing `core/`
decomposition pattern):

```ts
export type DockGroupId = string; // stable id, e.g. "right-1" | "right-2"
export type DockTabId = string;   // stable id, e.g. "right-1:backlinks"

export interface DockTabState {
  id: DockTabId;
  viewType: string;        // viewRegistry key; MUST resolve at hydrate time
  pinned: boolean;         // pinned ⇒ view stays focused on last selection
  state?: unknown;         // opaque view-defined state, view-owned serialization
}

export interface DockGroupState {
  id: DockGroupId;
  tabIds: DockTabId[];     // ordered; display order = tab strip order
  activeTabId: DockTabId | null;
}

export interface DockState {
  collapsed: boolean;      // replaces the rightSidebarOpen workspace key
  width: number;           // persisted per side
  groups: DockGroupState[];
  tabs: Record<DockTabId, DockTabState>;
}
```

`TabsState` gains `docks: Partial<Record<ViewSide, DockState>>` (only sides
that have ever been configured; absent side = boot defaults built from the
registry).

**Invariants (MUST hold in every mutation):**

1. `DockTabState.viewType` always resolves in `viewRegistry`; hydrate drops
   unknown types defensively (a plugin could unregister a view later).
2. `activeTabId` ∈ `tabIds`, or `null` when the group is empty.
3. Every `tabIds[i]` exists in `tabs`; closing a tab removes it from its
   group and from `tabs` in one action.
4. Duplicate `viewType` within a group is allowed (Obsidian permits multiple
   leaves of one type), but `dockOpenView` dedupes **by default**
   (`dedupe?: boolean`, default true → activates the existing tab instead of
   adding).

**Actions** (all in `core.ts`, pure reducer style, no `set()` from
components):

| Action | Effect |
| --- | --- |
| `dockOpenView(side, viewType, opts?: { groupId?, dedupe?, activate?, expand? })` | Open or activate; `expand: true` also clears `collapsed` (used by auto-open/commands). |
| `dockCloseTab(side, tabId)` | Close honoring `closable`; activates a neighbor tab; empties group → group removed. |
| `dockActivateTab(side, tabId)` | Switch the group's active tab. |
| `dockReorderTabs(side, groupId, fromIndex, toIndex)` | Reorder within a group (drag). |
| `dockSplitGroup(side, tabId, placement: "above" \| "below")` | New group containing that tab (drag-to-edge). |
| `dockMergeTab(side, tabId, targetGroupId, insertIndex?)` | Move into an existing group (drag onto tab area). |
| `dockSetPinned(side, tabId, pinned)` | Apply pin bit. |
| `dockSetCollapsed(side, collapsed)` | Replace `rightSidebarOpen` usages in Shell/Ribbon. |
| `dockSetWidth(side, width)` | Persisted width (existing `SidebarPanel` resize callback). |
| `dockOpenInPane(tabId)` | Move a dock tab into the root: open as a root tab via `openView(viewType, …)` (or a pinned note tab for markdown), then remove the dock tab. |
| `dockBuildDefaults(side)` | Rebuild from registry order (used on first boot and as the settings "Reset" action). |

**Persistence:** `TabsWorkspaceSnapshot` gains `docks`; serialize
`collapsed/width/groups/tabs` (not `pinned`-less, not `activeTabId`-less —
all of it). Hydrate: persisted docks win; absent → `dockBuildDefaults(side)`.
Remove the `rightSidebarOpen` key writes in `Shell.tsx`; any previously stored
value migrates to `docks.right.collapsed` at first hydrate.

**Boot defaults are deterministic and greppable:** `app-shell/registrations.ts`
orders right-side registrations (backlinks, tags, calendar, assets); boot
builds one group (`right-1`) with one tab per `defaultOpen` view in
registration order, first tab active. Left dock: one group, one tab
(`file-explorer`).

### 2.4 Renderer — `app-shell/SideDock.tsx` rewrite (same component, both sides)

One generic dock component consuming `docks[side]` + `viewRegistry`; the
stacked-sections branch is deleted:

- **Expanded:** `SidebarPanel` (existing resizeable panel) whose body is a
  vertical stack of group strips + group bodies:
  - **Group strip** (`packages/ui/src/components/sidebar/DockGroupStrip.tsx`,
    dumb): icon-only tab buttons (active = `aria-pressed`, muted→primary
    tokens), `Tooltip` with the view name (NO `title=` — CONVENTIONS §5.3),
    overflow dropdown via shadcn `DropdownMenu` when the strip exceeds the
    dock width (beats Obsidian's horizontal icon overflow — forum #92093),
    right-side slot rendering the **active** view's `headerActions`.
  - **Group body:** exactly ONE mounted view — the active tab, keep-alive per
    descriptor: inactive tabs stay mounted but `hidden` (CSS) so scroll and
    view state survive switching; unmount on close.
  - **Right-click a tab icon** → shadcn `ContextMenu`: Activate / Close (if
    `closable`) / Pin–Unpin (if `canPin`) / Open in main editor /
    Split to new group / Move to group ▸ (existing groups).
  - `--sat-*` tokens only for color; Tailwind for layout/spacing only; every
    control is a shadcn `Button` (oxlint `basalt/no-raw-button-in-apps` is a
    hard gate).
- **Collapsed:** the dock renders **nothing** — Obsidian parity. The
  header-band toggle and `dock:open.*` ribbon/commands expand + activate. An
  always-visible icon rail was considered and rejected: a persistent strip
  re-introduces the "every icon is permanent chrome" problem this ADR removes
  (to show a view you click its icon, which is the same one-tap cost as a
  rail, minus the permanent visual noise).
- **Empty dock** (no groups): expanded shows nothing but the panel surface;
  the header-band toggle still collapses it.
- No hand-rolled `SidebarSection` — that primitive is deleted when the
  stacked-mode branch is (grep confirms `SideDock` is its only consumer).

**Keyboard/ARIA:** strip buttons are real buttons in tab order, `aria-label`
= view name, `aria-pressed` = active; context menu is native shadcn
`ContextMenu` (arrow-key navigable). No custom focus trap.

### 2.5 Auto-open — commands, not magic reactivity

Obsidian opens dock tabs from contextual actions ("selecting a tag opens its
tab"). Basalt wiring follows the layer rules (features must NOT import
`shared/` or `app-shell/`):

1. **For every dockable view**, `app-shell/registrations.ts` registers a
   command `dock:open.<viewType>` in the CommandService + a keybinding where
   sensible (e.g. existing `backlinks` ribbon button) — generated in the same
   loop that registers the view, so the surface is deterministic.
2. Contextual actions **call commands**: the tag pill click executes
   `dock:open.tags` (plus its existing search prefill); the ribbon Backlinks
   button becomes `dock:open.backlinks` → activates + expands.
3. Views that follow the active note (Backlinks, future Outline) do so
   themselves via `useActiveNoteStore` (unchanged); the **pin bit** is exposed
   to them through `useDockTabContext()` (a tiny context provided by the dock
   group body): when `pinned`, the view freezes on its last selection instead
   of re-targeting the active note. Pin has no other meaning in v1.

### 2.6 Design rule — dock views are reference surfaces

A view registered to a dock **MUST be a reference surface** (information or
state: backlinks, tags, calendar, assets, outline), never an action toolbar.
Action toolbars live on their owning surface (the table widget owns table
mutations; the editor owns format actions). Rationale: Obsidian's docks hold
panes, not toolbars; docking toolbars duplicates affordances, wastes dock
space, and forces the user to aim at a distant panel to act on the focused
document. Enforcement is review-level (an oxlint rule is not feasible for
semantics); the ADR states the rule so reviewers can name violations.

**Immediate consequence:** `table-controls` is **deleted** (registration +
`app-shell/views/TableControls.tsx`, plus its now-unused imports). Table
mutations remain reachable inline in the table widget and via
`shared/commands/tableCommands`. Nothing is lost; the duplication is.

---

## 3. Interaction summary (one table, implementor-facing)

| Gesture | Result |
| --- | --- |
| Click tab icon | `dockActivateTab`; body swaps (keep-alive per descriptor) |
| Hover tab icon | Tooltip = view name |
| Right-click tab icon | ContextMenu (see §2.4) |
| Drag icon within strip | `dockReorderTabs` (pointer-based, see §4 Phase 3) |
| Drag icon to group edge (above/below) | `dockSplitGroup` — new group, highlighted drop zone |
| Drag icon onto another group's strip | `dockMergeTab` |
| ContextMenu → Open in main editor | `dockOpenInPane` → root tab via `openView` |
| ContextMenu → Pin/Unpin | `dockSetPinned` (frozen selection for note-tracking views) |
| Ribbon / palette / header-band open | `dockOpenView(..., { expand: true })` / `dockSetCollapsed(side, false)` |
| Header-band / ribbon (backlinks) toggle | `dockSetCollapsed` |

---

## 4. Phasing — one commit each, each phase ships and reviews independently

**Phase 1 — Delete `table-controls`** (the user-visible pain first)

- Files: `app-shell/registrations.ts` (remove registration), delete
  `app-shell/views/TableControls.tsx`.
- Acceptance: `bun run lint && bunx tsc --noEmit` green; right dock shows
  four icons; table mutations still work inline and via `tableCommands`
  (smoke: add a column in a table, no dock involvement).

**Phase 2 — Dock model + Obsidian-style renderer** (the core)

- `packages/views/src/types.ts`: add the §2.2 fields, delete `section`.
- `features/tabs`: `DockState` slice, actions, defaults, snapshot fields,
  hydrate migration of `rightSidebarOpen`.
- `SideDock.tsx`: rewrite to groups renderer (strip + single active body +
  keep-alive); delete the stacked branch; delete `SidebarSection` (grep
  confirms dead).
- `registrations.ts`: drop `section: true`; keep order = defaults.
- `Shell.tsx`/`Ribbon.tsx`: read `docks` from the store; toggles call
  `dockSetCollapsed`; ribbon Backlinks calls `dock:open.backlinks`.
- New `packages/ui` primitive: `DockGroupStrip`
  (shadcn `Button`/`Tooltip`/`DropdownMenu`; `--sat-*` tokens).
- Coordinator commands `dock:toggle-left`/`dock:toggle-right` +
  per-view `dock:open.<viewType>` + `packages/keybindings` entries.
- Acceptance: visual check via `bun run dev` — collapsed dock hidden (rail
  absent),
  expanded dock shows one active view per group, clicking icons switches,
  closing a tab removes it, persistence round-trips (restart app, layout
  restored). Store unit tests green (§6).

**Phase 3 — Interactions: context menu, drag, pin**

- shadcn `ContextMenu` wiring (close/pin/move/split/open-in-pane).
- Pointer-based drag (port `features/kanban/lib/dnd.ts` pattern — WebKitGTK
  kills HTML5 drag; reuse `features/tabs` drag machinery where possible):
  reorder, split-to-group, merge.
- `useDockTabContext()` + Backlinks honors pin.
- Acceptance: all gestures in §3 work; 23-style mutation tests for the
  reducer cover split/merge edge cases.

**Phase 4 — Notes in the dock (stretch)**

- `dockOpenPath(path)`: a pinned *note* dock tab (viewType `"markdown"` with
  path state) — Obsidian's "drag a note into the sidebar". Requires the lazy
  markdown leaf; only if no blocker surfaces.

**Phase 5 — End-state: fold docks into the ADR-032 layout tree** (separate
  ADR if it grows)

- Make `LayoutNode` express the full workspace (left split / root / right
  split as one tree, Obsidian's shape) so dock↔root drag and linked-view
  groups are one mechanism. NOT executed in this ADR's phases 1–4; the dock
  state model is deliberately isomorphic so this is a serialization swap, not
  a redesign.

---

## 5. Migration & cutover (Phase 2, exact)

- `ViewDescriptor.section`: removed everywhere (interface, `SideDock`,
  registrations) in one commit — no alias, no deprecation window.
- `rightSidebarOpen` workspace key: stop writing; on first hydrate,
  `docks.right.collapsed = previous value` if present; thereafter the dock
  slice owns it. Delete the now-dead `useState`/`invoke` pair in `Shell.tsx`.
- `SidebarSection`: delete when the stacked branch is deleted (only consumer
  is `SideDock` — verified by grep at ADR time).
- No `packages/views` exports change for consumers other than `section`
  (leaf registry untouched).
- No Rust changes. `cargo test --workspace` is unaffected; run it once at
  Phase 2 for safety.

## 6. Testing

- **Reducer (store):** colocated `features/tabs/store/…/docks.test.ts` —
  open/dedupe-activate, close-with-neighbor-activation, empty-group removal,
  reorder, split/merge placements, pin toggle, `dockBuildDefaults` from
  registration order, hydrate drops unknown `viewType`, persistence
  round-trip, `rightSidebarOpen` migration. Behavior/invariants only
  (CONVENTIONS §14.3 — no timing, no implementation echoes).
- **Renderer:** colocated component tests — strip active/pressed state,
  overflow dropdown renders when overflowing, context menu items disabled
  per `closable`/`canPin`.
- **UI proof (required, not optional):** `bun run dev` + visual check of the
  strip and context menu; report the check in the commit message.
- **Gates:** `bun run lint && bunx tsc --noEmit && bun run test`; oxlint
  `basalt/no-raw-button-in-apps` must pass with zero disables (all controls
  are shadcn).

## 7. Non-goals

- Plugin host (ADR-018 Phase 5) — the registry affordances are the plugin
  surface; no plugin runtime.
- Pop-out windows; linked-view *groups* (`setGroup` parity) — deferred to
  Phase 5's tree union.
- Outlined "Outline" view itself — it becomes a five-line registration once
  the dock lands; the ADR only makes room for it.

## 8. Consequences
- **Positive:** dock chrome is generic — close/reorder/pin/auto-open
  come free for every registered view; adding a view stays one registration
  (ADR-018 unchanged); contextual tooling is expelled from the dock by rule
  (§2.6); the collapsed dock is hidden, not demanding (Obsidian parity).
- **Positive:** performance posture intact — no new IPC, one mounted view per
  group, keep-alive via CSS (no React remount churn), strips are O(tabs).
- **Negative:** `SideDock` grows during Phase 2 — the ≤200-line shell budget
  is met by delegating strip/menu to `packages/ui` primitives; keep the
  rewire in `features/tabs` store actions.
- **Negative:** pin is v1-semantic (selection freeze for note-tracking views
  only); general "pinned view ignores active note" is documented, not
  implemented for every view.
- **Risk:** drag in WebKitGTK (HTMl5 drag events unreliable) — mitigated by
  the mandated pointer-based implementation (proven in kanban, ADR-050 §3.4).
- **Risk:** hydrate dropping unknown `viewType` silent-loss — acceptable
  (plugin unregistered); log a `console.warn` on drop for debuggability.

## 9. Sources

- Obsidian Help — Sidebar / Tabs / Workspace (retypeapp static mirror of
  `obsidian.md/help/sidebar`, `/tabs`, `/workspace`; originals are JS-rendered)
- Obsidian Developer Docs — Workspace (workspace-tree model, side-dock child
  constraint), `WorkspaceSidedock` (extends `WorkspaceSplit`; `collapsed`,
  `collapse()/expand()/toggle()`), `getRightLeaf`, `registerView`
  (raw markdown from `obsidianmd/obsidian-developer-docs`)
- Obsidian Forum #92093 — "Undock Mode for Sidebar sections" (dock-pinned
- `Pumatlarge/obsidian-right-sidebar-icons` — community plugin for a
  persistent right-sidebar icon rail; evaluated and deliberately NOT
  adopted (see §2.4 collapsed-state rationale)
- Trentopedia — "Understanding Side Panels in Obsidian" (default right stack:
  controls)