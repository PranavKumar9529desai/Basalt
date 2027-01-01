# Architecture History & Deletion Ledger

> Lazy reference for [`ARCHITECTURE.md`](../../ARCHITECTURE.md). Active
> enforcement gates live in [`enforcement.md`](./enforcement.md); current
> ownership and invariants live in the architecture map.

## Stage changelog (Stages 1–4)

- **Stage 1** landed the vault-scoped clients on `App` (`shared/app/App.ts`) and
  removed `WorkingCopyRegistry`, `markTabDirty`, `EditorController.dirtyDocs`,
  and generic preview/transclusion/embed caches.
- **Stage 2** landed `BasaltHost` (`app-shell/basaltHost.ts`), native shell chrome
  (`hostChrome.ts`, `statusBarController.ts`, `vaultProfileController.ts`,
  `windowControlsController.ts`, `hudChrome.ts`), imperative `OverlayHost` with
  reset handlers, native plugin overlay hosts (`pluginOverlays.ts`), `ViewHost`,
  native `BasaltView` surfaces, lazy `hostVaultLoader.ts`, and
  `vendorEscapeRoot.tsx` (quarantined Excalidraw/XYFlow vendor islands only).
- **Stage 4** deleted `LegacyViewBridge`, `reactEscapeRoot.tsx`,
  `vendorEscapeRoot.tsx`, `@workspace/views`, `@fullcalendar/react`, and all
  first-party React/Zustand so `main.ts` -> `BasaltHost` and all first-party
  views run in pure imperative TypeScript. All views including Canvas and
  Drawing are native `BasaltView`s; `features/drawing/excalidrawMount.ts` is
  the sole lazy leaf-local `React.createElement(Excalidraw)` adapter (zero JSX /
  `@vitejs/plugin-react`).
- **G2** (`basalt/no-module-mutable-singleton`) enforces no module-level mutable
  state outside a host/vault owner across non-test
  `apps/desktop/src/renderer/{app-shell,shared,features}/**` source and
  `packages/{app-api,utils,platform,commands,keybindings,icons,ui}/src` (single
  `main.ts`/`earlyIpc.ts` bootstrap, generated, and test files exempt); excluded
  heavy packages (`packages/editor`, `packages/theme`, etc.) remain outside G2.
  Frozen literals/`as const`/readonly constants pass; freeze-wrapped factory
  calls, `Object.assign` class-static mutation, unfrozen method-result state
  (e.g. `.map(...)`), and fresh mutable initializers under allowlisted symbols
  are rejected. The narrow whole-file/symbol allowlist covers only documented
  host/vault owner refs (symbol allowlist entries must be null-initialized with
  installation/disposal coverage) and dev/bench instrumentation.

## Deleted across Stages 1–4

TanStack Router/route tree/`main.tsx`/`AppShell`/`WorkspaceHost`/
`bootstrapSession`, global `ViewServices`/`PickerServices` service-locator
stores and accessors, `WorkingCopyRegistry`, editor dirty sets/save timers,
`markTabDirty`, `pendingFileViewStates`, noteIO flights, module-global caches,
`LeafPortalHost`, `@workspace/views`, `LegacyViewBridge`, `reactEscapeRoot.tsx`,
`vendorEscapeRoot.tsx`, React `OverlayHost` bridge, `@fullcalendar/react`,
first-party Zustand/React, and all legacy dual-write/duplicate snapshot fields.

Retained internal vault-wiring files/symbols: `app-shell/appRuntime.ts`
(`AppRuntime`, `getRegisteredAppRuntime`), `app-shell/viewServices.ts`
(`ViewServicesBundle`, `createViewServices`), and the explicitly passed
`PickerServices` type/object (see [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §3).
The only compatibility code is persisted-data migration modules.
