# Basalt — desktop app layer

This is the Electron desktop application: an Electron main process
(`src/main`), preload bridge (`src/preload`), native-DOM renderer
(`src/renderer`, with React confined to quarantined vendor islands) over the
Rust engine (`crates/basalt-napi/`) running in a `utilityProcess`.
The current ownership/lifecycle/data-flow map is
[`ARCHITECTURE.md`](../../ARCHITECTURE.md); binding rules are
[`AGENTS.md`](../../AGENTS.md) and [`CONVENTIONS.md`](../../CONVENTIONS.md).
This file only orients you inside `apps/desktop/`.

## Process map

- `src/main/` — window/lifecycle, asset/widget protocols, host commands,
  `coreHost` respawn/port brokering, host RPC. Main never loads the N-API addon.
- `src/preload/` — exposes the narrow `window.basalt` surface (host invoke +
  core port handshake).
- `src/core/` — core `utilityProcess`: loads the native addon, initializes the
  app state, installs transport handlers/event emitter.
- `src/renderer/` — renderer modules:
  - `main.ts` / `earlyIpc.ts` — pure-TS boot entry + early IPC, one browser
    transport, one app-lifetime `BasaltHost`. No router.
  - `app-shell/` — `BasaltHost` (`basaltHost.ts`), lazy vault activation
    (`hostVaultLoader.ts`, `hostSwitch.ts`), vault-runtime wiring
    (`appRuntime.ts`, `viewServices.ts`), view registrations (`appViews.ts`,
    `registrations.ts`), imperative chrome/overlays/status bar, and the single
    lazy React escape root (`vendorEscapeRoot.tsx`) for quarantined vendor
    islands.
  - `shared/` — `shared/app` headless `App` hub, `shared/session` boot/vault
    switch, `shared/actions` dispatchers, hooks/commands/services.
  - `features/` — one domain directory per feature with `runtime.ts` (boot-safe
    pure) + lazy `index.ts`; built-in native `BasaltView` descriptors register
    through `app-shell/registrations.ts` and `app-shell/appViews.ts` into
    `app.views`. React exists only inside `features/canvas` and
    `features/drawing` vendor islands.
  - `packages/` (repo root) — app-api/platform/editor/commands/keybindings/
    icons/ui/utils/theme/graph/benchmarks.

## Boot and runtime

1. Early IPC starts the one browser transport and `boot`/`get_vault_tree`.
2. `BasaltHost.boot()` runs `boot` (or `set_vault` on switch), applies host
   state, and lazily imports `app-shell/hostVaultLoader.ts`.
3. **No `vault_path`** — `BasaltHost` paints the pure-TS splash/chooser with no
   vault runtime, workspace, or view services; boot-error recovery is also
   native DOM.
4. **Vault loaded** — `hostVaultLoader.ts` loads the vault module and
   `appRuntime.ts` constructs one vault-lifetime `AppRuntime` (implementing
   `VaultRuntime`/`AppHub`) with one `DisposableStore`, workspace/views,
   `DocumentAuthority`, and vault-scoped services; it is hydrated and attached
   before paint. Internal wiring in `appRuntime.ts`/`viewServices.ts` builds
   the `ViewServicesBundle`/`PickerServices` passed explicitly to native view
   descriptors — not global service locators.
5. **Vault switch** drains documents + workspace snapshot through the flush
   barrier, disposes the old runtime, advances the transport/session epoch,
   calls `set_vault`, and rebuilds the runtime before paint. Quit is
   `app://request-close` → `flushBeforeQuit`.

## Transport and backend contract

- Renderer ↔ Rust core uses the direct v5 binary port (`@workspace/platform`);
  host commands use the preload/main bridge. Generated endpoint tables are bound
  to the one transport (`app.endpoints` at runtime; boot tables pre-vault).
- Rust endpoint manifest/routing lives in `crates/basalt-napi/src/ipc/` and
  `src/commands/router.rs`; generated TS lives in `packages/platform/src/generated/`.
- Rust authority, persistence tiers (`WorkspaceDb`, `VaultDb`, `config.json`),
  write lane, session/generation fencing, and event flow are documented in
  [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §7–§9.

## Architecture guardrails

- Features never import each other (type-only `types.ts` exception) or
  `shared/`/`app-shell/`; cross-feature orchestration lives in `shared/`.
- Do not add new runtime/transport/session/store/registry/event owners; reuse
  the existing hub, workspace, view registry, commands, and shared hooks per
  `ARCHITECTURE.md` §10.
- The renderer is state-driven through one pure-TS entry (`main.ts`); new views
  are native `BasaltView` descriptor registrations, not shell component
  switches or routes. First-party code is pure Vanilla TS — `.tsx`/JSX and
  React imports are rejected outside `features/canvas`, `features/drawing`, and
  `app-shell/vendorEscapeRoot.tsx`.
- Run `bun run lint`, `bun run --cwd apps/desktop typecheck`, and bounded tests
  for touched files. See `docs/conventions/testing.md` for verification branches.
