# Dataflow

- Status: accepted — workspace dataflow superseded by [ADR-0139](../ui-layout/0139-unified-imperative-workspace-and-app-hub.md) §2.6: `useWorkspaceStore`/`transact`, the `AppEventBridge`-fed owner stores and the store-selector model are replaced by the headless `App` hub (push invalidation, pull-on-read). The canonical-path document authority, the no-shell-rerender rule and the redb durability tiers carry forward.

Push-targeted event/observer dataflow over a single normalized transactional workspace store, with two-tier redb persistence. The monolithic `AppContext` is abolished: navigation callbacks (`openNote`, `revealFolder`, `createNoteFromQuery`) live in a referentially stable `WorkspaceNavigationContext`, and subsystem views subscribe directly to their own owner stores with targeted equality selectors. State is consolidated in `useWorkspaceStore` with relational slices — `layout` (splits/panes), `tabs` (flat per-tab metadata), `docs` (canonical document authority: `isDirty`, `title`, `mtime`), `active` (`activePaneId`, `activeTabId`, `activePath`). Composite mutations execute inside `transact((draft) => …)` as one Zustand set notification, so there is no intermediate tearing or null-pointer crash. Splitting into independent layout/tab/active stores is rejected: React 19 does not guarantee atomic batching across them, and rapid tab closes produced fatal render crashes.

Micro-selectors keep typing isolated: `WorkspaceTabs` reads only its pane's `tabIds` + `activeTabId`; `TabPill` reads only `s.tabs[tabId]` and `s.docs[tab.path]`. Marking a note dirty updates one `docs[path]` record — only that pill re-renders. Titles and dirty state are keyed by canonical path, never by clone tab ids, so renames and multi-pane views stay in sync; remote CodeMirror changes rebase sibling undo stacks via `changeSet.map(remoteChanges)`. Persistence in `WorkspaceDb` uses `Durability::Eventual` for interactive operations and a synchronous `Durability::Immediate` flush on window close/app exit.

**Invariants:**
1. Multi-slice mutations (create tab, attach to pane, set active) must execute in one `transact()` block.
2. Navigation actions must never re-render parent layout wrappers (zero context-induced shell re-renders).
3. Document dirty state, title and disk sync are keyed exclusively by canonical path; clone tabs share identical document authority.
4. Continuous operations use `Durability::Eventual`; shutdown must synchronously flush with `Durability::Immediate`.

Vault-derived reads are **not** workspace-store state: each family's owner store receives batches from `AppEventBridge`; `useWorkspaceStore` owns only layout, tabs and document metadata. Selectors need explicit memoization or shallow comparators to avoid over-subscription.
