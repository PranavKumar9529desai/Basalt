# Basalt — desktop app layer

This is the Electron desktop application: an Electron main process
(`src/main`), preload bridge (`src/preload`), React renderer (`src/renderer`)
over the Rust engine (`crates/basalt-napi/`) running in a `utilityProcess`.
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
  - `main.tsx` / `earlyIpc.ts` — boot entry + early IPC, one browser transport.
  - `routes/index.tsx` — single route; route loader boot/tree hydrate.
  - `app-shell/` — `AppShell`, `WorkspaceHost`, `AppRuntime`, `LeafPortalHost`,
    registrations, overlays, status bar.
  - `shared/` — `shared/app` headless `App` hub, `shared/session` boot/vault
    switch, `shared/actions` dispatchers, hooks/commands/services.
  - `features/` — one domain directory per feature; React leaf views register
    through `app-shell/registrations.ts` into `app.views`.
  - `packages/` (repo root) — platform/views/editor/commands/ui/utils/theme.

## Boot and runtime

1. Early IPC starts the one browser transport and `boot`/`get_vault_tree`.
2. Route loader runs `boot` (or stashed `set_vault`), `bootstrapSession`, and
   deferred tree seed.
3. `AppShell`: no `vault_path` renders `VaultSplash` with no `AppRuntime` or
   `ViewServices`; a loaded vault mounts keyed `WorkspaceHost`.
4. `WorkspaceHost` creates one `AppRuntime` in a layout effect (before attach);
   `AppRuntime` owns the hub/workspace/runtime teardown and installs per-vault
   `ViewServices`/`PickerServices`.
5. Vault switch drains documents + workspace snapshot, resets ingress epoch,
   advances transport generation, calls `set_vault`, invalidates the route, and
   rebuilds the runtime. Quit is `app://request-close` → `flushBeforeQuit`.

## Transport and backend contract

- Renderer ↔ Rust core uses the direct v4 binary port (`@workspace/platform`);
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
- The renderer is state-driven with one route (`/`); new views are
  `ViewDescriptor` registrations, not shell component switches or new routes.
- Run `bun run lint`, `bun run --cwd apps/desktop typecheck`, and bounded tests
  for touched files. See `docs/conventions/testing.md` for verification branches.
