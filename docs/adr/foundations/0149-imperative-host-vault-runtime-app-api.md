# ADR-0149: Imperative Host, Vault Runtime, AppHub, and Pure app-api

- Status: accepted
- Date: 2026-12-24
- Cost claims: no
- Spec: issue #599
- Supersedes (in part): ADR-0038, ADR-0077, ADR-0139, ADR-0147
- Amends: ADR-0030, ADR-0041, ADR-0090, ADR-0092, ADR-0107, ADR-0140, ADR-0152

## Context

Boot and shell lifecycle ran through a React root, a single-route TanStack
Router, a route loader, a split `bootstrapSession`, and per-vault
`AppRuntime`/`ViewServices`/`PickerServices` modules. That produced three
endpoint accessors over one transport, `React.StrictMode` disposal workarounds,
and an `App` hub above `features/` that could not be typed below it. Client
caches, module singletons, and commands/keybindings lived outside both the host
and vault lifetimes.

## Decision

### Two explicit lifetimes

**Host-lifetime — `BasaltHost`** is created once by pure-TS `main.ts`, owns one
app-lifetime `DisposableStore`, and survives splash, vault switches, and
recovery:

- one transport and one generated endpoint table set;
- the app event bus, exposed to the vault runtime as `app.events`;
- the settings service — an app layer plus a replaceable active-vault overlay,
  reactive via per-key signals and `settings:changed`;
- command and keybinding service instances created by factories, core command
  and keybinding scopes, and the single keydown listener;
- appearance/theme/zoom/window-chrome controller;
- host overlay, notice, recovery-modal, clipboard, and file-drag services;
- lazy WASM runtime with readiness/error state and injected link rules;
- boot failure screen, persistent transition overlay, and `HostDevBridge` for
  dev/bench/agent hooks;
- the single lazy React escape root (`app-shell/vendorEscapeRoot.tsx`) used
  only by quarantined vendor islands (`features/canvas`, `features/drawing`).

`earlyIpc` stays a tiny separate boot-kickstart entry. Its one-shot handoff is
consumed and deleted by `BasaltHost`.

**Vault-lifetime — `VaultRuntime` / `AppHub`** is constructed synchronously
when a vault is active and constructed again before first paint on every vault
switch. It owns `DisposableStore` teardown, a reset registry for in-vault resets
(Core respawn/generation advance), and vault-scoped state:

- vault client/session info, indexing snapshot, and the columnar tree index;
- `DocumentAuthority`, the sole document/lease/dirty/CAS/flush owner;
- `ViewStateRegistry`, the sole passive view-state harvester;
- workspace, drag controller, workspace persistence;
- view registry and `ViewHost`, including lazy first-visible mount;
- plugin host and all vault/plugin contributions;
- search service with per-channel cancellation tickets and reset;
- graph session service that releases native session IDs on leaf close and is
  cleared on Rust vault cancel/switch;
- unified recents, bookmarks service, and tag-record service;
- notices routed from the host and bounded vault-scoped presentation caches.

No module-level mutable state lives outside a host or vault owner. The active
vault path exists only on the vault runtime / vault client session info. Main
keeps a read-only mirror only for protocol containment and respawn. View
services and closures never capture a creation-time vault path.

### Vault switch and quit barrier

`host.switchVault(path)` guards re-entrancy, shows the persistent transition
overlay and blurs the old active element, then flushes documents and workspace
layout. Remaining dirty documents, a failed flush, or a timeout abort the switch
with the overlay hidden and edits intact. On success the old `VaultRuntime` is
disposed completely, the host activates the target vault through Rust
(`set_vault`), and the next runtime is constructed, hydrated, and attached
before paint. Quit uses the same flush barrier before
`flush_and_close`. Recovery modal and overlay state do not survive a switch.

### Pure `@workspace/app-api`

`packages/app-api` is a pure TypeScript contract package: `BasaltHost`,
`AppHub`, `VaultRuntime` and service interfaces, `BasaltView`,
`ViewMountContext`, view-descriptor metadata, the event map, document/view-state
contracts, shared domain types, and pure domain classes such as
`DocumentAuthority`, `ViewStateRegistry`, and `EventBus`.

Forbidden imports from `app-api`: React/JSX, `@workspace/ui`, `@workspace/editor`,
`@workspace/views`, commands/keybindings packages, feature packages, and
`app-shell`. The allowed dependency direction is
`app-api → @workspace/utils` and wire/type-only `@workspace/platform`, checked
mechanically. Concrete clients such as settings/vault/plugin clients stay in
shared wiring behind `app-api` interfaces.

`@workspace/views` is deleted in Stage 4 with absent-module checks
(`check-ui-contract.mjs`, `check-package-dependencies.mjs`).

### Ownership rules

- Settings are host-owned; app and vault tiers merge with vault winning per
  key. `set` applies optimistically, emits, persists through Rust, and rolls
  back with a correction signal on rejection. Bulk apply is limited to
  boot/import; vault switch replaces the overlay and removes stale vault keys.
- Commands and keybindings are per-host factory instances. Core contributions
  register once on the host; vault and plugin contributions register in a
  vault-scoped registry, dispose/reload on switch, and context keys clear on
  switch.
- Plugin WIT, API, and plugin-scoped storage do not change. Plugin views,
  prompts, notices, and modals mount through host overlay/notice services.
  Plugin unload or crash removes contributions and closes its UI.
- Dev/benchmark/agent globals move behind one `HostDevBridge`; production code
  reads host APIs and tests inject fakes.

## Deleted legacy owners

TanStack Router and its route tree, React renderer entry `main.tsx`,
`routeTree.gen.ts`, `AppShell.tsx`, `WorkspaceHost.tsx`, `bootstrapSession`,
their module stores and global service-locator accessors (`useViewServices`,
`getViewServices`, `usePickerServices`, `getViewEndpoints`, `getViewTransport`,
`getSharedEndpoints`, `getBootEndpoints`), `stashPendingBoot`/`takePendingBoot`,
route invalidation threading, and the StrictMode deferred-disposal workaround.
Stage 4 also deleted `LegacyViewBridge`, `reactEscapeRoot.tsx`, and the React
`OverlayHost` bridge; `OverlayHost` is now purely imperative
(`nativeOverlays.ts`).

**Retained internal wiring names (not deleted):** the files
`apps/desktop/src/renderer/app-shell/appRuntime.ts` (exports `AppRuntime` and
`getRegisteredAppRuntime`) and
`apps/desktop/src/renderer/app-shell/viewServices.ts` (exports
`ViewServicesBundle` and `createViewServices`) still exist as host/vault-scoped
wiring behind `BasaltHost`/`VaultRuntime`; `PickerServices` remains a plain
type/object passed explicitly alongside the editor view services to native view
descriptors. They are not globals or module service stores, and views receive
typed `ctx.app` capabilities or host/vault ports from `@workspace/app-api`.

## Verification

- Stage 4 final gate (#647–#648): `LegacyViewBridge`, `reactEscapeRoot.tsx`,
  `@workspace/views`, `@fullcalendar/react`, and first-party React/Zustand are
  deleted and mechanically blocked by `check-ui-contract.mjs` and
  `check-package-dependencies.mjs`. `vendorEscapeRoot.tsx` serves only
  quarantined Excalidraw/XYFlow vendor islands.
- Host/vault lifecycle tests cover splash, cold/warm boot, vault switch,
  dirty-flush abort/timeout, quit barrier, Core respawn reset hooks, and HMR
  disposal.
- Integration probes assert no stale vault state crosses a switch and only one
  vault runtime is resident.
- Package graph tests reject every forbidden `app-api` edge.
- The packaged 25k benchmark proves no regression in TTI, typing, tab switch,
  tree decode/memory, IPC timing, and heap attribution before any performance
  claim is accepted.
