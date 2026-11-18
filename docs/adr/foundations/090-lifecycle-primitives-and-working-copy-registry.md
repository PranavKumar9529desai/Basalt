# ADR-090: Architecture Primitives, Lifecycle Disposables, & Working Copy Flush Barrier

- **Status:** Accepted (2026-10-29)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, VS Code Lifecycle (`lifecycle.ts` / `async.ts`), HeadlessUI Disposables, React 18+ Concurrent Teardown, Obsidian Vault Adapter

---

## Context and Problem Statement

As Basalt expanded across 15 feature domains, several subtle structural weaknesses, concurrency hazards, and resource management traps emerged across frontend components and background services:

1. **The Non-Markdown Data-Loss Bug (`quitFlush.ts` and `vaultSwitch.ts`):**
   `quitFlush.ts` (handling `app://request-close` on window close or `Cmd+Q`) and `vaultSwitch.ts` (handling `switchVaultOrchestrated`) only flushed `editorControllerRegistry` (Markdown). Non-markdown document leaves (**Canvas**, **Drawing**, **Kanban**, **Calendar**) use debounced persistence windows (400–500ms). When a user edited a Canvas card, sketched in Drawing, or dragged a Kanban task and closed the window or switched vaults within 500ms, the process terminated or swapped session pointers before the in-memory changes were persisted, **silently corrupting or permanently losing the user's edits**.

2. **Host IPC unlisten boilerplate & async race trap:**
   The pre-Electron host's `listen<T>()` returned `Promise<UnlistenFn>`. Managing asynchronous unlisteners required verbose boilerplate across hooks:
   ```ts
   let cancelled = false;
   let unlistenFn: (() => void) | null = null;
   listen("event", cb).then((unlisten) => {
     if (cancelled) unlisten();
     else unlistenFn = unlisten;
   });
   return () => { cancelled = true; unlistenFn?.(); };
   ```
   In `usePluginBridge.tsx`, 11 separate listeners hand-rolled this tracking. Naive implementations calling `unlisten()` directly on the returned Promise failed silently and leaked IPC event channels forever.

3. **Event Delivery Fragility & Cascade Aborts:**
   At least 7 modules (`dragState.ts`, `file-dnd/state.ts`, `pinned.ts`, `view-registry.ts`, `benchState.ts`, `registry.ts`, `pasteAsPicker.ts`) maintained ad-hoc `new Set<() => void>()` listener collections. Iterating via raw `for (const l of listeners) l()` lacked exception isolation: if any single subscriber threw an exception, all subsequent subscribers were aborted. In tab dragging, this left the entire workspace frozen in an unclickable ghost-drag state. Mutating the set during iteration also risked re-entrancy cascades.

4. **The Void-Returning Registry Gap:**
   `commandService.register()`, `viewRegistry.register()`, and `keybindingService.registerAction()` all returned `void`. Callers were forced to maintain parallel `useRef<Set<string>>` tracking structures and write manual set-diffing loops to unregister items during teardown.

5. **Unbounded Persistence Queuing:**
   `workspacePersistence.ts` chained snapshot saves on promise tails (`inFlightSave = inFlightSave.then(...)`) without collapsing intermediate saves. Rapid sash dragging or folder toggles stacked up an unbounded queue of serialized disk writes instead of dropping stale intermediate states.

6. **Un-Cancelled Binary Graph Deserialization:**
   In Graph `loader.ts`, `invoke<ArrayBuffer>("get_graph")` lacked cancellation guards on unmount. Rapidly switching away from the Graph view still deserialized multi-megabyte binary graph payloads into a destroyed engine, wasting CPU and leaking memory.

7. **Package Responsibility Conflation (`packages/ui`):**
   Pure path utilities, concurrency primitives, and math/formatting were lumped into `@workspace/ui`, coupling pure TypeScript algorithms to Base UI, Radix, Tailwind, and React rendering libraries.

---

## Decision

We adopt a **Dedicated Core Utilities Architecture (`@workspace/utils`)** paired with **Lifecycle-Managed Resource Disposables and a Universal Working Copy Flush Barrier**:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        packages/utils (Core)                           │
│  Zero-dependency, pure algorithmic, lifecycle, & concurrency package   │
│                                                                        │
│  ┌───────────────────────┐         ┌──────────────────────────────┐    │
│  │    DisposableStore    │         │          Emitter<T>          │    │
│  │ - Sync & IDisposable  │         │ - FIFO delivery              │    │
│  │ - Promise<UnlistenFn> │         │ - Exception isolation        │    │
│  │ - StrictMode draining │         │ - Mutation-safe iteration    │    │
│  └───────────────────────┘         │ - Returns IDisposable        │    │
│                                    └──────────────────────────────┘    │
│  ┌───────────────────────┐         ┌──────────────────────────────┐    │
│  │   RunOnceScheduler    │         │       SingleFlight<T>        │    │
│  │ - Implements IDispose │         │ - Idempotent query dedup     │    │
│  │ - Cross-env timer     │         │ - Safe eviction on settle    │    │
│  └───────────────────────┘         └──────────────────────────────┘    │
│  ┌───────────────────────┐         ┌──────────────────────────────┐    │
│  │       Throttler       │         │   CancellationTokenSource    │    │
│  │ - Bounded queue (1+1) │         │ - AbortController backed     │    │
│  │ - Drops stale tasks   │         │ - Cooperative async abort    │    │
│  └───────────────────────┘         └──────────────────────────────┘    │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ imported by
┌───────────────────────────────────▼────────────────────────────────────┐
│                        packages/views (Core)                           │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────────┐    │
│  │                      WorkingCopyRegistry                       │    │
│  │ - Tracks open Markdown, Canvas, Kanban, Drawing, Calendar      │    │
│  │ - isDirty(path?): boolean                                      │    │
│  │ - flushAllDirty(): Concurrent Promise.allSettled barrier       │    │
│  └────────────────────────────────────────────────────────────────┘    │
└────────────────────────────────────────────────────────────────────────┘
```

### 1. Dedicated `@workspace/utils` Package
All pure algorithmic, path manipulation, lifecycle, and concurrency primitives are extracted into `packages/utils/`.
- `@workspace/ui` re-exports `@workspace/utils` for zero-breakage backwards compatibility while remaining strictly focused on component styling and presentation.
- Core modules: `paths.ts`, `format.ts`, `disposable.ts`, `event.ts`, `scheduler.ts`, `singleFlight.ts`, `throttler.ts`, `cancellation.ts`.

### 2. Universal `WorkingCopyRegistry` & Atomic Flush Barrier
`WorkingCopyRegistry` (located in `@workspace/views`) provides a centralized authority for all open document surfaces (`id: string`, `path: string`, `isDirty: () => boolean`, `flush: () => Promise<void>`).
- Non-markdown documents (`useDebouncedDocument.ts`) register on mount and unregister on unmount.
- Both `quitFlush.ts` (`flushBeforeQuit`) and `vaultSwitch.ts` (`switchVaultOrchestrated`) concurrently await both registries:
  ```ts
  await Promise.all([
    editorControllerRegistry.flushAllDirty(),
    workingCopyRegistry.flushAllDirty(),
  ]);
  await flushWorkspaceSaveNow();
  ```
  This eliminates data loss on quit or vault switch across all document types.

### 3. Asynchronous `DisposableStore` & `useDisposables()`
- `DisposableStore.add(item)` natively accepts synchronous closures `() => void`, `{ dispose(): void }` objects, and **`Promise<UnlistenFn>`** (the pre-Electron host's event signature).
- If the component unmounts while the IPC listen promise is still in-flight, it automatically unlistens immediately upon resolution, eliminating orphan listener leaks.
- `useDisposables()` drains the store on dispose (`splice(0)` / `clear()`), ensuring complete resilience across React 18+ StrictMode mount/remount cycles.

### 4. "Everything Returns `IDisposable`" Invariant
All workbench registries are upgraded to return `IDisposable`:
- `commandService.register()` and `registerCommand()` $\to$ return `IDisposable`
- `viewRegistry.register()` $\to$ returns `IDisposable`
- `keybindingService.registerAction()` $\to$ returns `IDisposable`
- `editorControllerRegistry.register()` $\to$ returns `IDisposable`
Callers simply do `disposables.add(registry.register(...))` with zero manual unregister sets.

### 5. Exception-Isolated `Emitter<T>`
Replaces raw `Set<() => void>` listener sets with typed `Emitter<T>`:
- Synchronous FIFO delivery.
- Snapshots active listeners before iteration, preventing mutation-during-iteration bugs.
- Wraps each subscriber invocation in `try/catch` so one subscriber's crash cannot abort remaining listeners.
- Exposes `readonly onDidChange: Event<T>` returning `IDisposable`.

### 6. Bounded Concurrency: `RunOnceScheduler`, `SingleFlight`, and `Throttler`
- **`RunOnceScheduler`**: Encapsulates `setTimeout` / `clearTimeout` with `schedule(delay?)`, `cancel()`, and `dispose()`, eliminating cross-environment `NodeJS.Timeout | number` type drift and unmounted timer leaks.
- **`SingleFlight<T>`**: Coalesces concurrent in-flight reads and query requests (`noteIO.ts`). Evicts immediately upon settlement so retries are never blocked.
- **`Throttler`**: Bounds async persistence in `workspacePersistence.ts` to at most 1 active write + 1 pending write, dropping intermediate stale snapshots.
- **`CancellationTokenSource`**: Web-standard `AbortSignal`-backed cancellation, wired into Graph `loader.ts` to abort binary snapshot decoding when unmounted.

### 7. Machine-Checked Path Enforcement
Added custom Oxlint rule `basalt/no-adhoc-path-parsing` in `oxlint-plugins/basalt-architecture.mjs` and enabled in `.oxlintrc.json`.
- Mechanically rejects manual `.split("/").pop()` or `lastIndexOf("/")` in application code.
- Directs developers and AI agents to canonical `basename()`, `dirname()`, and `stemOf()` from `@workspace/utils`.

---

## Consequences

### Positive
- **Data Integrity Guarantee:** Zero data loss on app close or vault switch across Canvas, Kanban, Drawing, Calendar, and Markdown.
- **Boilerplate Reduction:** Deleted over 150 lines of redundant `let cancelled = false; unlistenPromise.then(...)` closures and manual tracking sets.
- **Exception Immunity:** Workbench docks, tab dragging, and file-tree events are protected against subscriber exceptions.
- **Bounded Concurrency:** Workspace snapshots and note reads never accumulate unbounded promise queues.
- **Agent Ergonomics:** Clear public primitives in `@workspace/utils` with machine-checked lint enforcement stop AI coding agents from generating duplicate utility functions.

### Neutral / Trade-offs
- One additional workspace package (`packages/utils`). Cleanly mitigated by re-exporting all utilities from `@workspace/ui`, ensuring 100% backwards compatibility for existing imports.

## Amendment (ADR-107, 2026-11-17)

The revision-store/`ConvergingQueries` variant was removed. Vault-derived
state now has one owner store per family, reset by `AppEventBridge`; the
working-copy registry remains the dirty/flush barrier.
