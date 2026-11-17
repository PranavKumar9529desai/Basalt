# ADR-088: Push-Targeted Dataflow & Transactional Workspace Store — Decoupled State Slices, Micro-Selectors, & Eventual Redb Persistence

- **Status:** Accepted (2026-10-26)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, React 19 Compiler, Zustand State Engine, Redb Storage Subsystem, Concurrency Baseline

---

## Context and Problem Statement

Basalt's state management and dataflow model (`apps/desktop/src/renderer/shared/AppProvider.tsx`, `apps/desktop/src/renderer/shared/useWorkspace.ts`, and `apps/desktop/src/renderer/features/tabs/store/`) suffered from architectural broadcast anti-patterns that degraded UI responsiveness:

1. **Monolithic `AppContext` Cascade (`AppProvider.tsx:237-254`):**
   `useWorkspaceState` instantiated an un-memoized object literal combining vault `treeNodes`, `visibleNodes`, `activeNote`, `activeNoteTab`, `selection`, `mutations`, `openNote`, and `createNoteFromQuery`. Whenever a user switched tabs, focused an editor, or expanded a folder, `AppContext` distributed a new reference to **every view in the app shell**. This triggered unnecessary virtual DOM reconciliations across `FileExplorerView`, `BacklinksView`, `NoteProperties`, `Overlays`, and `WorkspaceLayout`.

2. **Global Tab Dictionary Contamination in `TabsBar` (`TabsBar.tsx:49-59`):**
   To prevent an infinite render loop caused by allocating new arrays in selectors, `TabsBar` selected `tabsRef: s.tabs` (the global dictionary of all open tabs across all panes). Whenever a user typed a character in CodeMirror that marked a tab dirty (`markTabDirty`), or switched a tab in Split 1, `s.tabs` was shallow-copied. This caused **every `TabsBar` in every split pane** across the workspace to re-render.

3. **Multi-Store Tearing Hazards:**
   An initial proposal suggested splitting `useTabsStore` into 3 independent Zustand stores (`useLayoutStore`, `useTabStore`, `useActiveLeafStore`). In React 19, asynchronous dispatches (e.g. from host IPC or wikilink clicks) across independent stores are not guaranteed to batch atomically. Under rapid tab closing, deleting a tab in `useTabStore` before `useLayoutStore` removed its ID caused fatal render crashes (`TypeError: Cannot read properties of undefined`).

4. **Multi-View Document State Desynchronization:**
   When Note A was opened in Split 1 (`tab:notes/a.md`) and Split 2 (`tab:notes/a.md#clone`), `setTabTitle` updated only the single tab ID. The sibling tab pill retained the stale title. Furthermore, applying remote CodeMirror transactions without rebasing undo changesets caused range exceptions (`RangeError: Position out of bounds`) when undoing edits across splits.

5. **Persistence Durability Boundary:**
   `WorkspaceDb` used `Durability::Eventual` to eliminate blocking `fsync` stalls on the host thread. However, writing `live` and `last_known_good` snapshots inside the same transaction left a window where an immediate OS power cut or hard kill on window close could roll back both tables simultaneously.

---

## Decision

We adopt a **Push-Targeted Event/Observer Dataflow Model** backed by a **Single Unified Normalized Workspace Store (`useWorkspaceStore`)** and **Two-Tier Redb Persistence**:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        DOMAIN STATE SLICES                             │
│                                                                        │
│   layout: { splits, panes }    tabs: Record<TabId, TabModel>           │
│   docs: Record<Path, DocMeta>  active: { activePaneId, activeTabId }   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼ (Atomic Batch)
┌────────────────────────────────────────────────────────────────────────┐
│                   TRANSACTIONAL MUTATOR (transact)                     │
│                                                                        │
│   transact((draft) => {                                                │
│     draft.panes[paneId].activeTabId = newTabId;                        │
│     draft.tabs[newTabId].lastAccessedAt = now();                       │
│     draft.active.activePaneId = paneId;                                │
│   }) ──► Single Zustand set() notification, zero intermediate tearing  │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
    ┌───────────────────────────────┼────────────────────────────────┐
    ▼                               ▼                                ▼
[ WorkspaceTabs(paneId) ]   [ TabPill(tabId) ]              [ DocTitle(path) ]
 Selects ONLY pane's         Selects ONLY tab's              Selects ONLY doc's
 tabIds & activeTabId        title, isDirty, isPinned        canonical title
```

### 1. Complete Elimination of Monolithic `AppContext`

`AppContext` is abolished. It is replaced by:

- **`WorkspaceNavigationContext`**: Houses strictly invariant action callbacks (`openNote`, `revealFolder`, `createNoteFromQuery`). These functions maintain permanent referential stability $\to$ **zero component re-renders**.
- Subsystem views (`FileExplorerView`, `BacklinksView`, `NoteProperties`) subscribe directly to their isolated feature stores (`useVaultTreeStore`, `useBacklinksStore`, `useActiveNoteStore`) using targeted equality selectors.

### 2. Unified Normalized Workspace Store with `transact()`

Instead of splitting state across independent stores, state is consolidated in `useWorkspaceStore` with relational slices:

- `layout`: Structural splits and panes.
- `tabs`: Flat per-tab metadata (`id`, `paneId`, `path`, `viewType`, `isPinned`, `isPreview`).
- `docs`: Canonical document authority (`isDirty`, `title`, `mtime`).
- `active`: Current logical focus (`activePaneId`, `activeTabId`, `activePath`).

All composite mutations execute through a transactional mutator:

```typescript
useWorkspaceStore.getState().transact((draft) => {
  // Atomic updates across layout, tabs, and active pointers
});
```

This guarantees that Zustand executes a single state transition, notifying all micro-selectors simultaneously without intermediate tearing or null pointer exceptions.

### 3. Targeted Micro-Selectors for Tab Bars and Leaves

Tab bars and pills subscribe only to their own direct data:

- `WorkspaceTabs`: Subscribes only to `s.layout.panes[paneId].tabIds` and `activeTabId`.
- `TabPill`: Subscribes only to `s.tabs[tabId]` and `s.docs[tab.path]`.
- **Typing Isolation:** When typing in Split 1 marks Note A dirty, only `docs[path].isDirty` updates. `TabPill(A)` re-renders. Tab B in Split 1 and all tabs in Split 2 remain completely untouched.

### 4. Canonical Document Authority & Multi-View Coordination

- Titles and dirty state are keyed by `CanonicalPath`, never by transient tab clone IDs.
- Renaming a note updates the single canonical `docs[path]` record, automatically reflecting across all open tabs viewing that document.
- Remote CodeMirror change transactions rebase the sibling controller's undo stack using `changeSet.map(remoteChanges)`, preventing out-of-bounds undo crashes.

### 5. Two-Tier Persistence Choke-point in Rust (`WorkspaceDb`)

- **Interactive Durability:** During continuous layout adjustments (tab switches, pane creation), snapshot writes use `Durability::Eventual`. Operations commit to OS page cache in $<15\ \mu\text{s}$, completely avoiding NVMe `fsync` stalls on the UI thread.
- **Shutdown Durability:** On window close (`WindowEvent::CloseRequested`) and app exit, the backend synchronously flushes the live workspace snapshot with `Durability::Immediate`, guaranteeing zero loss on power-off.

---

## Invariants

1. **Atomic State Transactions:** Multi-slice mutations (e.g. creating a tab, attaching it to a pane, and setting it active) must execute inside a single `transact()` block.
2. **Zero Context-Induced Shell Re-renders:** Navigation actions must never cause parent layout wrappers to re-render.
3. **Canonical Document Authority:** Document dirty state, title, and disk synchronization must be keyed exclusively by `CanonicalPath`. Clone tabs in multi-pane splits must share identical document authority.
4. **Crash-Safe Persistence Boundary:** Continuous operations use `Durability::Eventual`; application shutdown must synchronously flush with `Durability::Immediate`.

---

## Consequences

### Positive

- **Eliminated Global Cascades:** Switching a tab or typing a character re-renders only the targeted tab pill and editor header.
- **Tearing-Free State Transitions:** Composite actions update atomically without intermediate `undefined` crashes.
- **Robust Multi-Pane Editing:** Editing the same document in multiple splits keeps titles, dirty states, and undo stacks perfectly synchronized.
- **Sub-16ms Hot Paths:** Memory point updates resolve in nanoseconds; disk commits never block the IPC event loop.

### Negative / Tradeoffs

- Selectors must be written with explicit memoization or shallow comparators to prevent over-subscription.

## Amendment (ADR-107, 2026-11-16)

Vault-derived reads are not workspace-store state. Each family's owner store
receives batches from `AppEventBridge`; `useWorkspaceStore` keeps owning
layout, tabs, and document metadata.
