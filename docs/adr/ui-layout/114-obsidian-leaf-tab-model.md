# ADR-114: Obsidian Leaf Model for Tabs

**Decision (TL;DR):** Delete preview tabs. A tab is durable the moment it exists; plain opens replace the active unpinned tab, Mod opens a new tab, Mod+Alt splits. `isPinned` only excludes a tab from in-place navigation.

**Status:** Accepted (2026-11-18)
**Supersedes:** ADR-018 preview/pin clauses, ADR-025 `previewTabId`
**Related:** ADR-018 (identity, ordering), ADR-025 (layout tree), ADR-087 (workspace containment), ADR-088 (store slices)

## Context

Basalt ran VS Code preview-tab semantics with an Obsidian pin badge on top:

- a tree single-click replaced one preview tab; a double-click within 320 ms
  pinned it, so keeping a tab required the pin glyph;
- `tabClickOpenBehavior` chose between "vscode" and pinned/preview, with no UI;
- wiki links opened previews; Mod-click opened a split;
- `previewTabId`, `isPreview`, and `linkedGroup` were persisted even though
  linked groups were never synchronized.

Obsidian has no preview eviction. Every tab is durable; `pinned` only means
"do not navigate over me". The recovered bundle proves the resolution rules:

- `getUnpinnedLeaf()` returns the active leaf while `!pinned`, else the most
  recently active visible leaf whose active tab is not pinned
  (`entry.js:178066`);
- `getLeaf("tab")` creates a leaf after the most recently active tab and
  reuses an empty leaf (`entry.js:178092-178104`);
- `Keymap.isModEvent` maps middle-click/Mod to `"tab"` and Mod+Alt to
  `"split"` (`entry.js:69425`);
- the file explorer calls `getLeaf(isModEvent(e)).openFile(file)`
  (`entry.js:95513`), and new notes force a tab (`entry.js:96118`);
- the empty view is a real view titled "New tab" with create/go-to/close
  actions (`entry.js:91218`).

## Decision

### One durable tab model

`TabModel` loses `isPreview`; `TabGroup` loses `previewTabId`; `linkedGroup`
is deleted rather than persisted unsynchronized. `isPinned` keeps its name but
now carries Obsidian's meaning: skip this tab when choosing an in-place target.

### Leaf modes at the UI boundary

`LeafMode = "current" | "tab" | "split"` is resolved from the event by
`leafModeForEvent` in `@workspace/utils`:

| Gesture | Mode |
|---|---|
| plain click/key | `current` (caller default) |
| middle-click, Mod-click | `tab` |
| Mod+Alt-click | `split` |

macOS Ctrl-click is the context-menu gesture and resolves to none. Each
surface maps the gesture where it owns the DOM: file tree, wiki links
(live-preview and reading), block-widget links, hover popover, search modal,
quick switcher. The store never sees a DOM event; it receives only `mode`.

### Store verbs

- `openTab(input, {activate})` — durable tab, inserted after the group's
  active tab, reusing the active empty placeholder (Obsidian's
  `createLeafInTabGroup`). Duplicates are legal; there is no global path dedupe.
- `navigateActiveTab(input)` — Obsidian's `getUnpinnedLeaf`: an existing tab
  for the same path is activated wherever it lives (the ADR-018 invariant);
  otherwise replace the active unpinned tab, else the most recently active
  unpinned leaf. Repoint is one synchronous `set()` and pushes a history entry.
- `openInNewPane(input)` — split the active leaf with a fresh empty pane and
  open the target there. Never a clone; cloning stays in `splitActivePane`.
- `newEmptyTab(paneId?)` — the "+" / Mod+T action: a real `empty` view at
  `view://empty`, reused when the group already shows one.

`repointedTab` is the single repoint path for `navigateActiveTab`;
`appliedHistoryEntry` serves back/forward. Both capture the outgoing
document's view state into its history entry, reset transient
line/subpath/rename flags, mint `docEpoch` only on a path change, and cap
history at 20 entries.

### Lifecycle

- Closing a pane's last tab removes the pane; closing the only pane's last tab
  replaces it with the empty placeholder, so a workspace always has a tab.
- `closeOtherTabs`/`closeTabsToRight` skip pinned tabs.
- `Mod+W` on a pinned tab unpins it; a second press closes.
- Pinned tabs hide the close button; middle-click still closes.
- The tab strip hides no chrome behind a preview flag: pin glyph only when
  pinned, close otherwise.

### Persistence v3

`TabsWorkspaceSnapshot` becomes v3: no `isPreview`, no `previewTabId`, no
`linkedGroup`; `isPinned`, history (with per-entry view state), and `viewState`
remain. v2 is read only to migrate (fields dropped); v1 keeps its existing
pane wrapper. Hydration fills every tab-less leaf with an empty placeholder
and marks non-active tabs deferred. Top-level `WorkspaceSnapshot.version`
stays 1; only `tabs.version` changes.

### Delete at the same time

`tabClickOpenBehavior` setting, the 320 ms double-click heuristic,
`openInPreview`/`openPinned`, `ViewServices.openPinned`, `linkedGroup`,
`setLinkedGroup`, `previewTabId`/`isPreview` from types and fixtures, the dead
`onPinToggle` prop chain, and the unused `workspaceService` port.

## Consequences

- One open model, one routing decision point (`openNote`), one repoint path.
- Keeping a tab no longer requires pinning; pin only protects navigation.
- Duplicate notes across tabs are legal for explicit `tab`/`split` opens;
  `current` activates the note wherever it is already open.
- Snapshot v2 is one-way migrated; no compatibility shim remains.
- `lastAccessedAt` is session-only: refreshed on activation and pane focus (at
  most once per second), reset on hydrate, and never serialized.
