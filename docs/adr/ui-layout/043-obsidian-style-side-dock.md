# ADR-043: Obsidian-Style Side Docks — Dock Groups, Icon Strips, and View Affordances

**Decision (TL;DR):** Obsidian-style side docks: dock groups, icon strips, view affordances

**Status:** Accepted (2026-09-12)
**Date:** 2026-09-12
**Extends:** ADR-011 (Registry-Driven Workbench — view registry, dock vocabulary), ADR-025 (Split Pane Layout Tree — layout as serializable state), ADR-002 (shadcn/Radix over raw markup), ADR-018 (Tab Lifecycle & Persistence)
**Supersedes:** the `section` flag on `ViewDescriptor` (removed); the `rightSidebarOpen` workspace key (replaced by dock state)
**Sources:** Obsidian Help (Sidebar, Tabs, Workspace), Obsidian Developer Docs (Workspace tree, `WorkspaceSidedock`, `registerView`), Obsidian Forum #92093, `obsidian-right-sidebar-icons` plugin, Trentopedia "Understanding Side Panels in Obsidian". Links in §9.

---

## 1. Context & Motivation

### 1.1 What Obsidian's right dock actually is

Obsidian's sidebars are not a pile of panels. The workspace is a **tree**: a `Workspace` root with three special split nodes — _left_, _right_ (both `WorkspaceSidedock`, a subclass of `WorkspaceSplit`), and _root_. The defining constraint of a side dock is that **its direct children must be tab-group items** — so a dock is a vertical stack of _tab groups_, and each group shows **one active view at a time**, switched by an **icon-only tab strip** (tooltips on hover, active icon highlighted).

Observed UX properties (all from the official Help / dev docs):

1. **Tab strips show only icons; hover shows the view name as a tooltip.**
2. **One view visible per group.** Clicking an icon activates that group's tab.
3. **Multiple groups stack vertically** — drag a tab icon above/below a group edge (highlighted drop zone) to create a new group; drop on the tab area to merge into that group.
4. **Close via right-click menu** on the tab icon; some views are non-closable (only the plugin can be disabled).
5. **Drag to reorder** icons within a group; **drag a dock tab into the main editor** to open it there ("some tabs can only be in one of the sidebars").
6. **Pin semantics:** a pinned pane stays focused on the last selected note; an unpinned pane follows the active note. A note dragged into the sidebar stays there (a "pinned note").
7. **Contextual auto-open:** selecting a tag opens the Tags tab; the command palette can open any registered tab.
8. **Collapse/expand** via a corner/edge control; width is drag-resizable; the whole composition **persists**.
9. **Views are registry contributions**: plugins call `registerView(type, viewCreator)`; the shell knows no view internals. The default right dock (Backlinks, Outline) is just a couple of registered core views.

The internal model is the source of the UX: a dock leaf = one container for a registered _view type_; the dock itself is generic.

### 1.2 Basalt's current right dock — the three problems

Today Basalt's right dock (ADR-011) renders every registered right-side view as a **stacked section** (`SideDock` "stacked mode", triggered by the `section: true` flag on each descriptor):

1. **Everything, all at once.** Backlinks, Tags, Calendar, Assets, and TableControls all render simultaneously in one vertical column, each with its own collapsible drawer header. Obsidian shows **one** view per group; ours shows five. At Obsidian's bar this reads as clutter, and vertical space is permanently consumed by panels the user doesn't want visible.
2. **Every icon is permanent chrome.** The dock header is a row of toggle buttons — one per registered view — with no close, reorder, pin, or auto-open. Registered ≠ wanted; there is no way to _not_ see a view.
3. **Contextual tooling is docked.** `table-controls` (insert row/column, delete, align, move) is a dock section that mutates the active editor cursor. These actions already exist inline in the table widget (`packages/editor/src/block-widgets/table-widget.ts` uses `insertColumnRight` etc.) and in `shared/commands/tableCommands`. Obsidian never docks table mutations — format tooling lives on the table surface, not in a sidebar.

Collapsed, the right dock renders **nothing** (no edge strip, no rail); the only affordances are the header-band toggle and the ribbon Backlinks button.

**Product bar:** Obsidian-parity right dock UX — icon strips, one view per group, close/reorder/pin/auto-open, and Obsidian's collapsed state (hidden; the header-band toggle and ribbon commands are the only affordances). Overflow beyond 8 tabs gets a dropdown. Preserve Basalt's performance posture: no new IPC, no per-keystroke work, views lazy-mount, 25k-vault gates untouched.

---

## 2. Decision

Replace the stacked-sections dock with an Obsidian-style **dock-of-groups** model: a dock is a vertical stack of **dock groups**; each group holds an ordered list of **dock tabs** (instances of registered views) and renders exactly one active tab at a time, switched by an icon-only strip.

### 2.1 Vocabulary (CONVENTIONS §1.6 additions)

| Term           | Means                                                                           | Canonical examples                  |
| -------------- | ------------------------------------------------------------------------------- | ----------------------------------- |
| **dock group** | One vertical stack level inside a dock: an icon tab strip + one active dock tab | `DockGroupState`, `DockGroupStrip`  |
| **dock tab**   | An open instance of a registered view inside a dock group                       | `DockTabState`, `useDockTabContext` |

Existing terms **view** and **dock** are unchanged. The `section` concept is **removed** — no synonyms, no leftover naming (`SidebarSection` is deleted).

### 2.2 Registry descriptor evolution

`ViewDescriptor` keeps `type/name/icon/side/component/headerActions` and gains optional, additive fields: `closable` (default true; false = never closable from the dock — Obsidian's non-closable-tab rule), `defaultOpen` (default true; false = opened only by command/auto-open), `dockable` (sides; default `[side]`), `canPin` (default true; false = no pin offered), `keepAlive` (default true; false = body unmounts when inactive). **`section` is deleted** from the interface, from `SideDock`, and from all registrations in the same commit — no migration shim, no dead branch. Existing registrations compile unchanged.

### 2.3 Dock state model

Docks are workspace layout, so they live in the tabs store (the existing single store for layout + persistence — ADR-025/ADR-018), in a new `docks` slice. Per side, `DockState` = `{ collapsed, width, groups, tabs }` with stable ids (`"right-1"`, `"right-1:backlinks"`):

- `collapsed` replaces the `rightSidebarOpen` workspace key.
- `width` persisted per side.
- `groups` = ordered `DockGroupState[]` (`{ id, tabIds, activeTabId }`).
- `tabs` = `Record<DockTabId, DockTabState>` (`{ id, viewType, pinned, state? }`).

`TabsState` gains `docks: Partial<Record<ViewSide, DockState>>` (absent side = boot defaults built from the registry).

**Invariants (MUST hold in every mutation):**

1. `DockTabState.viewType` always resolves in `viewRegistry`; hydrate drops unknown types defensively (a plugin could unregister a view later).
2. `activeTabId` ∈ `tabIds`, or `null` when the group is empty.
3. Every `tabIds[i]` exists in `tabs`; closing a tab removes it from its group and from `tabs` in one action.
4. Duplicate `viewType` within a group is allowed (Obsidian permits multiple leaves of one type), but `dockOpenView` dedupes **by default** (`dedupe?: boolean`, default true → activates the existing tab instead of adding).

**Actions** (pure reducer style): `dockOpenView` (open/activate; expand clears `collapsed`), `dockCloseTab` (honors `closable`, activates neighbor, empty group removed), `dockActivateTab`, `dockReorderTabs`, `dockSplitGroup` (above/below), `dockMergeTab`, `dockSetPinned`, `dockSetCollapsed`, `dockSetWidth`, `dockOpenInPane` (dock tab → root via `openView`), `dockBuildDefaults` (registry order; Reset).

**Persistence:** `TabsWorkspaceSnapshot` gains `docks`; serialize all of `collapsed/width/groups/tabs` incl. pin and active tab. Hydrate: persisted docks win; absent → `dockBuildDefaults(side)`. The `rightSidebarOpen` key stops being written; a stored value migrates to `docks.right.collapsed` at first hydrate. Dock chrome bumps `dockPersistVersion`, not `persistVersion`: both feed the debounced workspace snapshot, while editors prune and flush only on tab-structure changes.

**Sizing, collapse, motion (Obsidian 1.14.4):** the dock is a flex sibling whose width is one JS-owned inline prop (`WorkspaceSidedock.setSize`, recovered `entry.js:97884`); no CSS rule gives the split a width or a transition (`app-1.14.4.css:6661-6683, 6783`). Toggling animates only the dock container's width for 140ms (`--anim-motion-swing`, `cubic-bezier(0, 0.55, 0.45, 1)`), with every child pinned to the stored width via inline `minWidth` and `overflow: hidden` for the duration, then `hide()`, restore, and one `requestResize()` (`entry.js:97893-97948`). Resizing drags on a separate 3px handle with `touch-action: none`; the drag disables CSS transitions globally (`.no-transition *`), collapses below 50px, and clamps to `[200, max(200, 0.8 × workspace width)]` (`entry.js:97990-98030`, `css:6712, 6773`). Basalt copies the timing, the child pin, the hide-at-end, and the drag thresholds; the sash is pointer-captured with the start rect cached once (no per-move layout read), and the strip's fit recompute is rAF-coalesced so the open animation cannot drive a React render per frame.

**Boot defaults:** registration order in `app-shell/registrations.ts` (backlinks, tags, calendar, assets) → one group (`right-1`), one tab per `defaultOpen` view, first active. Left dock: one group, one tab (`file-explorer`).

### 2.4 Renderer

One generic `SideDock` consumes `docks[side]` + `viewRegistry`; the stacked-sections branch is deleted.

- **Expanded:** panel body = vertical stack of group strips + group bodies. Strip: icon-only tab buttons (tooltip = name, `aria-pressed` = active), overflow dropdown when strip exceeds dock width (8-tab overflow), right slot = active view's `headerActions`. The panel width comes from the store (presets and session restore included); the strip sits inside a content wrapper pinned to that width while the panel collapses or settles open, so dock content does not re-flow as the track animates. Group body mounts exactly ONE view; keep-alive per descriptor (inactive tabs stay mounted but hidden via CSS); unmount on close. Right-click → ContextMenu: Activate / Close (if `closable`) / Pin–Unpin (if `canPin`) / Open in main editor / Split to new group / Move to group▸.
- **Collapsed:** renders **nothing** — Obsidian parity; header-band toggle and `dock:open.*` ribbon/commands expand + activate. An always-visible icon rail was considered and rejected: a persistent strip re-introduces the "every icon is permanent chrome" problem this ADR removes.
- **Empty dock** (no groups): expanded shows only the panel surface; the header-band toggle still collapses it.
- `SidebarSection` is deleted with the stacked branch (grep: `SideDock` is its only consumer).

**Keyboard/ARIA:** strip buttons are real buttons in tab order (`aria-label` = name, `aria-pressed` = active); context menu is native shadcn (arrow-key navigable). No custom focus trap.

### 2.5 Auto-open — commands, not magic reactivity

Obsidian opens dock tabs from contextual actions ("selecting a tag opens its tab"). Basalt wiring follows layer rules (features must NOT import `shared/` or `app-shell/`):

1. **For every dockable view**, `app-shell/registrations.ts` registers a command `dock:open.<viewType>` (+ keybinding where sensible) in the same loop that registers the view.
2. Contextual actions **call commands**: tag pill → `dock:open.tags`; ribbon Backlinks button → `dock:open.backlinks` (activates + expands).
3. Note-tracking views (Backlinks, future Outline) follow the active note via `useActiveNoteStore` (unchanged); the **pin bit** (exposed via `useDockTabContext()`) freezes the view on its last selection instead. Pin has no other meaning in v1.

### 2.6 Design rule — dock views are reference surfaces

A view registered to a dock **MUST be a reference surface** (information or state: backlinks, tags, calendar, assets, outline), never an action toolbar. Action toolbars live on their owning surface (the table widget owns table mutations; the editor owns format actions). Rationale: Obsidian's docks hold panes, not toolbars; docking toolbars duplicates affordances, wastes dock space, and forces the user to aim at a distant panel to act on the focused document. Enforcement is review-level (an oxlint rule is not feasible for semantics); the ADR states the rule so reviewers can name violations.

**Immediate consequence:** `table-controls` is **deleted** (registration + `app-shell/views/TableControls.tsx`, plus its now-unused imports). Table mutations remain reachable inline in the table widget and via `shared/commands/tableCommands`. Nothing is lost; the duplication is.

---

## 3. Interaction summary

Click → activate; hover → tooltip; right-click → ContextMenu (see §2.4); drag within strip → reorder; drag to group edge → split (new group, drop zone); drag onto another strip → merge; ContextMenu → open in main editor / pin–unpin; ribbon/palette/header-band open → activate + expand.

---

## 4. Deferred / roadmap

- **Phase 4 — Notes in the dock (stretch):** `dockOpenPath(path)` — a pinned _note_ dock tab (viewType `"markdown"` with path state) — Obsidian's "drag a note into the sidebar". Requires the lazy markdown leaf; only if no blocker surfaces.
- **Phase 5 — Fold docks into the ADR-025 layout tree** (separate ADR if it grows): Make `LayoutNode` express the full workspace (left split / root / right split as one tree, Obsidian's shape) so dock↔root drag and linked-view groups are one mechanism. The dock state model is deliberately isomorphic so this is a serialization swap, not a redesign.

---

## 5. Migration & cutover

`ViewDescriptor.section` removed everywhere (interface, `SideDock`, registrations) in one commit — no alias, no deprecation window. The `rightSidebarOpen` key stops being written; on first hydrate `docks.right.collapsed = previous value` if present, then the dock slice owns it. `SidebarSection` deleted with the stacked branch (only consumer: `SideDock` — verified by grep). No `packages/views` exports change beyond `section`; no Rust changes.

---

## 6. Testing

Reducer behavior/invariant tests (open/dedupe, close-with-neighbor, empty-group removal, reorder, split/merge, pin, defaults, hydrate drops unknown `viewType`, persistence round-trip, `rightSidebarOpen` migration); renderer tests for strip state + context menu affordances; required `bun run dev` visual check reported in commit; gates: lint + tsc + tests, zero-disables oxlint `no-raw-button-in-apps`.

## 7. Non-goals

- Plugin host (ADR-011 Phase 5) — the registry affordances are the plugin surface; no plugin runtime.
- Pop-out windows; linked-view _groups_ (`setGroup` parity) — deferred to Phase 5's tree union.
- Outlined "Outline" view itself — it becomes a five-line registration once the dock lands; the ADR only makes room for it.

## 8. Consequences

- **Positive:** dock chrome is generic — close/reorder/pin/auto-open come free for every registered view; adding a view stays one registration (ADR-011 unchanged); contextual tooling is expelled from the dock by rule (§2.6); the collapsed dock is hidden, not demanding (Obsidian parity).
- **Positive:** performance posture intact — no new IPC, one mounted view per group, keep-alive via CSS (no React remount churn), strips are O(tabs).
- **Negative:** `SideDock` grows during Phase 2 — the ≤200-line shell budget is met by delegating strip/menu to `packages/ui` primitives; keep the rewire in `features/tabs` store actions.
- **Negative:** pin is v1-semantic (selection freeze for note-tracking views only); general "pinned view ignores active note" is documented, not implemented for every view.
- **Risk:** drag in the pre-Electron webview (HTML5 drag events unreliable) — mitigated by the mandated pointer-based implementation (proven in kanban, ADR-042 §2.5 (Drag-and-drop: spike-gated @dnd-kit)).
- **Risk:** hydrate dropping unknown `viewType` silent-loss — acceptable (plugin unregistered); log a `console.warn` on drop for debuggability.

## 9. Sources

- Obsidian Help — Sidebar / Tabs / Workspace (retypeapp static mirror of `obsidian.md/help/sidebar`, `/tabs`, `/workspace`; originals are JS-rendered)
- Obsidian Developer Docs — Workspace (workspace-tree model, side-dock child constraint), `WorkspaceSidedock` (extends `WorkspaceSplit`; `collapsed`, `collapse()/expand()/toggle()`), `getRightLeaf`, `registerView` (raw markdown from `obsidianmd/obsidian-developer-docs`)
- Obsidian Forum #92093 — "Undock Mode for Sidebar sections" (dock-pinned
- `Pumatlarge/obsidian-right-sidebar-icons` — community plugin for a persistent right-sidebar icon rail; evaluated and deliberately NOT adopted (see §2.4 collapsed-state rationale)
- Trentopedia — "Understanding Side Panels in Obsidian" (default right stack: controls)
