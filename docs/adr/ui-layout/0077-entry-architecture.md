# Entry architecture

> **Superseded in part by [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md) and [ADR-0150](../foundations/0150-feature-runtime-and-package-purity.md):**
> TanStack Router, the route loader, `main.tsx`, `AppShell`/`WorkspaceHost`,
> `bootstrapSession`, and React 19 entry scaffolding are deleted. Boot is
> pure-TS `main.ts` + `BasaltHost`; vault data hydrates in `VaultRuntime`.
> State-driven single-`/` navigation and boot-latency goals stand.

- Status: accepted — amended by [ADR-0139](0139-unified-imperative-workspace-and-app-hub.md) §2.6: session wiring lives in `AppRuntime` (`app-shell/appRuntime.ts`); `AppShell` mounts `WorkspaceHost`, which hydrates the imperative `Workspace` tree. `Boot.tsx`/`Shell.tsx` and the old `WorkspaceShell` trampoline are gone.

The router loader is a pure data fetcher; entry plumbing does not bounce through a component trampoline.

**Invariants:**
- `routes/index.tsx` awaits only the critical boot query (`endpoints.queries.boot()`), calls `bootstrapSession(boot)`, and returns `{ boot, treePromise: defer(loadTreeSeed(...)) }`. No procedural store-hydration script lives in the route loader.
- `bootstrapSession` (`shared/session/bootstrapSession.ts`) is a standalone, unit-testable domain orchestrator that hydrates client domain stores in guaranteed topological order before the first React render commit (settings, recents, task context, tree sort order). The imperative workspace tree hydrates later in `WorkspaceHost` from the same boot payload (`runtime.hydrate(boot.workspace)`), owned by `AppRuntime` (ADR-0139 §2.6).
- The 25k-node tree seed streams through TanStack `defer` so the shell paints first; the only skeleton allowed is the file tree during a cold 25k-note walk.
- Dynamic command imports and modals are registered declaratively in `app-shell/deferred.ts` and fired on idle (`requestIdleCallback`) or preloaded with React 19 `preloadModule()` — no loose `useEffect`/`requestIdleCallback` `import()` calls in layout components. The boot contributions manifest lives in `app-shell/contributions.ts` with one `register*()` per module in explicit order; barrels stay pure.
- React 19 primitives are used where they buy latency: `use(Promise)` consumes the deferred seed with immediate un-suspend (no multi-pass empty-list flash); `useDeferredValue` keeps typing urgent in `CommandPalette`, `QuickSwitcher` and `SearchModal` while `fuzzyMatch`, highlighting and AST/preview work run on the deferred query.
- Vault-change ingress is owned by `shared/app/eventIngress.ts`; the route loader never listens to host events (ADR-0139 §2.6, ADR-0140 decision 7).

**Rejected — do not reintroduce:** a procedural route loader that imports and mutates stores in imperative lines; awaiting tree seed in `Promise.all` before the first shell paint; a `Boot → Shell → AppProvider → Workspace` trampoline and its prop types; a second React Context circumnavigating the hub; dynamic `import()` scattered through layout render paths; adding a route for any tab, panel, graph, settings, backlinks or canvas — navigation is state-driven and there is exactly one route (`/`).

**Non-goals:** removing the brief file-tree skeleton on a cold first launch (accepted). Boot pipeline internals belong to the Boot pipeline ADR.
