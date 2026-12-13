# ADR-0126: State-of-the-Art Workspace & Interior State Architecture

**Decision (TL;DR):** Split workspace and interior state into four strict tiers—Rust canonical engine (`WorkspaceDb` + Moka caches + Rust-sorted zero-I/O vault tree + Moka-backed async link queries + fused `open_note_bundle`), headless `DisposableStore`-backed `WorkspaceRuntime` (with app-lifetime theme sync and process-static `WorkbenchServices`/`pickerServices`), scoped per-leaf vanilla Zustand stores via static React Context DI (TkDodo pattern, unifying Graph onto `TabModel.viewState`), and outside-React 60fps engines—while renaming `WorkspaceShell`/`WorkspaceLayout` to `AppShell`/`Workspace` and deleting all shallow pass-through layers (`ws`, `useWorkspace`, `usePublishVaultUi`, `workspacePort`, `useGraphPersistedStatesStore`, dead `ThemeContext`).

- **Date:** 2026-12-06
- **Status:** accepted — Tier 2 superseded by [ADR-0139](0139-unified-imperative-workspace-and-app-hub.md) §2.6: `WorkspaceRuntime` and the mirror Zustand stores become one headless `App` hub with push-invalidation / pull-on-read. Tier 1 (Rust `WorkspaceDb` + Moka + sorted tree) stands; Tier 3 per-leaf stores and Tier 4 outside-React engines carry forward, with the 60 fps engines now owned by the imperative `Workspace` / `DragController`.
- **Cost claims:** yes
- **Verification archive:** docs/benchmarks/2026-12-06-adr-0126-25k/
- **Implementation spec:** [`docs/workspace-state-architecture-spec.md`](../../workspace-state-architecture-spec.md)
- **Supersedes / refines:** ADR-0077 (`WorkspaceShell` naming & shell-mounted persistence), ADR-0056 (`workspace_snapshot` + `file_view_state` single Rust/TS persistence seam)

---

## 1. Context & Verified Bottlenecks

An end-to-end audit of Basalt's 26 Zustand stores, 9 `useSyncExternalStore` module stores, 5 custom React Contexts, and Rust NAPI/redb/vault crates uncovered seven architectural and 25k-note performance bottlenecks:

1. **Shell Re-Render Funnel (`WorkspaceShell` & `WorkspaceLayout`)**:
   - `WorkspaceShell` calls `useWorkspacePersistence()`, subscribing to `persistVersion` and `dockPersistVersion`, re-rendering the root shell on every tab or dock mutation solely to fire a `useEffect`.
   - `WorkspaceLayout` subscribes at the root to `useVaultTree`, `useActiveNote` (inside `useWorkspace`), `useRecentsTracking`, `leftCollapsed`, and `bandEdgePaneIds`. Every tab switch or folder toggle re-renders `WorkspaceLayout`, recreates `useVaultController`, and fires `usePublishVaultUi`'s synchronous `useLayoutEffect` (`installVaultWorkspace`), causing a **second synchronous layout-phase re-render** of `FileExplorer`, `FileTreeContainer`, and `FileExplorerToolbar`.
2. **Shallow Pass-Throughs & Render-Time Global Mutation**:
   - `WorkspaceLayout` rebuilds a fresh `ws` object on every render and calls `installViewServices(viewServices)` / `installPickerServices(pickerServices)` synchronously during render.
   - `useShellPickerServices` wraps two stateless async functions in a React hook with empty `[]` dependencies. `assetUrlCache` (`Map`) leaks unbounded across vault switches.
3. **Vault Tree 4× Recomputation, Sort Divergence & Disk Walks on Miss**:
   - `useVaultTree()` runs in 4 simultaneously mounted components; only `WorkspaceLayout` passes `fileSortOrder`, while the other three default to `"name-asc"` (breaking Shift-click range selection).
   - Non-default `fileSortOrder` modes run O(N log N) `sortFlatTree` on up to 25k nodes on the JS main thread.
   - In Rust, any `CachedTree` miss runs `build_flat_tree` (`std::fs::read_dir` across the whole vault) under `session.vault.read()` on a `bulk_sync_ep!`.
4. **Persistence Races, Uncached `file_memento` & `set_vault` Bug**:
   - Three persistence triggers coexist; `useTemplatePickerStore` mixes modal UI with `recentTemplates` under an unguarded `.subscribe()`, triggering `harvestViewStates()` + `JSON.stringify(fullSnapshot)` on every keystroke.
   - `workspaceSnapshotWriter`'s `inFlight` piggyback can drop `Durability::Immediate` fsync and view states during quit flush; `harvestViewStates()` calls `setTabViewState()` which re-renders leaves; in-place tab navigation (`repointedTab`) and bulk closes lose `file_view_state`; `EditorController.persistCurrentViewState` bypasses persistence with raw `save_file_memento` RPCs.
   - `WorkspaceDb` lacks a Moka cache for `file_view_state`, runs `save_workspace_snapshot` as a blocking `sync_ep!` with recursive untyped `serde_json::Value` normalization, double-writes unvalidated `SNAPSHOT_RECOVERY_TABLE` rows, and never evicts/re-keys view states across file renames/moves/deletes/external watcher removals.
   - In `set_vault.rs`, `perform_set_vault` swaps `state.session` and cancels the prior session *before* `VaultDb::probe`, leaving a dead session if the target DB is `Busy`.
5. **Note-Open Latency Waterfall & Blocking Link Queries**:
   - `openNote` awaits `get_file_memento` *before* switching tabs, delaying UI activation by an async IPC roundtrip.
   - `get_backlinks` and `get_outgoing_links` are inline `sync_ep!` handlers that hold `vault.read()`, perform O(arena) / O(25k `link_keys`) scans, and run unbuffered `std::fs::read_to_string` disk reads bypassing `VaultSession.body_cache`.
6. **Singleton Collisions & Mixed Lifecycles**:
   - `useGraphControlsStore` is a global singleton and `useGraphPersistedStatesStore` is keyed by `tabPath` (`"view://graph"`), so two split Graph tabs clobber each other; `<Graph />` does not register with `viewStateRegistry`, losing camera + pending `RunOnceScheduler` edits on quit; `graph:animate` collides on `featureOwnerId("graph")`.
   - `TabModel` mixes persisted layout fields with 8 transient runtime fields (`isDirty`, `lastAccessedAt`, `docEpoch`, `line`, `subpath`, `focusOnOpen`, `renameOnOpen`, `isDeferred`).
   - `ThemeProvider` wraps the app in a dead, unexported `ThemeContext`.
7. **Layer Violation & Security Bug**:
   - `MERMAID_VAULT_TRUST_KEY` (`packages/editor/src/block-widgets/mermaid-widget.ts`) persists in `localStorage` with no `vaultId`, trusting Mermaid globally across all vaults.

---

## 2. Decision

### 2.1 Four-Tier State Model
1. **Tier 1 — Rust Canonical Engine (`WorkspaceDb`, `VaultSession`, `moka::sync::Cache`)**:
   - All performance-critical caching, sorting, link resolution, and ACID persistence live in Rust. Never build a secondary JS data cache above Rust Moka.
2. **Tier 2 — Headless Workbench Layer (`WorkspaceRuntime` + Zustand with `subscribeWithSelector`)**:
   - Pure TypeScript stores and one `DisposableStore`-backed session runtime. `AppShell` and `Workspace` subscribe to zero volatile fields.
3. **Tier 3 — Scoped Per-Leaf Interior State (TkDodo Pattern)**:
   - Multi-instance leaves (`Graph`, future multi-instance leaves) instantiate a vanilla Zustand `createStore` per mounted leaf injected via static React Context (zero Context re-renders, automatic teardown on unmount).
4. **Tier 4 — 60fps Ephemeral Engines (Outside React)**:
   - CodeMirror 6 `EditorState`, Graph simulation, Canvas pointer gestures, `useTabDnD`, and `useFileDrag` remain outside Zustand/React.

### 2.2 Architectural Seams
1. **Rust `WorkspaceDb` + Moka (`WORKSPACE_DB_VERSION = 6`) & Single `WorkspacePersistence` Module**:
   - Keep two redb tables behind `WorkspaceDb`: `SNAPSHOT_TABLE` (`workspace_snapshot`) and `FILE_VIEW_STATE_TABLE` (`file_view_state`, migrated from `file_memento`). Front `FILE_VIEW_STATE_TABLE` with a bounded `moka::sync::Cache<String, Arc<[u8]>>` (1,024 entries / 2 MB).
   - Serialize view-state writes + Moka updates under a single `parking_lot::Mutex<()>` and use `try_get_with` on reads to prevent out-of-order Moka/redb races.
   - Provide `save_workspace_state(snapshot, file_view_states[], immediate)` as an **`async_ep!` (`spawn_blocking`)** executing one atomic redb write transaction (with typed path normalization, no `serde_json::Value` double conversion, and validated or removed `SNAPSHOT_RECOVERY_TABLE`).
   - Wire `file_view_state` re-key/eviction into all 5 Rust lifecycle paths: `rename_note` (+ attachments), `rename_path` (folder prefix range), `move_paths` (folder prefix range), `finalize_delete_paths`, and external `watcher.rs` removals.
   - Collapse `WorkspacePersistence` + `workspaceSnapshotWriter` into one cache-free TS module using `subscribeWithSelector`, a monotonic dirty counter, `RunOnceScheduler`, and a single-flight commit loop that tracks `lastPersistedDurability` so `flush({ immediate: true })` always harvests and commits with `Durability::Immediate`.
   - Harvest `viewStateRegistry.harvest(tab.id)` inside `toWorkspaceSnapshot()` **without** mutating `useTabsStore`. Persist `file_view_state` on `repointedTab`, `appliedHistoryEntry`, `closeTab`, `closeOtherTabs`, `closeTabsToRight`, and quit/vault-switch flush. Remove direct `save_file_memento` calls from `EditorController`.
2. **Fused Note Open (`open_note_bundle`) & Moka-Backed Async Link Queries**:
   - Add `open_note_bundle(path)` returning `{ content, rev, viewState }` from `VaultSession.body_cache` + `WorkspaceDb.view_state_cache` in one IPC call. When `treeIndex.byPath.get(path)?.leafKind` is known, switch/repoint tabs synchronously in 0ms.
   - Add `(link_revision, path)` Moka caches in `VaultSession` for `get_backlinks` and `get_outgoing_links`, route file reads through `body_cache` before disk, and convert both to `async_ep!` (`spawn_blocking`) *before* replacing the two duplicated 64-entry JS LRU stores with one thin `createVaultPathQueryStore` (preserving `useOutgoingLinksStore.revision`).
3. **Rust-Sorted Zero-I/O Vault Tree & Headless Explorer State**:
   - Track empty directories in `Vault` so `get_vault_tree` uses zero-I/O `build_flat_tree_warm` instead of `std::fs::read_dir` under `vault.read()`.
   - Extend `bulk_sync_ep!` to accept typed args (`Option<FileSortOrder>`), defaulting `None` in Rust to `state.effective_setting("fileSortOrder")`, and key `CachedTree` by `(vault_path, VaultGraphRevision, FileSortOrder)` across `cache_loader`, `set_vault`, and `republish_tree_cache`.
   - Re-sort/refresh affected folders on `mtime` patches and `vault://indexing-complete` when sorted by `mtime-*`/`ctime-*`. Do **not** bump `graph_tree_revision` or rebuild `VaultTreeIndex` on sort-only changes. Delete `sortFlatTree` from TS (documenting/aligning collation parity).
   - Cache the single O(N) `visibleNodes` projection inside `useVaultTreeStore` along with explorer UI state (`selectedIds`, `cutIds`, `ghostNode`, `renamingNode`, `deleteConfirm`). Move `<FileTreeContextMenu />` into `<FileExplorerView />`, move cross-feature file ops to stateless `shared/actions/workspaceActions.ts`, and delete `useWorkspace`, `ws`, `usePublishVaultUi`, `workspacePort`, and `initialOpenFolders` prop threading.
4. **`WorkspaceRuntime`, Process-Static `WorkbenchServices`, and `AppShell`/`Workspace` Naming**:
   - `bootstrapSession` idempotently disposes any prior `WorkspaceRuntime` (covering `createNewVault`, `reindexVault`, and `import.meta.hot`) and starts a new runtime strictly when `boot.vault_path !== null`.
   - `switchVaultOrchestrated` flushes/pauses persistence pre-switch and never disposes the active runtime until `set_vault` succeeds. Fix `set_vault.rs` to run `VaultDb::probe` before `install_session_for_token`.
   - Install immutable `workbenchServices` and static `pickerServices` **once at module load** (reading `vaultPath` from a session store and clearing `assetUrlCache` on session change), so unit tests and failed vault switches never hit `"no view services installed"`.
   - Keep `theme`/`themeContrast` DOM sync as an app-lifetime subscription in `main.tsx` (so `VaultSplash` stays themed) and delete `ThemeProvider`/`ThemeContext`. Convert `usePluginBridge()` and shell commands into `WorkspaceRuntime` disposables.
   - Rename `WorkspaceShell.tsx` → `AppShell.tsx` and `WorkspaceLayout.tsx` → `Workspace.tsx`; move `leftCollapsed` to `Ribbon`/`SideDock`, move `bandEdgePaneIds` to `PaneTopBar`, drop `mountOverlays` state, narrow `FileExplorerToolbar` to `openFolders.size > 0`, and read `visibleNodes` lazily in `FileExplorerView`'s `Ctrl+C` handler.
5. **Unified Graph `TabModel.viewState`, `TabModel`/`tabRuntime` Split & Mermaid Trust Seam**:
   - Delete `useGraphPersistedStatesStore` and `ViewServices.{getGraphState,persistGraphState}`. Persist `GraphTabViewState` on `TabModel.viewState` via `viewStateRegistry.register(tab.id, ...)` with a scoped per-leaf vanilla `createStore` (`GraphLeafContext`). Pass `graph:open-local` root via initial `viewState`, and dispatch `graph:animate` through an active-leaf registry.
   - Split `useTabsStore` into persisted `tabs: Record<TabId, TabModel>` and ephemeral `tabRuntime: Record<TabId, TabRuntimeState>`, exposed to view consumers via a memoized `useProjectedTab(tabId)` selector and pruned through one unified `pruneTabRuntime` choke point across all tab-removal paths.
   - Inject `isMermaidTrusted` / `trustMermaidVault` into `packages/editor` via `WidgetHost` (`ui.host`), backed by a vault-scoped setting in `WorkspaceDb`'s `VAULT_SETTINGS_TABLE` (no `WorkbenchServices` import in `packages/editor`).

---

## 3. Consequences & Verification Targets

- **0 renders** of `AppShell` and `Workspace` on tab switch, folder toggle, or dock resize.
- **0ms** synchronous tab UI switch on known vault paths + single-IPC `open_note_bundle` reading both Rust Moka caches.
- **0ms** JS main-thread tree sorting at 25k notes across all `FileSortOrder` modes; zero `std::fs::read_dir` walks on `get_vault_tree` cache misses.
- **Sub-millisecond** warm `get_backlinks` / `get_outgoing_links` via Rust Moka + `body_cache` + `async_ep!`, without stalling the IPC thread.
- **Zero** multi-tab Graph collisions, zero quit-flush durability drops, and deterministic `DisposableStore` teardown across vault switches and HMR.
- Promotion from `proposed` to `accepted` requires a committed 25k-note benchmark archive under `docs/benchmarks/` verifying these targets.
