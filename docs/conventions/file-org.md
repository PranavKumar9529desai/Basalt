# File Organization (Current Structure)

> Orientation tree, verified against `apps/desktop/src/renderer/`.
> **Current ownership/lifecycle map lives in [`ARCHITECTURE.md`](../../ARCHITECTURE.md)** — this file only answers where files/directories live. The workspace/shell
> module map is in
> [ADR-0139 §2.8](../adr/ui-layout/0139-unified-imperative-workspace-and-app-hub.md);
> data-flow, freshness, and transport decisions are in
> [ADR-0140](../adr/foundations/0140-data-flow-architecture.md). When this tree
> and an ADR or `ARCHITECTURE.md` disagree, the architecture map/ADR wins and this file is stale.

```
apps/desktop/src/renderer/
├── main.ts, index.html        # pure-TS entry; agent tools are dev/VITE_BENCH only
├── app-shell/                 # host/vault wiring + imperative chrome (no leaf views)
│   ├── basaltHost.ts          # BasaltHost: app-lifetime owner (transport, events,
│   │                          #   settings, commands/keymap, overlays, vendor root)
│   ├── hostVaultLoader.ts     # lazily loaded vault activation bundle
│   ├── appRuntime.ts          # internal vault runtime wiring (AppRuntime implements
│   │                          #   VaultRuntime/AppHub; getRegisteredAppRuntime)
│   ├── viewServices.ts        # internal VaultRuntime services + PickerServices bundle
│   ├── appViews.ts, registrations.ts, contributions.ts, views/
│   │                          #   native BasaltView descriptor registrations/factories
│   ├── hostChrome.ts, statusBarController.ts, windowControlsController.ts,
│   │   hostSplash.ts, hudChrome.ts, vaultProfileController.ts
│   ├── overlayHost.ts, nativeOverlays.ts, pluginOverlays.ts
│   ├── vendorEscapeRoot.tsx, vendorViews.ts   # single lazy React escape root
│   │                          #   for quarantined drawing vendor island only
│   └── tti.ts                 # TTI instrumentation marks
├── shared/                    # cross-feature wiring + the headless hub
│   ├── app/                   # App hub (ADR-0139 §2.6): App.ts / createApp.ts,
│   │                          #   eventIngress.ts (the one vault-batch ingress),
│   │                          #   EventBus.ts, types.ts (AppEventMap),
│   │                          #   VaultClient / SettingsClient / PluginHostClient /
│   │                          #   SearchClient / GraphClient / ViewRegistry / recents
│   ├── hooks/, components/, commands/, services/, session/, actions/
│   ├── agent/, file-dnd/, gestures/, benchmarks/, perf/, types/
│   └── index.ts               # shared barrel
└── features/                  # one dir per domain; runtime.ts is boot-safe pure,
    │                          #   index.ts is the lazy UI barrel; native views mount
    │                          #   on leaf.contentEl via ViewHost (ADR-0149/0151)
    ├── workspace/             # imperative shell — React/Zustand-free (ADR-0139, ADR-0147)
    │   ├── core/              # Workspace tree: Workspace.ts (coordinator),
    │   │                      #   WorkspaceItem/Split/Sidedock/Leaf/Tabs/Menus/
    │   │                      #   Ribbon, workspaceLayout.ts (leaf lifecycle +
    │   │                      #   hydration builders), workspaceEvents.ts,
    │   │                      #   splitGeometry.ts, slidingGeometry.ts,
    │   │                      #   LeafHistory.ts, frame chrome, leaf navigation
    │   ├── dnd/               # DragController (one pointer owner), hitTest.ts
    │   │                      #   + hitTestGeometry.ts, dropOverlay.ts, dnd.css
    │   ├── persistence/       # v5 snapshot: schema, hydrate, validate,
    │   │                      #   migrateToV5 (v3/v4 → v5 migration input),
    │   │                      #   PersistenceController, snapshotPayload
    │   ├── styles/workspace.css
    │   └── index.ts           # curated barrel (check-workspace-barrel-surface)
    ├── canvas/                # native Vanilla TS canvas engine
    ├── drawing/               # sole quarantined React vendor island
    │                          #   (@excalidraw/excalidraw + vendorUi.tsx)
    ├── editor/, vault/, search/, tags/, settings/, graph/, kanban/,
    ├── calendar/, tasks/, templates/, export/, assets/, plugins/, bases/,
    ├── folder-view/, bookmarks/, onboarding/
    └── (each feature: runtime.ts, index.ts, types.ts, lib/, components/, etc.;
         features never reach into another feature's internals)
```

`app-shell/` holds all host/vault wiring: `basaltHost.ts`, `appRuntime.ts`,
`viewServices.ts`, `appViews.ts`, `registrations.ts`, `overlayHost.ts`,
`nativeOverlays.ts`, `pluginOverlays.ts`, `vendorEscapeRoot.tsx`, and `tti.ts`.
`appRuntime.ts`/`viewServices.ts` retain internal names (`AppRuntime`,
`getRegisteredAppRuntime`, `ViewServicesBundle`, `createViewServices`) as
vault-scoped wiring passed to native view descriptors; they are not global
service locators.

`packages/` (app-api, ui, editor, platform, commands, keybindings, icons,
utils, theme, graph, benchmarks) and `crates/` (native vault/search/graph/
compute) sit outside the renderer; renderer code reaches Rust facts through
generated endpoint tables and the hub clients/patterns in `ARCHITECTURE.md`.

## Layer rules (seams agents must not cross)

- features/ import only their own public surfaces (`runtime.ts` for boot-safe
  pure code, `index.ts` for lazy UI); cross-feature wiring lives in shared/
  (types-only exception via `types.ts`).
- packages/ NEVER touch the host runtime (`electron`), IPC, or Zustand; React
  is banned in first-party packages and outside the vendor islands (ADR-001/007/0151).
- crates/ are domain engines — the native command layer
  (`crates/basalt-napi/src/commands/`) is the only place that binds them to
  the app.

Wiring direction (view registry, leaf types, pane splits) is defined in
[ADR-011](../adr/foundations/0011-workbench-registry.md); the imperative
workspace tree, the headless `App` hub, and the guardrails that enforce them
are defined in [ADR-0139 §2.6–§2.8](../adr/ui-layout/0139-unified-imperative-workspace-and-app-hub.md).
Update this tree in the same change that moves a module.
