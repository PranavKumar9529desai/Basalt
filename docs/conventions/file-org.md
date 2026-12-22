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
├── main.tsx, index.html       # entry; agent tools are dev/VITE_BENCH only
├── routes/                    # TanStack Router — exactly 1 route ("/")
│   ├── __root.tsx
│   └── index.tsx
├── app-shell/                 # session wiring + shell composition (no leaf views)
│   ├── AppShell.tsx, WorkspaceHost.tsx   # shell mount; WorkspaceHost keeps the
│   │                                     #   imperative tree mounted across moves
│   ├── appRuntime.ts          # AppRuntime: sole session owner (subscriptions,
│   │                          #   settings binding, plugin bridge, vault-switch)
│   ├── registrations.ts       # ★ view-descriptor registry entries (ADR-011)
│   ├── viewServices.ts, appViews.ts, contributions.ts, views/
│   ├── Overlays.tsx, StatusBar.tsx, WindowControls.tsx, VaultProfile.tsx
│   └── tti.ts                 # TTI instrumentation marks
├── shared/                    # cross-feature wiring + the headless hub
│   ├── app/                   # App hub (ADR-0139 §2.6): App.ts / createApp.ts,
│   │                          #   eventIngress.ts (the one vault-batch ingress),
│   │                          #   EventBus.ts, types.ts (AppEventMap),
│   │                          #   VaultClient / DocumentAuthority /
│   │                          #   WorkingCopyRegistry / SettingsClient /
│   │                          #   PluginHostClient / ViewRegistry / recents
│   ├── hooks/, components/, commands/, services/, session/, actions/
│   ├── agent/, file-dnd/, gestures/, benchmarks/, perf/, types/
│   └── index.ts               # shared barrel
└── features/                  # one dir per domain; leaf views are React and
    │                          #   mount through LeafPortalHost (ADR-0139 §2.2)
    ├── workspace/             # imperative shell — React/Zustand-free (ADR-0139, ADR-0147)
    │   ├── core/              # Workspace tree: Workspace.ts (coordinator),
    │   │                      #   WorkspaceItem/Split/Sidedock/Leaf/Tabs/Menus/
    │   │                      #   Ribbon, workspaceLayout.ts (leaf lifecycle +
    │   │                      #   hydration builders), workspaceEvents.ts,
    │   │                      #   splitGeometry.ts, slidingGeometry.ts,
    │   │                      #   LeafHistory.ts, frame chrome, leaf navigation
    │   ├── dnd/               # DragController (one pointer owner), hitTest.ts
    │   │                      #   + hitTestGeometry.ts, dropOverlay.ts, dnd.css
    │   ├── persistence/       # v4 snapshot: schema, hydrate, validate,
    │   │                      #   migrateV3ToV4 (the only compatibility code),
    │   │                      #   PersistenceController, snapshotPayload
    │   ├── styles/workspace.css
    │   └── index.ts           # curated barrel (check-workspace-barrel-surface)
    ├── editor/, vault/, search/, tags/, settings/, graph/, canvas/,
    ├── drawing/, kanban/, calendar/, tasks/, templates/, export/,
    ├── assets/, plugins/, bases/, folder-view/, bookmarks/, onboarding/
    └── (each feature: components/, hooks/, lib/, types.ts, index.ts;
         features never reach into another feature's internals)
```

`app-shell/` also holds `LeafPortalHost.tsx` (the one React leaf tree),
`viewServices.ts`, `appViews.ts`, `Overlays.tsx`, `StatusBar.tsx`,
`WindowControls.tsx`, `VaultProfile.tsx`, `tti.ts`, and `registrations.ts`.

`packages/` (platform, views, editor, commands, keybindings, utils, ui, theme,
graph, benchmarks, …) and `crates/` (native vault/search/graph/compute) sit
outside the renderer; renderer code reaches Rust facts through generated
endpoint tables and the hub clients/patterns in `ARCHITECTURE.md`.

## Layer rules (seams agents must not cross)

- features/ import only their own `index.ts` surfaces; cross-feature wiring
  lives in shared/ (types-only exception via `types.ts`).
- packages/ NEVER touch the host runtime (`electron`), IPC, or Zustand (ADR-001/007).
- crates/ are pure compute — the native command layer
  (`crates/basalt-napi/src/commands/`) is the only place that binds them to
  the app.

Wiring direction (view registry, leaf types, pane splits) is defined in
[ADR-011](../adr/foundations/0011-workbench-registry.md); the imperative
workspace tree, the headless `App` hub, and the guardrails that enforce them
are defined in [ADR-0139 §2.6–§2.8](../adr/ui-layout/0139-unified-imperative-workspace-and-app-hub.md).
Update this tree in the same change that moves a module.
