# Entry architecture

- Status: accepted

The router loader is a pure data fetcher; entry plumbing no longer bounces through a five-component trampoline.

**Invariants:**
- `routes/index.tsx` awaits only critical `invoke<BootResult>("boot")`, calls `bootstrapSession(boot)`, and returns `{ boot, treePromise: defer(loadTreeSeed()) }`. No store-mutation import or procedural hydration lives in the route loader.
- `bootstrapSession` (`shared/session/bootstrapSession.ts`) is a standalone, unit-testable domain orchestrator that hydrates stores in guaranteed topological order: `initSettings` → `restoreTabWorkspace` → `initWorkspaceSnapshot` → `normalizePathsForVault` → `initFromSnapshot` + `initWorkspacePins`.
- The 25k-node tree seed streams through TanStack `defer` and React 19 `use(treePromise)` under a `<Suspense fallback={<FileTreeSkeleton />}>` around the file tree only. Frame 1 paints the shell (ribbon, header, empty panes, status bar) without waiting for tree decode (12–18 ms warm, 250–600 ms cold saved). The only skeleton allowed is the `FileTree` during a cold 25k-note walk; the workspace window, ribbon, tab strip, leaf header and editor pane render real content on frame 1 (see Boot pipeline).
- `Boot.tsx` is deleted; `Shell.tsx`'s outer and inner layers merge into `WorkspaceShell.tsx`; `BootProps`/`ShellProps`/`WorkspaceProps` are gone and components read `boot` via `Route.useLoaderData()`.
- Dynamic command imports (`editorCommands`, `tableCommands`, `devBenchmarks`) and modals (`QuickSwitcher`, `SearchModal`) are registered declaratively in `app-shell/deferred.ts` and fired on idle (`requestIdleCallback`) or preloaded with React 19 `preloadModule()` — no loose `useEffect`/`requestIdleCallback` `import()` calls in layout components. The boot contributions manifest lives in `app-shell/contributions.ts` with one `register*()` per module in explicit order; barrels stay pure.
- React 19 primitives are used where they buy latency: `use(Promise)` consumes the deferred seed with immediate un-suspend (no multi-pass empty-list flash); `useDeferredValue` keeps typing urgent in `CommandPalette`, `QuickSwitcher` and `SearchModal` while `fuzzyMatch`, highlighting and AST/preview work run on the deferred query; `useOptimistic` + `startTransition` in `useVaultTree` with `applyOptimisticAction` in `useWorkspace.renameNode` project renames on frame 0; `useActionState` encapsulates `CreateVaultDialog` form actions with pure validation in `features/vault/lib/vaultValidation.ts`.
- Host event listeners are untouched by this phase: `AppEventBridge` (the batch event hub) is a separate decision.

**Rejected — do not reintroduce:** a procedural route loader that imports and mutates six stores in eight imperative lines; awaiting tree seed in `Promise.all` before Frame 1; the `Boot → Shell → AppProvider → Workspace` trampoline and its prop types; a second React Context circumnavigating `AppProvider`; dynamic `import()` scattered through layout render paths; adding a route for any tab, panel, graph, settings, backlinks or canvas — navigation is state-driven and there is exactly one route (`/`).

**Non-goals:** host IPC event batching (phase 2), and removing the brief file-tree skeleton on a cold first launch (accepted). Boot pipeline internals — two-tier boot, `BootStage` generation, RCU `VaultSession`, early IPC and the entry graph's `@workspace/editor/pure` / `assertCleanEntryPreload` zero-leak gate — belong to the Boot pipeline ADR.
