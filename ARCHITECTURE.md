# Basalt Architecture — Locked Target System Map

> Always-loaded with [`AGENTS.md`](./AGENTS.md). This is the single canonical
> ownership map for the locked architecture (spec #599, ADRs 0149–0153,
> implemented through tickets #600–#648). Legacy paths named as deleted below
> are absent and mechanically enforced. Rules live in
> [`CONVENTIONS.md`](./CONVENTIONS.md), vocabulary in
> [`GLOSSARY.md`](./GLOSSARY.md), detail in
> [`docs/conventions/`](./docs/conventions/), rationale in
> [`docs/adr/`](./docs/adr/README.md). If code and this map disagree, report and
> fix the map in the same change — never invent a parallel owner.

## 1. Process, transport and generated contracts

- **Renderer** (Electron Chromium) runs pure imperative TypeScript from
  `main.ts`, creating one app-lifetime `BasaltHost`.
- **Core** (`apps/desktop/src/core/`) loads the N-API addon
  (`crates/basalt-napi`) and hosts the Rust `VaultSession`, write lane, search,
  graph sessions, `VaultDb`, and `WorkspaceDb`. On respawn, Main re-runs
  `set_vault` and brokers a fresh port; transport settles in-flight calls with
  `core_restarted`, adopts the new Rust identity, and emits
  `vault:reset{reason:"core-respawn"}`.
- **Main** owns window/lifecycle, host commands (dialogs/shell/clipboard/
  chrome), port brokering, and Core respawn (`main/coreHost.ts`); it never loads
  the N-API addon. Main receives only the explicit lightweight lifecycle
  channel: `active-vault` (path/null) and `indexing-complete` (for trim/bench).
- **Direct v5 wire** (`packages/platform/src/directTransport.ts`,
  `wire/directFrame.ts`): clean v5 frames (magic/version/kind/flags/request id,
  `coreInstanceId`, `vaultEpoch`, JSON length/body presence, explicit event
  frame kind). Rust owns framing, dispatch, argument parsing, typed
  `CodedError` envelopes, and response framing; Core is a byte forwarder. The
  TypeScript decoder/reference dispatcher is only a test oracle/minimal
  addon-failure fallback; no v4 parser remains. `earlyIpc` stays a tiny
  separate boot-kickstart entry with one documented one-shot handoff consumed
  and deleted by `BasaltHost` (ADR-0153).
- **Generated contracts — never hand-edit generated files:**
  - Rust `manifest.rs` + `export_bindings` → TS query/bulk/binary/byte/host
    endpoint tables, runtime `ErrorCode` set, binary-body response kind, and
    endpoint contracts (`packages/platform/src/generated/`).
  - Rust `SettingsSchema` → `settings-schema.generated.ts` (every key has
    explicit app/vault scope + canonical default; zero wildcard fallback).
  - Asset formats/extensions: `crates/basalt-types/src/asset_format.rs` →
    `packages/utils/src/asset-formats.generated.ts`.
  - Plugin contract: `apps/plugins/sdk/wit/plugin.wit` is canonical for host and
    SDK; plugin dirs are `<vault>/.basalt/plugins/<id>/`. Plugin WIT/API and
    storage stay unchanged in this pass.
  - Tauri/CEF-era seams and files are gone; do not reintroduce them.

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
(passed to the hub as `app.endpoints`), app event bus shared as `app.events`,
settings service (app layer + replaceable active-vault overlay; optimistic set/
rollback), command and keybinding factory instances + scopes + single keydown
listener, appearance/theme/zoom/window-chrome controller, host overlay/notice/
recovery state, clipboard + file-DnD services, lazy WASM runtime, boot failure
screen, persistent transition overlay, and `HostDevBridge`. There is no React
escape root (`vendorEscapeRoot.tsx` is deleted).

- **Vault-lifetime `VaultRuntime` / `AppHub`** owns: vault client/session/tree,
versioned columnar `VaultTreeIndex`, `DocumentAuthority`, `ViewStateRegistry`,
imperative `Workspace` + `DragController` + persistence controller, `ViewRegistry`
+ `ViewHost`, plugin host + contribution registry, search service (`SearchClient`),
graph session service (`GraphClient`), recents, bookmarks service (`WorkspaceDb`
canonical), tag records (`TagRecordsClient` / `TagRecordsController`), notices
routed from host, and bounded vault-scoped presentation caches. Stage 1 landed these vault-scoped
clients on `App` (`shared/app/App.ts`) and removed `WorkingCopyRegistry`,
`markTabDirty`, `EditorController.dirtyDocs`, and generic preview/transclusion/
embed caches; Stage 2 landed `BasaltHost` (`app-shell/basaltHost.ts`), native
shell chrome (`hostChrome.ts`, `statusBarController.ts`,
`vaultProfileController.ts`, `windowControlsController.ts`, `hudChrome.ts`),
imperative `OverlayHost` with reset handlers, native plugin overlay hosts
(`pluginOverlays.ts`), `ViewHost`, native `BasaltView` surfaces, lazy
`hostVaultLoader.ts`, and all views including Canvas and Drawing as native
imperative `BasaltView`s; `features/drawing/excalidrawMount.ts` is the sole lazy
leaf-local `React.createElement(Excalidraw)` adapter (zero JSX /
`@vitejs/plugin-react`). Stage 4 deleted `LegacyViewBridge`,
`reactEscapeRoot.tsx`, `vendorEscapeRoot.tsx`, `@workspace/views`,
`@fullcalendar/react`, and all first-party React/Zustand so `main.ts` ->
`BasaltHost` and all first-party views run 100% pure imperative TypeScript. G2 `basalt/no-module-mutable-singleton` enforces no module-level
mutable state outside a host/vault owner across non-test
`apps/desktop/src/renderer/{app-shell,shared,features}/**` source and
`packages/{app-api,utils,platform,commands,keybindings,icons,ui}/src` (single
`main.ts`/`earlyIpc.ts` bootstrap, generated, and test files exempt); excluded
heavy packages (`packages/editor`, `packages/theme`, etc.) remain outside G2.
Frozen literals/`as const`/readonly constants pass; freeze-wrapped factory
calls, `Object.assign` class-static mutation, unfrozen method-result state
(e.g. `.map(...)`), and fresh mutable initializers under allowlisted symbols
are rejected. The narrow whole-file/symbol allowlist covers only documented
host/vault owner refs (symbol allowlist entries must be null-initialized with
installation/disposal coverage) and dev/bench instrumentation. Internal vault wiring retains the names `AppRuntime` /
`getRegisteredAppRuntime` (`app-shell/appRuntime.ts`) and `ViewServicesBundle` /
`createViewServices` (`app-shell/viewServices.ts`, with `PickerServices` passed
explicitly to native views); they are per-vault wiring behind `BasaltHost`, not
global service locators. The active vault path exists only on the vault runtime/vault
client session info; Main's mirror is read-only protocol state.

**Contracts (`packages/app-api`, ADR-0149/0150):** pure TypeScript interfaces
(`BasaltHost`, `AppHub`, `VaultRuntime`, service interfaces, `BasaltView`,
`ViewDescriptor` metadata, event map, document/settings/workspace contracts,
shared domain types) plus pure domain classes (`DocumentAuthority`,
`ViewStateRegistry`, `EventBus`). Forbidden imports: React/JSX, `@workspace/ui`,
`@workspace/editor`, commands/keybindings packages,
features, app-shell. Concrete clients (settings/vault/plugins) stay in shared
wiring behind these interfaces. `@workspace/views` is deleted and banned
(`check-ui-contract.mjs`, `check-package-dependencies.mjs`).

**Central data flow (ADR-0140/0147/0153):**

- Rust is source of truth for files, metadata/indexes, search, graph,
  classification, mutations, and reusable caches (Moka/redb/Tantivy). No
  generic frontend cache layer duplicates them; only bounded view-local
  presentation state (e.g. CodeMirror thumbnail/embed) may survive if profiling
  proves it necessary.
- Rust emits one change per mutation; `ChangePublisher` coalesces changes and
  all Rust-origin renderer events travel as framed v5 event frames on the
  direct port, carrying `(coreInstanceId, vaultEpoch)`.
- `shared/app/eventIngress.ts` is the **only** renderer ingress: fences by
  identity/revision, classifies once, emits typed `app.events` topics
  (`vault:changed`, `vault:external-changed`, `vault:structure-changed`,
  `vault:links-changed`, `vault:assets-changed`, `vault:reset`, stage/indexing,
  settings/plugin/bookmark/theme/focus). Host listeners survive switches; vault
  listeners register on the runtime disposal store.
- Views pull on visible mount and re-pull on the narrow topic naming their data;
  hidden/collapsed views read nothing; `vault:reset` is the hard invalidate.
  Continuous state also exposes `ReadonlySignal<T>`; discrete notifications
  stay on `app.events`. Do not add a second event bus or raw vault listener.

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

- `@workspace/utils`, `@workspace/commands`, `@workspace/keybindings`,
  `@workspace/icons`, and `@workspace/ui` are pure, React-free packages
  (`check-package-dependencies.mjs`, `check-pure-leaf-graph.mjs`). React
  entrypoints (`/react`, `/react-entry`) and `packages/views` are deleted.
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

- `features/workspace/{core,dnd,persistence}` is imperative DOM, **no React and
  no Zustand**: recursive tree/geometry/tabs/leaves/active/history,
  `DragController` hit-testing, v5 snapshot hydration/migration. Public surface
  is the curated `features/workspace/index.ts` allowlist. Do not mutate tree
  children outside `core/`. (ADR-0139/0147 as amended by 0149/0150/0152.)
- **Views:** one `ViewRegistry` on `app.views`; `ViewDescriptor` primary shape
  is native `BasaltView` factory/lifecycle (`mount`, `updateState`, `onShow`,
  `onHide`, `getViewState`, `dispose`). All metadata (`navigation: boolean`,
  extensions, side/dock/ribbon order, `defaultOpen`, icon, capabilities,
  preview) lives on the descriptor; no duplicate dock/ribbon lists or
  component switches in the shell. Built-ins register explicitly from runtime
  descriptors; plugins contribute through `ContributionHost`/`app.views`.
  Navigation is state-driven; there is no router and exactly one entry (ADR-0062
  as amended). Duplicate paths in separate leaves are legal.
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
  WorkspaceDb (`snippets`/hotkeys state per ADR-0152).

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
  segmented item update contract, and `.agent.test.ts` parity for every adapter.
  Agent bridge imports `@ui-sdk/core/agent`; `@ui-sdk/web` spike records
  go/no-go. Primitive/control comments: never import `@ui-sdk/*` directly from
  apps/features; use `@workspace/ui` adapters.
- Tokens only: colors via `--sat-*`; typography via `sat-type-*`/
  `--sat-editor-*` roles; no ad-hoc pixel sizes (`check-tokens.mjs`). Every
  interactive first-party control stays agent-legible via vanilla primitive/
  agent descriptor adapters or documented workspace descriptor helpers; vendor
  island agent coverage limits are documented, not claimed.

## 7. Persistence and cache tiers (ADR-0152)

| State | Owner / location | Authority |
| --- | --- | --- |
| User notes/assets | Vault folder on disk | Ultimate source of truth |
| Workspace snapshot v5/recovery, named workspaces, `vault_settings`, file/folder view state, bookmarks, snippets, `tag_records`, onboarding, theme bundle | `.basalt/workspace.redb` (`WorkspaceDb`) | Authoritative per-vault state |
| App settings, known vaults, last vault, splash RGB | app `config.json` | Authoritative app bootstrap tier |
| Plugin files + per-plugin KV | `<vault>/.basalt/plugins/<id>/` (`manifest.json`, `plugin.wasm`, `data.json`); wasm cache in app cache | Plugin-scoped; unchanged WIT/API |
| Vault metadata cache | app cache `*_<hash>.redb` (`VaultDb`) | Disposable derived cache; `Busy` must not be deleted; corruption rebuilds |
| Search index | app cache `search_<hash>/` (Tantivy) + in-memory Nucleo | Disposable derived cache |
| Vault-interop files | legacy `.obsidian`/`.basalt` bookmark JSON read once only when redb table is empty then preserved untouched; `.basalt/hotkeys.json` only if retained by settings migration | Compatibility import/export only; no JSON writeback |
| Pre-paint theme cache | `localStorage["basalt.theme"]` | Disposable cache only |
| Returning-vault boot hint | `localStorage["basalt:last-vault-hint"]` | Disposable hint (`"1"`) gating speculative `hostVaultLoader` prefetch |

- No `localStorage`/`sessionStorage` for workspace/preferences/pins/layout;
  `.basalt/workspace.json` and legacy JSON are migration/import input only;
  `gpu-preference.json` and `cached_splash_rgb` are derived mirrors.
- Workspace snapshot is **v5** with one clean schema: no legacy outer
  duplicates (`treeExpandedFolders`, recents) and no stale inner
  `vaultTree.expandedPaths`/`sortOrder`. `openFolders` and `recentFiles` live in
  the validated v5 root; `openFolders` is explorer/workspace presentation
  state, `recentFiles` is the recent-note path list, and sort order comes solely
  from settings. All v3/v4 migration (including lossless legacy outer
  `recentFiles`) is isolated in one module. Corrupt/partial snapshots recover
  to a known-good/default layout without deleting vault files.
- Bookmarks redb schema preserves nested groups/opaque fields, validates
  vault-relative paths, reports invalid entries/errors, and leaves legacy JSON
  untouched. Settings scope migration is explicit/lossless; bulk apply is
  boot/import only; `set` is optimistic/rollback with correction signal.

## 8. Rust backend (ADR-0153, ADR-0152)

- `crates/basalt-napi` is the only host binding/command router: process
  `AppState`, boot lanes, session swap, watchers, indexing, workspace/config
  persistence, plugin ports, handlers, v5 framing/dispatch.
- Domain crates are host-free libraries (not all pure compute: `basalt-vault`
  owns `VaultDb`/watcher, `basalt-search` owns Tantivy I/O). Leaf contract types:
  `basalt-types`; parsing: `basalt-parser`; format crates: `basalt-canvas`,
  `basalt-drawing`, `basalt-kanban`, `basalt-calendar`, `basalt-doc-text`;
  engines: `basalt-vault`, `basalt-search`, `basalt-tables`, `basalt-bases`,
  `basalt-folder-view`, `basalt-mutate`, `basalt-onboarding`, `basalt-paste`,
  `basalt-media`, `basalt-task`, `basalt-graph`. `basalt-types` owns the
  versioned frontmatter blob (pool, borrowed sink/markers, private wire tags and
  kind visitor), canonical link-key normalization, and shared value/date
  helpers. Plugins: `apps/plugins/host` + `apps/plugins/sdk` (shared WIT only).
  Remaining WASM artifact: `crates/basalt-wasm/frontmatter-wasm`; graph layout
  is native core session work (ADR-0148, Rust `basalt-graph` classic/Morton
  ForceAtlas2 + SIMD), not a WASM worker.
- **Commands:** `basalt-napi/src/ipc/manifest.rs` generates query, bulk/binary,
  byte-input, host endpoint tables, error-code sets, binary-body response kind,
  and settings schema. `commands/router.rs` dispatches panic-isolated and
  returns typed coded errors. `CODED_ENDPOINTS` twins, legacy string-matched
  errors, and hand-maintained TS binary/byte/error sets are deleted. Host
  commands are TS-owned (`hostEndpoints.ts`, main `hostAdapter.ts`).
- **Session/fencing:** `AppState` holds `RwLock<Option<Arc<VaultSession>>>`;
  `VaultSession` owns index (packed note arenas, string arena, frontmatter
  pool, lazy link-key index), search, databases, folder-watched watcher, change
  publisher, body cache; swap is atomic/generation-guarded. Rust `GenerationSource`/
  `GenerationToken` rejects stale async/cache installs; revisions include
  `VaultGraphRevision` (`note_revision`, `link_revision`, `asset_revision`),
  `data_revision`, `body_revision`, `graph_tree_revision`. v5 identity is
  Rust-owned `(coreInstanceId, vaultEpoch)` with handshake/stale rejection/port-
  replacement adoption; every event carries the pair including indexing.
  Boot stage (`Booting|Ready|Empty`) is generation-guarded; warm boot hydrates
  `VaultDb`, publishes tree, then Ready; cold boot indexes fused; UI settled
  state is `indexing-complete`.
- **Writes:** `core/write_lane.rs` owns `commit`, `commit_batch`,
  `commit_delete`, `commit_rename` (canonical path/containment, sorted per-path
  locks, CAS validation, self-write markers, atomic temp write/rollback,
  ordered tail: vault + `VaultDb` transaction, search update, recovery capture,
  body cache/revision, Base notification). Every first-party/plugin note
  mutation routes through the lane; raw `std::fs::{write,remove_file,rename}`
  on vault note paths is banned outside `write_lane.rs`/`write_choke.rs`.
- **Search/graph/events:** `SearchState` owns the `full-text index` and flushes
  pending before query, idle commit ~10s/flusher 2s; cold indexing uses
  `bulk ingest` (deferred segment merge, one final commit); `SearchUpdate::{Raw,Prepared}`;
  per-channel tickets fence superseded queries; search is vault-scoped with
  reset; quick-switcher candidates derive from the vault index, not a stored
  filename index. Graph sessions are owned by Rust `VaultSession` + renderer
  vault service, closed on leaf close and cleared on vault cancel/switch. The
  watcher registers visible folders non-recursively and re-registers new ones.
  Bounded event queue + `ChangePublisher`
  coalesces (16ms, capped, revision at flush, stale dropped); self-writes
  suppress watcher re-emits; watcher errors single-flight resync; bulk loaders
  suspend app-origin recording. Pre-attach event buffer (64 frames) + latest
  stage replay + overflow reset; Core never parses hot event/response payloads.
- **Tree/wire:** `get_vault_tree` returns BTRE v4 bytes; renderer decodes
  directly into versioned columnar `VaultTreeIndex` (typed columns, O(1) path
  lookup, ancestor-stack visibility, separate link-key row/rank, Rust-owned
  sorting, copy-on-write metadata updates + version/signal, previous-index
  retention on malformed decode, `toFlatNodes()` migration adapter).
  `open_note_bundle` is a generated binary-body endpoint (metadata JSON + raw
  UTF-8 from disk/cache via `Arc<str>`/bytes; coded errors for invalid UTF-8/
  file errors); `open_note`/`open_note_with_rev` stay JSON for small callers.
- **Shared helpers:** search all crates before adding a Rust helper; shared
  utilities live in the leaf crate (`basalt-types`: frontmatter wire codec and
  visitor, link-key normalizer, ISO date check; parser helpers in
  `basalt-parser`). `basalt-bases` splits query projection/pushdown/eval,
  results, search, source, tasks, and session lifecycle into `query/` modules;
  note property mutation lives only in `basalt-mutate`; `basalt-napi` calls it
  directly and `basalt-bases` keeps no mutator re-export. Query `Vault` intent
  methods; never reach into private arena/metadata internals from `commands/`.

## 9. Enforcement & deletion ledger

Active final gates in `bun run lint` / `package.json`:
- `scripts/checks/check-pure-leaf-graph.mjs` (13 pure entries zero-React graph check)
- `packages/app-api/scripts/check-dependency-direction.mjs` (`check:app-api-deps`)
- `scripts/checks/check-feature-entrypoints.mjs` (pure runtime graphs, isolated lazy barrels, zero deep-feature-import suppressions, vendor-only chunk groups)
- `scripts/checks/check-suppressions.mjs` + `scripts/checks/suppressions.ledger.json` (reasoned suppressions, shrink-only ratchet, file-level disables banned in runtime layers)
- `scripts/checks/check-rust-write-lane.mjs` (raw `std::fs` note mutation ban outside lane/choke)
- `scripts/checks/check-settings-contract.mjs` (static schema/defaults/keys integrity + conditional Rust clean-diff), `check:settings-schema`, `check:settings-migration` (TS + Rust schema & no-loss migration tests in `check:types`/`check:release`)
- `scripts/checks/check-ui-contract.mjs` (deleted legacy modules absent including `vendorEscapeRoot.tsx`, `InputClearButton` importer allowlist, reduced-motion & floating-surface checks, `.tsx`/`.jsx` banned under first-party `packages/ui/src` and across all renderer source (zero JSX files), React import allowlisted strictly to `features/drawing/excalidrawMount.ts`, removed legacy service-locator/bridge symbol ban, `scheduler` in banned React imports)
- `scripts/checks/check-package-dependencies.mjs` (first-party packages and desktop manifest free of banned React/Zustand/router/legacy-views deps and removed React exports)
- `scripts/checks/check-runtime-globals.mjs` (`window.__basalt*` / `globalThis.__basalt*` confinement: allowlist is `shared/dev/hostDevBridge.ts` (the bridge), the one-shot `__basaltStart` early-IPC handoff in `index.html`, `main.ts`, and `shared/benchmarks/tti/marks.ts`, and the dev-only graph parity harness `features/graph/parity/harness.ts`)
- `scripts/checks/check-workspace-css-contract.mjs` + `scripts/checks/check-workspace-barrel-surface.mjs` (workspace containment/CSS and 38-export curated barrel gates)
- `apps/desktop/vite/plugins.ts` (`assertCleanEntryPreload`) + `apps/desktop/vite/chunkGraph.ts` (`findEagerClosureViolations`) + `apps/desktop/vite/chunks.test.ts` (zero-React eager-chunk gate: rejects `react`/`react-dom`/`scheduler`/`@ui-sdk/react` module IDs and React/Zustand/heavy vendor chunk prefixes across the full entry static closure; splits pure `ui-sdk-core` from vendor bands; `HostDevBridge` swaps to `shared/dev/noopDevBridge.ts` in stock prod builds so zero `__basalt*` literals ship)
- `check:command-ids`, `check:command-icons`, `check:api-surface`, `check:agent-docs`, `check:asset-formats`, `check:types`, `verify:wasm`

Deleted across Stages 1–4: TanStack Router/route tree/`main.tsx`/`AppShell`/
`WorkspaceHost`/`bootstrapSession`, global `ViewServices`/`PickerServices`
service-locator stores and accessors, `WorkingCopyRegistry`, editor dirty
sets/save timers, `markTabDirty`, `pendingFileViewStates`, noteIO flights,
module-global caches, `LeafPortalHost`, `@workspace/views`, `LegacyViewBridge`,
`reactEscapeRoot.tsx`, `vendorEscapeRoot.tsx`, React `OverlayHost` bridge,
`@fullcalendar/react`, JSX/`@vitejs/plugin-react`, first-party Zustand/React,
and all legacy dual-write/duplicate snapshot fields.
Retained internal vault-wiring files/symbols: `app-shell/appRuntime.ts`
(`AppRuntime`, `getRegisteredAppRuntime`), `app-shell/viewServices.ts`
(`ViewServicesBundle`, `createViewServices`), and the explicitly passed
`PickerServices` type/object (see §3). The only compatibility code is
persisted-data migration modules.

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
  code/implementation; `docs/agents/domain.md` explains ADR conflict reporting.
- Plan/review baseline:
  [`docs/improvements/final-workspace-architecture/README.md`](./docs/improvements/final-workspace-architecture/README.md)
  and its docs 01–06 (doc 06 is a revision checklist).
- Verify: `bun run lint` (context/architecture/budget/token/UI/workspace gates),
  desktop typecheck, bounded tests, behavioral probes and packaged 25k evidence
  for runtime/boot/wire/tree/view changes.
