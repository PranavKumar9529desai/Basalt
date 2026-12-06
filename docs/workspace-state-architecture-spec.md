# Workspace & Interior State Architecture — Implementation Spec (ADR-0126)

> Canonical decision record: [`docs/adr/ui-layout/0126-workspace-state-architecture.md`](./adr/ui-layout/0126-workspace-state-architecture.md)
> Status: Draft specification — ready for phase-by-phase execution on explicit user approval.

---

## 1. Architecture Overview & Invariants

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Tier 1: Rust Canonical Engine (crates/basalt-napi + crates/basalt-vault)     │
│  • WorkspaceDb (redb v6): SNAPSHOT_TABLE + FILE_VIEW_STATE_TABLE             │
│    + Moka view_state_cache (serialized under write mutex + try_get_with)     │
│  • VaultSession: Moka body_cache + Moka link_context_cache                   │
│  • Zero-I/O build_flat_tree_warm + CachedTree keyed by (vault, rev, sort)    │
│  • Fused open_note_bundle(path) -> { content, rev, viewState }               │
│  • Atomic async_ep! save_workspace_state(snapshot, file_view_states[], imm)  │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ IPC / generation-ordered events
┌────────────────────────────────────▼─────────────────────────────────────────┐
│ Tier 2: Headless Workbench Layer (shared/session + shared/services + Zustand)│
│  • App-lifetime: themeSync (main.tsx), process-static workbenchServices &    │
│    pickerServices (read vaultPath from session store)                        │
│  • Vault-lifetime: WorkspaceRuntime (one DisposableStore per vault session)  │
│    - WorkspacePersistence (cache-free, dirty counter, immediate-safe flush)  │
│    - Headless recents, editorContextSync, taskContext, pluginBridge,         │
│      shellCommands, fileSortOrder -> Rust get_vault_tree sync                │
│  • AppShell & Workspace: 0 volatile store subscriptions                      │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ tabId / leafId
┌────────────────────────────────────▼─────────────────────────────────────────┐
│ Tier 3: Scoped Per-Leaf Interior State (TkDodo Pattern)                      │
│  • Vanilla Zustand createStore per mounted leaf + static React Context DI    │
│  • Graph: GraphLeafContext + TabModel.viewState via viewStateRegistry        │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ imperative refs / listeners
┌────────────────────────────────────▼─────────────────────────────────────────┐
│ Tier 4: 60fps Ephemeral Engines (Outside React)                              │
│  • CM6 EditorState, Graph force sim, Canvas camera, useTabDnD, useFileDrag   │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Hard Invariants (Must Hold After Every Phase)
1. **No secondary JS data caches above Rust Moka** (`WorkspacePersistence`, `noteIO`, `createVaultPathQueryStore`).
2. **No render-time mutation of external stores** (`installViewServices` / `installPickerServices` installed once at module load).
3. **No legacy compatibility code**: every replaced file, export, hook, store, or CSS class is deleted in the same phase. Only persisted-data migration (`WORKSPACE_DB_VERSION` 5 → 6) is permitted.
4. **Strict layer direction** (`AGENTS.md` §4): `packages/` → `features/` → `shared/` → `app-shell/` → `routes/`. `packages/editor` never imports `shared/` or `@workspace/views`.
5. **No `Co-Authored-By` trailers**; bounded verification (`bun run lint`, `typecheck`, `lint:rust`, `test:bounded`) after every phase.

---

## 2. Phase 1: Rust `WorkspaceDb` + Moka, Headless `WorkspacePersistence` & `WorkspaceRuntime`

### 2.1 Rust Changes (`crates/basalt-napi` + `crates/basalt-types`)

1. **`WorkspaceDb` schema v6 & Moka (`crates/basalt-napi/src/core/workspace.rs`)**:
   - Bump `WORKSPACE_DB_VERSION` from `5` to `6`.
   - Rename `FILE_MEMENTO_TABLE` (`"file_memento"`) → `FILE_VIEW_STATE_TABLE` (`"file_view_state"`). In `initialize_schema()`, migrate any existing rows from `"file_memento"` into `"file_view_state"` and delete the old table.
   - Add to `WorkspaceDb`:
     ```rust
     pub struct WorkspaceDb {
         db: Arc<Database>,
         view_state_cache: moka::sync::Cache<String, Arc<[u8]>>,
         view_state_write_lock: Arc<parking_lot::Mutex<()>>,
     }
     ```
     - Cache config: `max_capacity(2 * 1024 * 1024)` (2 MB) with weigher `|k, v| (k.len() + v.len()).min(u32::MAX as usize) as u32` (or 1,024 entries + 2 MB cap).
   - **Concurrency invariant**: Every mutation to `FILE_VIEW_STATE_TABLE` (`save_file_view_state`, `save_workspace_state`, `rekey_file_view_state`, `rekey_file_view_state_prefix`, `delete_file_view_state`, `delete_file_view_state_prefix`) acquires `view_state_write_lock` across `{ write_txn.commit()?; update_or_invalidate_moka(); }`.
   - **Read path**: `get_file_view_state(&self, path: &str) -> Result<Option<Arc<[u8]>>, WorkspaceDbError>` uses `view_state_cache.try_get_with(key, || ...)` (caching only `Some(bytes)`, or sentinel/option if needed) so concurrent misses coalesce and never poison Moka with stale MVCC reads.
   - **Atomic write method**:
     ```rust
     pub fn save_workspace_state(
         &self,
         snapshot: &WorkspaceSnapshot,
         file_view_states: &[(String, Vec<u8>)],
         immediate: bool,
     ) -> Result<(), WorkspaceDbError>
     ```
     - Executes in **one** `redb` write transaction (`Durability::Immediate` if `immediate`, else `Durability::Eventual`).
     - Writes `SNAPSHOT_TABLE` (validating `prev` before promoting to `SNAPSHOT_RECOVERY_TABLE`, or dropping redundant unvalidated recovery copies — redb COW already provides crash atomicity).
     - Writes all `(path, bytes)` entries into `FILE_VIEW_STATE_TABLE` and updates `view_state_cache` under `view_state_write_lock`.
   - **5-path lifecycle eviction/re-keying**:
     - `rename_note` (`commands/notes/rename.rs`) + `rename_attachments_for_note` → `rekey_file_view_state(old_rel, new_rel)`.
     - `rename_path` (`commands/folders/rename.rs`) → single key for files; range-scan prefix `"{old_rel}/"` in `FILE_VIEW_STATE_TABLE` + Moka invalidation for folders (covers `.md`, `.canvas`, `.drawing`, `.base`, etc.).
     - `move_paths` (`commands/folders/move.rs`) → single key + folder-prefix range migration.
     - `finalize_delete_paths` (`commands/folders/mod.rs`) → single key + folder-prefix delete.
     - External watcher (`core/watcher.rs`) → pass `Arc<RwLock<Option<WorkspaceDb>>>` into `WatcherContext`; on `classified.removals` / `classified.asset_removals`, evict from Moka + `FILE_VIEW_STATE_TABLE`.

2. **Async IPC Endpoint & No Double JSON Conversion (`crates/basalt-napi/src/commands/workspace.rs`, `ipc/manifest.rs`)**:
   - Replace `sync_ep!("save_workspace_snapshot", ...)` and `sync_ep!("save_file_memento", ...)` with:
     - `async_ep!("save_workspace_state", SaveWorkspaceStateArgs, SuccessResult, ...)` running on `spawn_blocking`.
     - `async_ep!("save_file_view_state", SaveFileViewStateArgs, (), ...)` running on `spawn_blocking`.
     - `sync_ep!("get_file_view_state", PathArgs, Option<String>, ...)` (fast Moka hit; returns raw JSON string to avoid `JSON -> Value -> Vec<u8>` double serialization).
   - Normalize paths in typed `WorkspaceSnapshot` fields (or in TS before IPC), removing recursive untyped `serde_json::Value` tree walking in `commands/workspace.rs`.

3. **Fix `set_vault` Probe Ordering Bug (`crates/basalt-napi/src/commands/boot/set_vault.rs`)**:
   - Move `VaultDb::probe` (currently line 207) **before** `install_session_for_token` (currently line 155) so a `Busy` target DB returns `Err` without killing the active session's watcher or swapping in an unhydrated session.

### 2.2 Frontend Changes (`apps/desktop/src/renderer/`)

1. **Add `subscribeWithSelector` middleware** to `useTabsStore`, `useVaultTreeStore`, `useSettingsStore`, `useRecentsStore`, `useGraphPersistedStatesStore` (until deleted in Phase 4), and `useTemplateRecentsStore`.
2. **Split `useTemplatePickerStore` (`features/templates/store.ts`)**:
   - Keep transient modal UI (`isOpen`, `templates`, `query`, `selectedIndex`, `isLoading`, `error`) in `useTemplatePickerStore`.
   - Move `recentTemplates: string[]` into `useTemplateRecentsStore` (subscribed strictly to `s => s.recentTemplates`).
3. **Collapse `WorkspacePersistence` + `workspaceSnapshotWriter` (`shared/services/workspacePersistence.ts`)**:
   - One deep module owning:
     - Monotonic `dirtyRevision` counter incremented by `subscribeWithSelector` listeners (zero `JSON.stringify` diffing).
     - `pendingFileViewStates: Map<string, LeafViewState>` queued on tab navigation/close.
     - One `RunOnceScheduler` (debounce) + single-flight commit loop tracking `lastPersistedDurability: "eventual" | "immediate"`.
     - **Immediate-safe flush rule**: `flush({ immediate: true })` awaits any in-flight write, harvests all open leaves from `viewStateRegistry` into `pendingFileViewStates`, and if `dirtyRevision > lastPersistedRevision || pendingFileViewStates.size > 0 || lastPersistedDurability !== "immediate"`, performs one final `save_workspace_state(..., immediate: true)` commit.
     - **Zero store mutation during harvest**: `toWorkspaceSnapshot()` reads `viewStateRegistry.harvest(tab.id) ?? tab.viewState` directly without calling `useTabsStore.getState().setTabViewState(...)`.
   - **Every document-exit seam saves `file_view_state`**:
     - `repointedTab` (`features/tabs/lib/tabEntry.ts`) & `appliedHistoryEntry`
     - `closeTab`, `closeOtherTabs`, `closeTabsToRight` (`features/tabs/store/core/close.ts`)
     - Quit / vault-switch flush (`quitFlush.ts`, `vaultSwitch.ts`)
   - Remove direct `save_file_memento` RPC from `EditorController.persistCurrentViewState` (`features/editor/lib/controller/controller.ts`); call `workspacePersistence.schedule()` instead.
4. **Create `WorkspaceRuntime` (`shared/session/workspaceRuntime.ts`)**:
   - Singleton controller with `start(boot)` and `dispose()`, plus `import.meta.hot?.dispose(() => disposeWorkspaceRuntime())`.
   - `bootstrapSession(boot)` **idempotently disposes any prior runtime** (fixing `createNewVault` and `reindexVault` leaks), and starts a new `WorkspaceRuntime` strictly when `boot.vault_path !== null`.
   - `switchVaultOrchestrated` flushes and pauses persistence pre-switch, calls `queries.set_vault(...)`, and **only disposes the old runtime if `set_vault` succeeds** (or via `bootstrapSession` on `router.invalidate()`).
   - `WorkspaceRuntime`'s `DisposableStore` owns:
     - `workspacePersistence.installSubscriptions()`
     - Headless recents tracking (`useTabsStore.subscribe` on active tab path — deletes `useRecentsTracking`)
     - `startEditorContextSync()`
     - `setTaskContext()`
     - Headless plugin bridge (converted from `usePluginBridge()` — ensures plugins survive deleting `useShellCommands` in Phase 3)
5. **App-Lifetime Theme Sync (`main.tsx`) & Delete `ThemeProvider`/`ThemeContext`**:
   - Move `applyThemeAttributes`, `applyContrastLevel`, `localStorage.setItem("basalt.theme")`, and `.cm-editor` Mermaid/Math cache invalidation into a standalone `startThemeSync()` called once at app startup in `main.tsx` (so `VaultSplash` on `no_vault` stays themed).
   - Delete `app-shell/ThemeProvider.tsx` and `ThemeProvider.test.tsx` (replace with `themeSync.test.ts`).
6. **Quick High-Leverage Subscription Fixes**:
   - Memoize `useSections()` / `useEnabledSections()` in `features/settings/lib/registry.ts`.
   - Replace whole-store hook reads in `SettingsNav.tsx:38` and `KanbanView.tsx:33` with granular selectors.
   - Memoize `CommunityPluginProvider` context value.

### 2.3 Phase 1 Deletions & Verification
- **Delete**: `shared/hooks/workspacePersistence.ts`, `shared/services/workspaceSnapshotWriter.ts` (merged), `app-shell/ThemeProvider.tsx`, `useRecentsTracking` hook, `save_file_memento` / `get_file_memento` endpoints (regenerated platform types).
- **Verify**: `bun run lint:rust`, `bun run lint`, `cd apps/desktop && bun run typecheck`, `bun run test:bounded -- apps/desktop/src/renderer/shared/services/workspacePersistence.test.ts apps/desktop/src/renderer/shared/session/bootstrapSession.test.ts apps/desktop/src/renderer/shared/session/vaultSwitch.test.ts apps/desktop/src/renderer/features/templates/store.test.ts`.

---

## 3. Phase 2: Rust-Sorted Zero-I/O Vault Tree, Fused Note Open & Delete `ws` / `workspacePort`

### 3.1 Rust Changes (`crates/basalt-napi` + `crates/basalt-vault`)

1. **Zero-I/O `get_vault_tree(sort_order)`**:
   - Track indexed empty directories inside `Vault` (populated on initial scan + updated on watcher `mkdir`/`rmdir`) so `get_vault_tree` calls zero-I/O `build_flat_tree_warm` instead of `build_flat_tree`'s `std::fs::read_dir` walk under `vault.read()`. Drop `vault.read()` before binary encoding.
   - Extend `bulk_sync_ep!` macro (`ipc/contract.rs`, `ipc/manifest.rs`) to accept typed args (`GetVaultTreeArgs { sort_order: Option<FileSortOrder> }`) and regenerate `packages/platform/src/generated/*`.
   - Default `sort_order: None` in Rust to `state.effective_setting("fileSortOrder")` so `earlyIpc.ts` hits the exact sorted cache on cold boot with zero double-fetch.
   - Key `CachedTree` (`core/app_state.rs`) by `(vault_path, VaultGraphRevision, FileSortOrder)` across `cache_loader.rs`, `set_vault.rs`, and `republish_tree_cache`.
   - Support all 6 `FileSortOrder` modes (`name-asc`, `name-desc`, `mtime-desc`, `mtime-asc`, `ctime-desc`, `ctime-asc`) in Rust `tree/build.rs`. Document/handle collation parity for non-ASCII names (e.g., Unicode case folding or explicit documented comparator).
   - **Do NOT bump `session.bump_graph_tree_revision()`** when `get_vault_tree` rebuilds for a `sort_order` change (only structural vault changes bump `graph_tree_revision`), preserving `VaultSession.graph_snapshot_cache`.
2. **Fused `open_note_bundle(path)` Endpoint**:
   - Add `open_note_bundle(path)` returning `{ content, rev, viewState }` in a single IPC call, reading `VaultSession.body_cache` (Moka) and `WorkspaceDb.view_state_cache` (Moka) together.

### 3.2 Frontend Changes

1. **Deepen `useVaultTreeStore` (`features/vault/store/index.ts`)**:
   - Store `sortOrder: FileSortOrder` and cached `visibleNodes: FlatTreeNode[]` (recomputed once via `filterVisibleTreeNodes` when `treeNodes` or `openFolders` changes).
   - Add `setSortedTreeNodes(nodes, sortOrder)` which updates `treeNodes` and `visibleNodes` **without rebuilding `VaultTreeIndex`** (preserving `treeIndex` identity so `onVaultTreeChanged` does not invalidate DQL/task block widgets across open editors!).
   - When `sortOrder` is `mtime-*` or `ctime-*`:
     - On `applyVaultChanges` metadata-only `mtime` patches, trigger a coalesced tree refresh (or re-order the affected folder slice) instead of leaving rows out of order.
     - On `vault://indexing-complete`, refresh the tree once if `sortOrder` is `mtime-*`/`ctime-*` (since `fast_scan_flat_tree` emits `mtime: None` on cold boot).
   - Move explorer UI state (`selectedIds`, `cutIds`, `ghostNode`, `renamingNode`, `deleteConfirm`) into `useVaultTreeStore` (or `features/vault/store/explorer.ts`) so global commands (`Cmd+N`, `app:delete-file`, `<ConfirmDialog />` in `<Overlays />`, `revealFolder`) work even when `<FileExplorerView />` is closed/unmounted.
2. **Stateless `workspaceActions.ts` & Synchronous 0ms Tab Switch**:
   - Consolidate cross-feature file operations (`openNote`, `createUntitledLeaf`, `createNoteFromQuery`, `renameEntry`, `moveEntries`, `requestDeleteEntries`, `confirmDeleteEntries`, `revealFolder`) as pure stateless functions in `shared/actions/workspaceActions.ts` reading Zustand `.getState()` on demand.
   - In `openNote(path, opts)`: when `treeIndex.byPath.get(path)?.leafKind` is known, activate/repoint the tab **synchronously in 0ms** without awaiting `get_file_view_state`; the mounted `EditorController` consumes `open_note_bundle(path)`.
3. **Move `<FileTreeContextMenu />` into `<FileExplorerView />`** and update `FileExplorerToolbar` (`s => s.openFolders.size > 0`) and `FileExplorerView` (`Ctrl+C` reads `useVaultTreeStore.getState().visibleNodes` lazily).
4. **Wire `fileSortOrder` subscription** into `WorkspaceRuntime` (on setting change, call `bulk.get_vault_tree({ sortOrder })` → `setSortedTreeNodes`).

### 3.3 Phase 2 Deletions & Verification
- **Delete**: `features/vault/lib/sortTree.ts`, `shared/hooks/useWorkspace.ts`, `ws` bag, `usePublishVaultUi`, `features/vault/lib/workspacePort.ts`, `initialOpenFolders` prop threading.
- **Verify**: `bun run lint:rust`, `bun run lint`, `typecheck`, `features/vault/store.test.ts`, `useVaultTree.test.ts`, `workspaceActions.test.ts`, `workspaceChrome.test.tsx`.

---

## 4. Phase 3: Process-Static `WorkbenchServices`, `AppShell` & `Workspace` Rename

### 4.1 Frontend Changes

1. **Process-Static `WorkbenchServices` & `PickerServices`**:
   - Create `shared/session/workbenchServices.ts` exporting one immutable `workbenchServices: ViewServices` object and one static `pickerServices: PickerServices` object, installed **once at module load** (`installViewServices(workbenchServices); installPickerServices(pickerServices);`).
   - Store `vaultPath: string | null` in a tiny `useSessionStore` updated by `bootstrapSession` (and clear/bound `assetUrlCache` `Map` on session change).
   - `onEditorSettingsChanged` uses `useSettingsStore.subscribe` with a shallow equality check over only the 8 editor setting keys.
   - Because services are process-static, unit tests mounting `<Workspace />` / `<EditorView />` / `<Graph />` directly and failed vault switches never throw `"no view services installed"`.
2. **Move Shell Commands into `WorkspaceRuntime`**:
   - Replace `useShellCommands(ws)` with a `registerShellCommands(): IDisposable` function registered in `WorkspaceRuntime`'s `DisposableStore`, calling stateless `shared/actions/workspaceActions.ts` functions.
3. **Rename & Zero-Subscription `AppShell` / `Workspace`**:
   - Rename `app-shell/WorkspaceShell.tsx` → `app-shell/AppShell.tsx` (splash vs. active `<Workspace key={boot.vault_path} />`, `<VaultTransitionOverlay />`, `runBootContributions`, TTI marks; **0 store subscriptions**).
   - Rename `app-shell/WorkspaceLayout.tsx` → `app-shell/Workspace.tsx` (pure declarative `WorkspaceFrame`: `Ribbon`, left/right `SideDock`, `PaneRenderer`, `StatusBar`, `Overlays`, `TagColorStyles`; **0 volatile subscriptions**).
   - Move `leftCollapsed` / `dockSetCollapsed` into `Ribbon` / `SideDock`.
   - Move `bandEdgePaneIds` into `PaneTopBar` (so pane splits don't recreate `renderView` and re-render memoized `PaneRenderer` subtrees).
   - Remove `mountOverlays` `useState` double-render in `Workspace`.
   - Update `routes/index.tsx`, `app-shell/index.ts`, and tests.

### 4.2 Phase 3 Deletions & Verification
- **Delete**: `shared/hooks/useViewServices.ts`, `shared/hooks/useShellPickerServices.ts`, `shared/hooks/useShellCommands.ts`, `WorkspaceShell.tsx`, `WorkspaceLayout.tsx`.
- **Verify**: `bun run lint`, `typecheck`, `AppShell.test.tsx`, `workspaceChrome.test.tsx`, plus live `agent:dev` + `agent:profile` behavioral probe verifying **0** `AppShell` / `Workspace` renders on tab switch and folder toggle.

---

## 5. Phase 4: Scoped Per-Leaf Graph Store (`TabModel.viewState`) & `TabModel`/`tabRuntime` Split

### 5.1 Graph Per-Leaf Store & Unified `viewState` (`features/graph/` + `features/tabs/`)

1. **Delete `useGraphPersistedStatesStore` and `WorkspaceSnapshot.graphStates`**:
   - Add `GraphTabViewState` (`type: "graph"`, filter/display/physics controls + camera `{ x, y, k }` + `local` + `localRoot`) to `LeafViewState` (`features/tabs/types.ts`).
   - Optionally keep a single `defaultGraphState` on `WorkspaceSnapshot` to seed newly opened Graph tabs.
   - Delete `getGraphState` / `persistGraphState` from `ViewServices` (`packages/views`).
2. **TkDodo Per-Leaf Store (`features/graph/store/graphLeafStore.ts`)**:
   - Create `createGraphLeafStore(initialState: GraphTabViewState)` using `createStore` from `zustand/vanilla`.
   - Provide the store instance via static `GraphLeafContext` (`useRef` in `<Graph />`, zero Context re-renders).
   - Register each `<Graph />` leaf in `viewStateRegistry.register(tab.id, () => ({ ...store.getState().toViewState(), camera: viewRef.current }))` so quit/vault-switch `harvestAll()` captures camera + controls automatically.
   - Schedule workspace saves via `RunOnceScheduler` attached to the leaf's `DisposableStore` when controls change.
3. **Fix `graph:open-local` & `graph:animate`**:
   - `graph:open-local` calls `openView("graph", { viewState: { type: "graph", local: true, localRoot: path }, mode: "new-tab" })` (no global `pendingLocalRoot` singleton, never clobbers an open Global Graph tab).
   - Register `graph:animate` once globally in `workspaceCommands.ts`, dispatching to the active pane's Graph leaf via a tiny `graphLeafRegistry` (`Map<TabId, GraphLeafHandle>`, matching `editorControllerRegistry`).

### 5.2 `TabModel` vs. `tabRuntime` Split (`features/tabs/`)

1. **State Shape**:
   - `tabs: Record<TabId, TabModel>` — strictly persisted fields (`id`, `path`, `title`, `viewType`, `viewMode`, `isPinned`, `createdAt`, `history`, `historyIndex`, `viewState`).
   - `tabRuntime: Record<TabId, TabRuntimeState>` — strictly ephemeral fields (`isDirty`, `lastAccessedAt`, `docEpoch`, `line`, `subpath`, `focusOnOpen`, `renameOnOpen`, `isDeferred`).
2. **Unified Pruning Choke Point**:
   - Add `pruneTabRuntime(state, activeTabIds)` invoked from **every** tab-removal/reset path: `closeTab`, `closeOtherTabs`, `closeTabsToRight`, orphan drops in `navigateActiveTab` / `openView`, `hydrateFromWorkspaceSnapshot`, and `reset`.
3. **Memoized Projection Selector (`useProjectedTab(tabId)`)**:
   - `LeafPane` uses `useProjectedTab(tabId)` merging `{ ...tab, ...runtime }` (referentially stable unless either slice changes) so `ViewTabInfo`, `DeferredView`, `EditorView`, `EditorController`, `BasesView`, `LeafHeaderTitle`, `TabStrip`, `StackedTabsContainer`, `StackedTabSpine`, `pruneMissingTabs`, and agent tools (`shared/agent/tools/workspace.ts`) all work with zero missed runtime fields.
   - `toWorkspaceSnapshot()` reads `state.tabs` directly with harvested `viewState` and zero transient-field stripping.

### 5.3 Phase 4 Deletions & Verification
- **Delete**: `useGraphControlsStore` global singleton, `useGraphPersistedStatesStore`, `features/graph/lib/persistedState.ts`, `ViewServices.{getGraphState,persistGraphState}`, manual transient stripping in `features/tabs/store/persistence.ts`.
- **Verify**: `bun run lint`, `typecheck`, `features/tabs/store/core.test.ts`, `LeafHeaderTitle.test.tsx`, `InlineTitle.test.tsx`, graph tests (including two split Graph tabs with independent state + quit-flush camera persistence).

---

## 6. Phase 5: Rust Moka Link Queries, `createVaultPathQueryStore`, Mermaid Trust & Benchmarks

### 6.1 Rust Moka Link Caches (`crates/basalt-napi` + `crates/basalt-vault`)

1. **Fix `get_backlinks` & `get_outgoing_links` Hot Paths**:
   - Pass a body-reader closure backed by `VaultSession.body_cache` (Moka) into `basalt_vault::links` before falling back to `std::fs::read_to_string`.
   - Add `(link_revision: u64, path: String)`-keyed `moka::sync::Cache`s on `VaultSession` for `backlinks_cache` and `outgoing_links_cache` (bounded, e.g., 256 entries each).
   - Convert `get_backlinks` and `get_outgoing_links` from `sync_ep!` to `async_ep!` (`spawn_blocking`) so cold disk reads never stall the IPC thread or hold `vault.read()` across file I/O.
2. **Consolidate Frontend Link Stores**:
   - Only *after* the Rust Moka + `async_ep!` work above lands, replace the duplicated 64-entry JS LRU boilerplate in `features/backlinks/store.ts` and `features/outgoing-links/store.ts` with one thin `createVaultPathQueryStore<T>` (`SingleFlight` + `vault:changed` invalidation, preserving `useOutgoingLinksStore.revision` for unlinked-mention refreshes).

### 6.2 Mermaid Vault Trust & Remaining Cleanup

1. **Fix `MERMAID_VAULT_TRUST_KEY` Layer Violation & Cross-Vault Security Bug**:
   - Extend `WidgetHost` (`packages/editor`) with `isMermaidTrusted: () => boolean` and `trustMermaidVault: () => void`.
   - Wire both in `apps/desktop` (`features/editor` / `workbenchServices`) to a vault-scoped setting `mermaidVaultTrust` stored in `WorkspaceDb`'s `VAULT_SETTINGS_TABLE`.
   - Remove `localStorage` usage from `packages/editor/src/block-widgets/mermaid-widget.ts`.
2. **Document Remaining Disposable Caches & Update `CONVENTIONS.md`**:
   - Explicitly document `basalt.theme` (`index.html`) and `graph/layoutCache.ts` as disposable caches; document TkDodo per-leaf `createStore` + static Context DI in `CONVENTIONS.md` §3.
3. **25k-Note Benchmark Archive & ADR Promotion**:
   - Run the 25k-note benchmark suite (`VITE_BENCH=1` / `docs/benchmarks/`), commit the verification archive, and promote `ADR-0126` from `proposed` to `accepted`.

### 6.3 Phase 5 Verification
- **Verify**: `bun run lint:rust`, `bun run lint`, `typecheck`, `features/backlinks/store.test.ts`, `features/outgoing-links/store.test.ts`, mermaid widget tests, and 25k-note benchmark evidence archive.
