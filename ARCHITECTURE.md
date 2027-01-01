# Basalt Architecture — Locked Target System Map

> Always loaded with [`AGENTS.md`](./AGENTS.md). Canonical ownership map for the
> frozen architecture (ADR-0149–0153; change it only through a new ADR; new work
> uses tracker tickets). Deleted legacy paths are absent and mechanically
> banned. Rules [`CONVENTIONS.md`](./CONVENTIONS.md) · vocabulary
> [`GLOSSARY.md`](./GLOSSARY.md) · detail [`docs/conventions/`](./docs/conventions/)
> · rationale [`docs/adr/README.md`](./docs/adr/README.md) · lazy refs
> [`history.md`](./docs/architecture/history.md),
> [`enforcement.md`](./docs/architecture/enforcement.md),
> [`rust-backend.md`](./docs/architecture/rust-backend.md). If code and this map
> disagree, report and fix the map in the same change — never invent a parallel
> owner.

## 1. Process, transport and generated contracts

- **Renderer** (Electron Chromium) runs pure imperative TypeScript from
  `main.ts`, creating one app-lifetime `BasaltHost`.
- **Core** (`apps/desktop/src/core/`) loads the N-API addon
  (`crates/basalt-napi`) and hosts the Rust `VaultSession`, write lane, search,
  graph sessions, `VaultDb`, and `WorkspaceDb`. On respawn, Main re-runs
  `set_vault`, brokers a fresh port; transport settles in-flight calls with
  `core_restarted`, adopts the new Rust identity, and emits
  `vault:reset{reason:"core-respawn"}`.
- **Main** owns window/lifecycle, host commands (dialogs/shell/clipboard/
  chrome), port brokering, and Core respawn (`main/coreHost.ts`); it never loads
  the N-API addon. Main receives only `active-vault` (path/null) and
  `indexing-complete`.
- **Direct v5 wire** (`packages/platform/src/directTransport.ts`,
  `wire/directFrame.ts`): clean v5 frames (magic/version/kind/flags/request id,
  `coreInstanceId`, `vaultEpoch`, JSON length/body presence, explicit event
  kind). Rust owns framing, dispatch, argument parsing, typed `CodedError`
  envelopes, and response framing; Core is a byte forwarder. The TS decoder/
  reference dispatcher is only a test oracle/minimal addon-failure fallback; no
  v4 parser remains. `earlyIpc` stays a tiny boot-kickstart entry with one
  documented one-shot handoff consumed and deleted by `BasaltHost` (ADR-0153).
- **Generated contracts — never hand-edit generated files:**
  - Rust `manifest.rs` + `export_bindings` → TS query/bulk/binary/byte/host
    endpoint tables, `ErrorCode` set, binary-body response kind, endpoint
    contracts (`packages/platform/src/generated/`).
  - Rust `SettingsSchema` → `settings-schema.generated.ts` (explicit app/vault
    scope + canonical default per key; zero wildcard fallback).
  - Asset formats/extensions: `crates/basalt-types/src/asset_format.rs` →
    `packages/utils/src/asset-formats.generated.ts`.
  - Plugin contract: `apps/plugins/sdk/wit/plugin.wit` is canonical for host and
    SDK; plugin dirs are `<vault>/.basalt/plugins/<id>/`. Plugin WIT/API and
    storage stay unchanged. Tauri/CEF-era seams are gone; do not reintroduce
    them.

## 2. Boot and vault lifecycle (ADR-0149)

`main.ts` creates exactly one `BasaltHost` with one app-lifetime
`DisposableStore`, surviving splash, vault switches, and recovery.

1. `earlyIpc` starts the one transport and `boot`/`get_vault_tree`; `BasaltHost`
   consumes and deletes the one-shot handoff or falls back to fresh queries.
2. **No `vault_path`** → pure-TS splash/chooser; no `VaultRuntime`, `Workspace`,
   or view services exist. Allowed: host-owned session/vault actions.
3. **Vault loaded** → `VaultRuntime` / `AppHub` is constructed synchronously,
   hydrated from boot payload, and attached before first paint. `VaultRuntime`
   owns one `DisposableStore` plus a reset registry.
4. **Vault switch** (`host.switchVault(path)`): guard reentrancy; show the
   persistent transition overlay and blur active element; flush
   `DocumentAuthority` and workspace persistence; remaining dirty documents,
   error, or timeout abort cleanly with edits intact; dispose the old
   `VaultRuntime` completely; call `set_vault` through the host (returns the
   target boot result directly — no stashed boot or second boot IPC); construct,
   hydrate, and attach the new runtime before paint; reload vault keybindings;
   start tree load; hide overlay. In-vault resets (Core respawn/generation
   advance) invoke registered reset hooks without deep-importing features.
5. **Quit:** `app://request-close` → same document/layout flush barrier → host
   `flush_and_close`; Rust does not watch window close. Recovery modal/overlay
   state never crosses a vault switch.
6. **Tree seed:** `get_vault_tree` runs concurrently with boot; `app.vault`
   resolves `treeReady`, updates the columnar tree index, and runs one shared
   `pruneRestoredLeavesFromTree` helper regardless of settle order.

## 3. Ownership and data flow (ADR-0149, ADR-0153)

**Host-lifetime `BasaltHost`** owns: transport + generated endpoint tables
(`app.endpoints`), shared app event bus `app.events`, settings service (app
layer + replaceable active-vault overlay; optimistic set/rollback), command/
keybinding factories + scopes + single keydown listener, appearance/theme/zoom/
window-chrome, host overlay/notice/recovery, clipboard + file-DnD, lazy WASM,
boot failure screen, transition overlay, and `HostDevBridge`. There is no React
escape root (`vendorEscapeRoot.tsx` is deleted).

- **Vault-lifetime `VaultRuntime` / `AppHub`** owns: vault client/session/tree,
  versioned columnar `VaultTreeIndex`, `DocumentAuthority`, `ViewStateRegistry`,
  imperative `Workspace` + `DragController` + persistence, `ViewRegistry` +
  `ViewHost`, plugin host + contributions, search (`SearchClient`), graph
  sessions (`GraphClient`), recents, bookmarks (`WorkspaceDb` canonical), tags
  (`TagRecordsClient`/`TagRecordsController`), host-routed notices, and bounded
  vault-scoped presentation caches. Stage history/G2:
  [`history.md`](./docs/architecture/history.md). Internal vault wiring keeps
  `AppRuntime`/`getRegisteredAppRuntime` (`app-shell/appRuntime.ts`) and
  `ViewServicesBundle`/`createViewServices` (`app-shell/viewServices.ts`,
  `PickerServices` passed explicitly) behind `BasaltHost` — not global
  locators. Active vault path lives only on vault runtime/client session info;
  Main's mirror is read-only protocol state.

**Contracts (`packages/app-api`, ADR-0149/0150):** pure TS interfaces
(`BasaltHost`, `AppHub`, `VaultRuntime`, service interfaces, `BasaltView`,
`ViewDescriptor`, event map, document/settings/workspace contracts, domain
types) plus pure domain classes (`DocumentAuthority`, `ViewStateRegistry`,
`EventBus`). Forbidden imports: React/JSX, `@workspace/ui`, `@workspace/editor`,
commands/keybindings packages, features, app-shell. Concrete clients stay in
shared wiring behind these interfaces. `@workspace/views` is deleted and banned
(`check-ui-contract.mjs`, `check-package-dependencies.mjs`).

**Central data flow (ADR-0140/0147/0153):**

- Rust is source of truth for files, metadata/indexes, search, graph,
  classification, mutations, and reusable caches (Moka/redb/Tantivy). No generic
  frontend cache duplicates them; only bounded view-local presentation state
  may survive if profiling requires it.
- Rust emits one change per mutation; `ChangePublisher` coalesces changes and
  Rust-origin renderer events travel as framed v5 event frames carrying
  `(coreInstanceId, vaultEpoch)`.
- `shared/app/eventIngress.ts` is the **only** renderer ingress: fences by
  identity/revision, classifies once, emits typed `app.events` topics
  (`vault:changed`, `vault:external-changed`, `vault:structure-changed`,
  `vault:links-changed`, `vault:assets-changed`, `vault:reset`, stage/indexing,
  settings/plugin/bookmark/theme/focus). Host listeners survive switches; vault
  listeners register on the runtime disposal store.
- Views pull on visible mount and re-pull on the narrow topic naming their data;
  hidden/collapsed views read nothing; `vault:reset` is the hard invalidate.
  Continuous state also exposes `ReadonlySignal<T>`; discrete notifications stay
  on `app.events`. No second event bus or raw vault listener.

## 4. Package topology & feature contract (ADR-0150)

Dependencies point downward only and are mechanically checked:

```
packages/utils · packages/theme · packages/platform · packages/commands · packages/keybindings · packages/icons
        │
        ▼
packages/app-api                 pure contracts + pure domain classes
        ├──► packages/ui         pure non-React primitives + DOM bindings
        ▼
features/<name>/                 types.ts · runtime.ts (boot-safe pure) · index.ts (lazy UI)
        │
        ▼
shared/                          cross-feature imperative wiring (no React in runtime layers)
        │
        ▼
app-shell/                       main.ts · BasaltHost/VaultRuntime · imperative chrome · registrations
```

- `@workspace/utils`, `commands`, `keybindings`, `icons`, and `ui` are pure,
  React-free (`check-package-dependencies.mjs`, `check-pure-leaf-graph.mjs`).
  React entrypoints (`/react`, `/react-entry`) and `packages/views` are deleted.
  `@workspace/icons` owns glyph data/name resolution/DOM SVG; `@workspace/ui`
  re-exports pure DOM/icon helpers and `vanilla-primitive/` controls over
  `@ui-sdk/core`.
- Each feature exposes `runtime.ts` (explicit descriptor/activation, pure
  controllers/registrations, zero import-time side effects, zero React/heavy
  vendors) and lazy `index.ts` (views/modals/factories only, no runtime
  re-exports); the host registers feature runtimes explicitly.
- `shared/` mirrors by concern (`app/`, `actions/`, `commands/`, `hooks/`,
  `services/`, `session/`, `agent/`, `benchmarks/`, `perf/`, `file-dnd/`,
  `components/`, `gestures/`, `types/`).

## 5. Workspace, views, commands

- `features/workspace/{core,dnd,persistence}` is imperative DOM, **no React or
  Zustand**: recursive tree/geometry/tabs/leaves/active/history,
  `DragController` hit-testing, v5 snapshot hydration/migration. Public surface
  is the curated `features/workspace/index.ts` allowlist; do not mutate tree
  children outside `core/` (ADR-0139/0147, amended 0149/0150/0152).
- **Views:** one `ViewRegistry` on `app.views`; `ViewDescriptor` primary shape
  is native `BasaltView` factory/lifecycle (`mount`, `updateState`, `onShow`,
  `onHide`, `getViewState`, `dispose`). All metadata (`navigation: boolean`,
  extensions, side/dock/ribbon order, `defaultOpen`, icon, capabilities,
  preview) lives on the descriptor; no duplicate dock/ribbon lists or component
  switches in the shell. Built-ins register explicitly from runtime descriptors;
  plugins contribute through `ContributionHost`/`app.views`. Navigation is
  state-driven; there is no router and exactly one entry (ADR-0062 as amended).
  Duplicate paths in separate leaves are legal.
- **ViewHost:** lazy first-visible mount, mount once per leaf keyed by stable
  `leaf.id`; reparenting/hiding never remounts or disposes engines; `onShow`/
  `onHide` suspend/resume; dispose on leaf close/type change. Passive view-state
  providers registered through `ViewMountContext` are harvested only by
  `ViewStateRegistry`.
- **Drawing mount & overlay host:** `vendorEscapeRoot.tsx` is deleted; all
  views including Canvas and Drawing are native imperative `BasaltView`s.
  `features/drawing/excalidrawMount.ts` is the sole lazy leaf-local
  `React.createElement(Excalidraw)` adapter (zero JSX / `@vitejs/plugin-react`);
  stable per-leaf host elements survive reparent/hide. `OverlayHost` is purely
  imperative and lazy (`nativeOverlays.ts`), owns the modal/picker/notice stack,
  and hoists modal/picker/conflict-banner/context-menu UI out of leaf
  containment. `LegacyViewBridge`, `reactEscapeRoot.tsx`,
  `vendorEscapeRoot.tsx`, and the React overlay bridge are deleted
  (`check-ui-contract.mjs`).
- **Commands/keybindings:** `BasaltHost` exposes factory-created typed instances
  via `AppHub`; core contributions register once on host; vault/plugin
  contributions register through a vault-scoped registry and dispose/reload on
  switch; keybinding scopes push/pop around modals/overlays and context keys
  clear on switch. `packages/commands/src/commands.json` is command metadata/ID
  source validated one-to-one without pre-filtering; handlers use
  `commandDeclaration`/`defineCommand` through `ContributionHost`
  (`registerAction` is not for new features). Hotkeys persist through
  `WorkspaceDb` (ADR-0152).

## 6. UI seam (ADR-0151)

- First-party code is **pure Vanilla TS** using one tiny
  `Signal`/`computed`/`effect`/`untrack`/`batch` core in `@workspace/utils` plus
  DOM binding helpers in `@workspace/ui` and `@ui-sdk/core` `vanilla-primitive/`
  controls. No SolidJS, no second signal implementation, no Zustand. Local
  state stays local to the view.
- React is confined to `features/drawing/excalidrawMount.ts`, the sole lazy
  leaf-local `React.createElement(Excalidraw)` adapter (zero JSX /
  `@vitejs/plugin-react`); zero first-party React remains
  (`check-ui-contract.mjs`). Calendar runs natively on `@fullcalendar/core`;
  Canvas and Drawing are native imperative `BasaltView`s; Excalidraw stays
  lazy.
- `vanilla-primitive/` expands only with one isolated private-renderer adapter,
  fixed attribute merge/class/style composition, documented dialog cleanup and
  segmented item update contract, and `.agent.test.ts` parity per adapter. Agent
  bridge imports `@ui-sdk/core/agent`; `@ui-sdk/web` spike records go/no-go.
  Never import `@ui-sdk/*` directly from apps/features; use `@workspace/ui`.
- Tokens only: colors `--sat-*`; typography `sat-type-*`/`--sat-editor-*`
  roles; no ad-hoc pixel sizes (`check-tokens.mjs`). Interactive first-party
  controls stay agent-legible via vanilla primitive/agent descriptor adapters or
  documented workspace descriptor helpers; vendor-island coverage limits are
  documented, not claimed.

## 7. Persistence and cache tiers (ADR-0152)

Vault notes/assets are ultimate truth on disk; `.basalt/workspace.redb`
(`WorkspaceDb`) is authoritative for workspace snapshot v5/recovery, settings,
view state, bookmarks, snippets, tags, onboarding, and theme bundle; app
`config.json` is the bootstrap tier; vault JSON is import/export only (no
writeback). Vault metadata (`VaultDb`), search index, and pre-paint theme cache
are disposable derived stores; plugin files/KV stay under
`<vault>/.basalt/plugins/<id>/`. Full ownership table, v5 schema, migration, and
bookmark/settings contracts: [`docs/architecture/persistence.md`](./docs/architecture/persistence.md).

## 8. Rust backend (ADR-0153, ADR-0152)

- `crates/basalt-napi` is the only host binding/command router; domain crates
  are host-free libraries (leaf contract types in `basalt-types`; parsing in
  `basalt-parser`; format/engine crates; plugin host/SDK share WIT only). Rust
  owns the write lane, session/fencing, search/graph, event coalescing, and
  BTRE v4 tree wire.
- **Commands:** `basalt-napi/src/ipc/manifest.rs` generates endpoint tables,
  error-code sets, response kinds, and settings schema; `commands/router.rs`
  dispatches panic-isolated and returns typed coded errors. Host commands are
  TS-owned (`hostEndpoints.ts`, main `hostAdapter.ts`).
- **Writes:** `core/write_lane.rs` owns `commit`, `commit_batch`,
  `commit_delete`, `commit_rename`; every note mutation routes through the lane,
  and raw `std::fs` note mutation is banned outside `write_lane.rs`/
  `write_choke.rs`.
- **Invariants:** shared helpers live in the leaf crate; query `Vault` intent
  methods; never reach into private arena/metadata internals from `commands/`.
  Full command/session/write/search/tree contract:
  [`docs/architecture/rust-backend.md`](./docs/architecture/rust-backend.md) and
  [`docs/conventions/rust.md`](./docs/conventions/rust.md).

## 9. Enforcement & deletion ledger

Active gates run in `bun run lint` / `package.json`: pure-leaf graph,
`check:app-api-deps`, feature entrypoints, suppressions, Rust write lane,
settings contract/schema/migration, UI contract, package dependencies, runtime
globals, workspace CSS contract and barrel surface, zero-React eager-chunk
vite checks, command IDs/icons, API surface, agent docs, asset formats, types,
and WASM verification. Full descriptions:
[`docs/architecture/enforcement.md`](./docs/architecture/enforcement.md). Stage
history and deleted-module ledger:
[`docs/architecture/history.md`](./docs/architecture/history.md).

## 10. Reuse triage — before creating anything

Search existing symbols/files first (`rg`, feature barrel, registry, GLOSSARY,
ADRs); reuse or extend the existing owner. A new module/component/hook/store/
service/global/registry requires written proof the existing interface cannot
express the need + the deletion test. New runtime/session/transport/event/
persistence owners require an ADR.

| Need | Use / extend |
| --- | --- |
| Vault read / mutation / save | Rust command + write lane / generated endpoint / `DocumentAuthority` + shared hook pattern |
| New IPC endpoint | Rust manifest/handler + codegen; never a separate transport or hand-maintained table |
| Open/create/switch vault | `BasaltHost` switch barrier + `VaultRuntime` construction; no route/bootstrap session |
| New view or pane surface | `ViewDescriptor` with native `BasaltView` + explicit registration; all views including Canvas/Drawing are native; Excalidraw only via lazy leaf-local `features/drawing/excalidrawMount.ts` (zero JSX) |
| New user action | `commands.json` + `commandDeclaration` + host/vault-scoped `ContributionHost` |
| New UI control | `packages/ui/src/components/ui/vanilla-primitive/` adapter (+ `.agent.test.ts`); no React adapters |
| New shared hook/action | `shared/` existing concern pattern; pure contracts in `@workspace/app-api` |
| New state | host/vault service + `ReadonlySignal`/`app.events`; local view state stays local; no mirror store/global |
| New event / invalidation | existing `AppEventMap`/ingress topic; no second bus |
| New utility | `@workspace/utils`/`@workspace/icons`/`packages/ui/src/lib` or canonical Rust leaf crate |
| New persistence | `WorkspaceDb` redb / `config.json` / explicit compatibility migration; no new store without ADR |
| New dev/bench/agent global | `HostDevBridge` (dev/bench gated); never product state |

## 11. Canonical docs & checks

- Rules [`CONVENTIONS.md`](./CONVENTIONS.md) · vocabulary [`GLOSSARY.md`](./GLOSSARY.md)
  · detail [`docs/conventions/frontend.md`](./docs/conventions/frontend.md),
  [`file-org.md`](./docs/conventions/file-org.md),
  [`rust.md`](./docs/conventions/rust.md),
  [`shared-utils.md`](./docs/conventions/shared-utils.md),
  [`testing.md`](./docs/conventions/testing.md),
  [`review-standards.md`](./docs/conventions/review-standards.md)
- Decisions/history [`docs/adr/README.md`](./docs/adr/README.md) + category
  indexes; new baseline ADRs 0149–0153 and supersession banners on conflicting
  old ADRs. `Status: proposed` with cost claims may already be landed — check
  code; `docs/agents/domain.md` explains ADR conflict reporting.
- Plan/review baseline:
  [`docs/improvements/final-workspace-architecture/README.md`](./docs/improvements/final-workspace-architecture/README.md)
  and its docs 01–06.
- Verify: `bun run lint`, desktop typecheck, bounded tests, behavioral probes,
  and packaged 25k evidence for runtime/boot/wire/tree/view changes.
