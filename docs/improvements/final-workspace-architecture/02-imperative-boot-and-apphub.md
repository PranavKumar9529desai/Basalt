# 02 — Imperative Boot, `BasaltHost`, `VaultRuntime` & Package Layering

> Solves boot/session ownership, `app-api` typing below features, and the
> barrel/layering friction that caused 53 deep-import suppressions and fragile
> Vite chunk regexes. See ADR-0149, ADR-0150, ADR-0151.

## 1. What Gets Deleted

- `@tanstack/react-router`, `@tanstack/router-plugin`, `routeTree.gen.ts`,
  `routes/__root.tsx`, `routes/index.tsx`, `main.tsx` (replaced by pure `.ts`
  `main.ts`), `AppShell.tsx`, `WorkspaceHost.tsx`, `bootstrapSession.ts`,
  global `ViewServices`/`PickerServices` module stores/accessors
  (`useViewServices`, `getViewServices`, etc.; internal vault-wiring names
  `AppRuntime`, `ViewServicesBundle`, `createViewServices`, and the explicit
  `PickerServices` object remain in `app-shell/`), `invalidateRoute` threading,
  `stashPendingBoot`/`takePendingBoot`,
  `markInitialMountComplete`, and `pendingDisposeRuntime`/`disposeTokenRef`/
  `queueMicrotask` StrictMode workaround.
- Route-loader React 19 scaffolding, router startup patch, and boot-time React
  preview prefetch (`registrations.ts`).

## 2. Package & Layer Topology

Downward only, acyclic, mechanically checked:

```
packages/utils · packages/theme · packages/platform · packages/commands · packages/keybindings
        │
        ▼
packages/app-api          pure contracts + pure domain classes (zero React/heavy deps)
        │                 BasaltHost · VaultRuntime/AppHub interfaces · BasaltView
        │                 ViewDescriptor metadata · EventBus · DocumentAuthority
        │                 ViewStateRegistry · document/settings/view/workspace contracts
        ├──► packages/ui  pure non-React primitives + DOM bindings
        │
        ▼
features/<name>/
  ├── types.ts            type-only cross-feature contracts
  ├── runtime.ts          boot-safe pure TS: descriptor/activation, controllers,
  │                       registrations; zero React/heavy vendors/side effects
  └── index.ts            lazy UI views/modals/factories only; no runtime re-exports
        │
        ▼
shared/                   cross-feature imperative wiring behind app-api interfaces
        │
        ▼
app-shell/                main.ts · BasaltHost/VaultRuntime wiring · imperative chrome · registrations
```

- `@workspace/app-api` may import `@workspace/utils` (pure) and wire/type-only
  `@workspace/platform`. Forbidden: React/JSX, `@workspace/ui`,
  `@workspace/editor`, commands/keybindings packages, features, app-shell.
  Concrete clients (settings/vault/plugin) stay in shared wiring behind its
  interfaces.
- `@workspace/views` is deleted and banned (`check-ui-contract.mjs`,
  `check-package-dependencies.mjs`).
- Pure leaf packages (`@workspace/utils`, `@workspace/commands`,
  `@workspace/keybindings`, `@workspace/icons`, `@workspace/ui`) are React-free;
  `/react` and `/react-entry` subpaths are deleted. `@workspace/icons` owns
  glyph data, icon-name resolution, and DOM SVG; `@workspace/ui` re-exports
  pure helpers and `vanilla-primitive/` controls over `@ui-sdk/core`.
- Features expose explicit runtime descriptors/activation functions with no
  import-time side effects; the host registers feature runtimes explicitly.

## 3. `BasaltHost` Lifecycle (App-Lifetime)

`main.ts` creates one `BasaltHost` with one app-lifetime `DisposableStore`:

```mermaid
stateDiagram-v2
  [*] --> Booting : main.ts adopts earlyIpc transport/promises
  Booting --> BootError : boot()/hydrate() throws
  BootError --> Booting : Reload / Reset workspace layout
  Booting --> Splash : boot.vault_path == null
  Booting --> Active : boot.vault_path != null (create + hydrate + attach VaultRuntime)
  Splash --> Switching : open or create vault
  Active --> Switching : switchVault(path) / closeVault()
  Switching --> Active : flush -> dispose old -> set_vault -> create new before paint
  Switching --> Splash : closeVault() / no target vault
  Switching --> Active : dirty flush abort / timeout (keep old vault, edits intact)
  Active --> Closing : app://request-close
  Splash --> Closing : app://request-close
  Closing --> [*] : flushAll() -> persistence.flush() -> host.flush_and_close()
```

`BasaltHost` owns across splash/switching/active with zero flicker:

1. single `DirectTransport` (adopted from `earlyIpc` or created) and one
   generated endpoint table set;
2. app event bus shared as `app.events` and one ingress/direct-event stream;
3. settings service (app layer + replaceable active-vault overlay) with per-key
   signals and optimistic set/rollback;
4. command/keybinding factory instances, core scopes, single keydown listener;
5. appearance/theme/zoom/window-chrome controller;
6. host notices, overlay/recovery-modal state, clipboard/file-drag services;
7. lazy WASM runtime with readiness/error and link-rule injection;
8. boot failure/recovery screen, persistent transition overlay, `HostDevBridge`;
9. single lazy React escape root (quarantined vendor islands only).

## 4. `VaultRuntime` / `AppHub` (Vault-Lifetime)

Constructed synchronously when boot resolves with a vault path, before any view
mounts; disposed as one unit on switch/close. Owns one `DisposableStore` and a
reset registry:

1. vault client/session info, indexing snapshot, single tree pull flight,
   `treeReady`, and versioned columnar `VaultTreeIndex`;
2. `DocumentAuthority` — sole lease/dirty/CAS/flush owner for Markdown and
   non-Markdown;
3. `ViewStateRegistry` — sole passive view-state harvester;
4. imperative `Workspace`, `DragController`, workspace persistence controller;
5. `ViewRegistry` and `ViewHost` with lazy first-visible mount and native
   `BasaltView` lifecycle; imperative `OverlayHost` (`nativeOverlays.ts`);
6. plugin host + contribution registry, vault/plugin command/keybinding scopes;
7. search service, graph session service, unified recents, bookmarks service,
   tag-record service, notices routed from host;
8. bounded vault-scoped presentation caches only; no generic cache layer.

Any vault-scoped feature state registers its reset/dispose callback here so the
wiring layer never deep-imports feature stores. In-vault resets (Core respawn/
generation advance) call registered reset hooks.

## 5. Vault Switch, Quit, Recovery & Edge Cases

- **Switch ordering (`host.switchVault(path)`):** guard re-entrancy → show
  persistent overlay + blur active element → `DocumentAuthority.flushAll()`
  (bounded attempts/timeout) and `persistence.flush({ forceHarvest: true })` →
  abort cleanly if still dirty/failed/timeout → dispose old `VaultRuntime`
  completely → `host.endpoints.queries.set_vault({ path })` (target boot result
  returned directly, no stashed boot/second boot IPC) → construct, hydrate,
  attach new `VaultRuntime` before first paint, reload vault keybindings, start
  tree load, hide overlay. Recovery/overlay state never crosses.
- **Quit:** `app://request-close` uses the same document/layout flush barrier,
  then host `flush_and_close`; Rust does not watch window close.
- **Tree seed race:** `get_vault_tree` runs concurrently with boot; whether it
  settles before or after `workspace.hydrate()`, `app.vault` resolves
  `treeReady`, updates `VaultTreeIndex`, and runs one
  `pruneRestoredLeavesFromTree` helper.
- **Core respawn:** port replacement settles in-flight calls as
  `core_restarted`, adopts new `(coreInstanceId, vaultEpoch)`, emits
  `vault:reset{reason:"core-respawn"}`; runtime reset registry resets vault
  services; Main re-attaches active vault.
- **Dev HMR:** `main.ts` disposes host (runtime, appearance, listeners, DOM);
  dev console relay is guarded against double-wrapping.
- **TTI parity:** preserve stable mark names (`js_entry`, `loader_start`,
  `boot_resolved`, `shell_committed`, `mount_effect`, `show_resolved`,
  `layout_done`, `doc_visible`/`doc_hidden`, `doc_focused`/`doc_unfocused`,
  `frame1_task0`, `frame1_task1`, `raf_frame1`, `frame1_start`,
  `workspace_painted`), `forceLayoutFlush()`, deferred preload scheduling, and
  single-shot report shape.
- **Lazy activation seam:** `main.ts` -> `BasaltHost` boots splash and
  boot-error states strictly without React/JSX, Zustand, or editor chunks. `app-shell/hostVaultLoader.ts` dynamically loads the vault runtime,
  contributions, and native views only when activating/switching/creating a
  vault; `app-shell/vendorEscapeRoot.tsx` loads lazily only for quarantined
  Excalidraw/XYFlow vendor islands. `HostDevBridge` swaps to
  `shared/dev/noopDevBridge.ts` in stock production builds so zero `__basalt*`
  literals ship.

## 6. Signals & DOM Bindings

One pure signal core in `@workspace/utils`: `signal`, `computed`, `effect`,
`untrack`, `batch`; synchronous glitch-free propagation, lazy computed,
equality guard, cycle detection/error, safe disposal during effects, cleanup
registration with `DisposableStore`, error isolation, no tracking outside a
scope. DOM binding helpers live in `@workspace/ui` on top of that core.

- Continuous state exposes `ReadonlySignal<T>` (`.get()`, `.subscribe()`);
  discrete notifications/invalidations stay on `app.events`.
- No second signal implementation; local ephemeral view state stays local.
- Vendor islands (`features/canvas`, `features/drawing`) receive injected plain
  props through `app-shell/vendorEscapeRoot.tsx`.
