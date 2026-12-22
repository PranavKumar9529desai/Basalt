# Basalt Architecture — Current System Map

> Always-loaded with [`AGENTS.md`](./AGENTS.md). This is the single current
> ownership map: read it before designing or adding any module, component, hook,
> store, service, registry, event, global, or persistence path. Rules live in
> [`CONVENTIONS.md`](./CONVENTIONS.md), vocabulary in [`GLOSSARY.md`](./GLOSSARY.md),
> detail in [`docs/conventions/`](./docs/conventions/), rationale in
> [`docs/adr/`](./docs/adr/README.md). If code and this map disagree, report and
> fix the map in the same change — never invent a parallel owner.

## 1. Process and contracts

- **Renderer** (Electron Chromium) talks to the **core** `utilityProcess` through
  one direct v4 binary `MessagePort` (`packages/platform/src/directTransport.ts`,
  `wire/directFrame.ts`). **Main** owns window/lifecycle, host commands (dialogs,
  shell, clipboard, chrome), port brokering, and core respawn
  (`apps/desktop/src/main/coreHost.ts`); main never loads the N-API addon.
- **Core** (`apps/desktop/src/core/`) loads the N-API addon (`crates/basalt-napi`)
  and owns process `AppState`, `VaultSession`, indexing, search, workspace data,
  and domain commands. On respawn main re-runs `set_vault` and brokers a fresh
  port; transport rejects in-flight calls with `core_restarted` and adopts the
  new generation.
- One browser transport per window is created by `earlyIpc`/
  `getOrCreateBootTransport()` and stashed on `window.__BASALT_BOOT_TRANSPORT__`;
  it survives vault switches and core respawn.
- **Generated contracts — never hand-edit generated files:**
  - Rust command specs + `ts-rs` `export_bindings` → TS contracts/endpoint tables
    (`packages/platform/src/generated/`), including `ErrorCode`; direct-port
    errors are `{ ok, value | error: CodedError }`.
  - Asset formats/extensions: `crates/basalt-types/src/asset_format.rs` →
    `packages/utils/src/asset-formats.generated.ts`.
  - Plugin contract: `apps/plugins/sdk/wit/plugin.wit` is canonical for host and
    SDK; plugin dirs are `<vault>/.basalt/plugins/<id>/`.
  - Tauri/CEF-era seams and files are gone; do not reintroduce them.

## 2. Boot and vault lifecycle

1. `earlyIpc` starts the one transport and `boot` / `get_vault_tree`.
2. Route loader (`routes/index.tsx`) runs `boot` (or consumes a `set_vault`
   payload), calls `bootstrapSession(boot)`, and starts deferred tree seeding
   (`loadTreeSeed`, tree store update, restored-tab reconciliation).
3. `AppShell` (`app-shell/AppShell.tsx`):
   - **No `vault_path`** → `VaultSplashView`: renders the vault chooser with
     **no `App`, `Workspace`, `AppRuntime`, `ViewServices`, or `PickerServices`**.
     Allowed: boot props, boot-hydrated stores, `getBootEndpoints()`/
     `getSharedEndpoints()`, and `shared/session` actions. Must not call
     `useViewServices()`, `getViewEndpoints()`, `getViewTransport()`, or
     workspace feature hooks that require a runtime. The splash must use
     session-level vault open/create actions, not `useVaultMutations`.
   - **Vault loaded** → `<WorkspaceHost key={vault_path} …>`.
4. `WorkspaceHost` creates one `AppRuntime` in a layout effect before attach,
   hydrates the persisted snapshot, and attaches the imperative `Workspace`.
   StrictMode's deferred microtask disposal/remount keeps one runtime in dev.
5. **Vault switch** (`shared/session/vaultSwitch.ts`): guard reentrancy, flush
   `DocumentAuthority`, flush workspace with `forceHarvest`, reset ingress epoch,
   advance transport generation, call `set_vault`, invalidate the route. The
   loader consumes the stashed boot payload; keyed `WorkspaceHost` disposes the
   old runtime and creates the next. The old runtime is still registered while
   the loader runs.
6. **Quit:** `app://request-close` → `flushBeforeQuit()` drains documents/flushes
   workspace then calls host `flush_and_close`; Rust does not watch window close.

## 3. Ownership and data flow

**`App` hub (`shared/app/App.ts`)** — `createApp({ directTransport, listen,
initialSettings, … })` builds one plain object (never React context, one
`DisposableStore`) owning: `events`, `recents`, `directTransport`, `endpoints`,
`vault`, `views`, `documentAuthority`, `workingCopies`, `viewStates`, `settings`,
`plugins`, plus optional attached slots `workspace`, `keymap`, `editorControllers`.
**`app.metadata`, `app.commands`, `app.transport` do not exist.** Commands live in
`@workspace/commands` (`commandService`), keybindings in `@workspace/keybindings`
(`keybindingService`); the editor controller registry and plugin event bus are
also module-owned services installed/cleared by wiring.

- `app.vault`: session path/name, boot-ready, single indexing snapshot, shared
  revision/tree pull flights.
- `app.endpoints`: one generated `queries`/`bulk`/`hostCommands` table set bound
  to `app.directTransport`.
- `app.views`: one `ViewRegistry` for built-in and plugin views.
- `app.settings`: canonical merged settings; `useSettingsStore` is a passive
  projection bound by `AppRuntime`. `set` updates locally, emits
  `settings:changed`, persists via `set_setting`, rolls back on rejection.
- `app.documentAuthority`: per-path leases, baselines/revisions, CAS
  expectations, external-change checks, flush-all barrier. Use shared
  `useDocumentLease`/`useDocumentModel`; `workingCopies`/`viewStates` support them.

**`AppRuntime` (`app-shell/appRuntime.ts`)** is the vault-runtime owner, one per
loaded vault. It disposes any previous runtime, then owns on one `DisposableStore`:
`App`, `Workspace`, `DragController`, `WorkspacePersistenceController`, built-in
views/ribbon, settings binding, plugin sync/bridge, closed-leaf tracking, hub
event handlers, `ViewServices`/`PickerServices`, and page/quit flushes; on
dispose it clears the installed service singletons and `window.__basaltAppRuntime`.

`bootstrapSession` still has a separate boot/session `DisposableStore` for
template recents/open-folder save subscriptions, task context,
`registerShellCommands`, active-vault sort order, and loader-time store hydration
— a known split; do not add a third session owner.

**Central data flow (ADR-0139/0140)**

- Rust is source of truth for files, vault metadata/indexes, search, graph,
  classification, mutations.
- `Vault` emits one change per mutation; host `ChangePublisher` coalesces into
  `vault://batch-file-changed` with generation/revision/origin/flags.
- `shared/app/eventIngress.ts` is the **only** renderer ingress: fences by
  generation/revision/ingress epoch, classifies once, emits typed `app.events`
  topics (`vault:changed`, `vault:external-changed`, `vault:structure-changed`,
  `vault:links-changed`, `vault:assets-changed`, `vault:reset`, vault
  stage/indexing, settings/plugin/bookmark/theme, focus).
- Views pull on visible mount and re-pull on the narrow topic naming their data;
  hidden/collapsed views read nothing; `vault:reset` is the hard invalidate.
- **Do not add** a second event bus, raw `listen("vault:…")` outside `shared/app/`,
  a mirror store of hub/vault facts, or eager hidden-view reads. Reuse
  `useVisiblePathQuery`, `useLinkPanelCore`, `useLeafVisible`, `useActiveNote`.

## 4. `ViewServices` and workbench seams

- `ViewServices`/`PickerServices` are per-vault capability bags created by
  `createViewServices({ app, workspace, vaultPath })`, installed into module
  stores by `AppRuntime` only after hub/workspace exist, cleared on dispose.
  `useViewServices()` throws if absent; `getViewEndpoints()`/`getViewTransport()`
  resolve through installed services.
- Because `features/` cannot import `shared/`, in-runtime feature/view code
  reaches endpoint tables through `useViewServices().endpoints` or
  `getViewEndpoints()`. `shared/session/bootTransport.ts` is the boot/session
  endpoint seam (`getOrCreateBootTransport`, `getBootEndpoints`,
  `getSharedEndpoints`) for loaders/shared actions/pre-vault surfaces.
- These are parallel accessors over one transport, not separate state owners.
  Do not add a third global/service locator; choose by lifecycle.

## 5. Workspace, views, navigation, commands

- `features/workspace/{core,dnd,persistence}` is imperative DOM, **no React and
  no Zustand**: owns recursive tree/geometry/tabs/leaves/active/history,
  `DragController` hit-testing, v4 snapshot hydration/migration. Public surface
  is the curated `features/workspace/index.ts` allowlist. Do not mutate tree
  children outside `core/`.
- `app-shell/LeafPortalHost.tsx` is the one React tree; portals each leaf view
  into `leaf.contentEl` keyed by stable `leaf.id` so moves reparent DOM without
  unmounting. Never mount per-pane React roots.
- One route `/`; navigation is state-driven through
  `shared/actions/workspaceActions.ts` (`openNote` → `routeEntry`/`classify_entry`
  → view descriptor) and the imperative `Workspace` API. Duplicate paths in
  separate leaves are legal.
- **Views:** one `ViewRegistry` on `app.views`; built-ins live in
  `app-shell/registrations.ts` as `registerBuiltinViews(register)`, adapted by
  `app-shell/appViews.ts::registerAppViews(app)` and called by `AppRuntime`.
  Plugins contribute through `ContributionHost`/`app.views.register`. There is
  no top-level `viewRegistry` singleton or side-effect registration import.
  Descriptor facts (type, component, extensions, glyph/placement, capability
  flags, preview) belong on the descriptor; chrome reads resolved descriptors.
- **Commands:** `packages/commands/src/commands.json` is command metadata/ID
  source; handlers use `commandDeclaration`/`defineCommand` contributed through
  `ContributionHost` (`registerAction` is not for new features). Keybinding
  scopes push/pop around modals/overlays; hotkeys persist in
  `.basalt/hotkeys.json`.

## 6. UI seam

- `packages/ui/src/components/ui/*` are React adapters over `@ui-sdk/react`
  (never import `@ui-sdk/*` or `@radix-ui/*` in apps/features). Imperative DOM
  uses `vanilla-primitive/` + semantic icon helpers; no hand-rolled SVG/icons.
- Tokens only: colors via `--sat-*`; typography via `sat-type-*`/
  `--sat-editor-*` roles; no ad-hoc pixel sizes (`check-tokens.mjs` validates
  tokens/stylesheets). Reuse shipped primitives (`SearchInput`, `Dialog`/
  `ConfirmDialog`, `Select`/`Combobox`, `Tooltip`, `ContextMenu`,
  `DropdownMenu`, `ScrollArea`, `FileTree`, prompt/palette surfaces) before
  adding a component; keep agent-legibility (`data-agent-*`) and adapter tests.

## 7. Persistence and cache tiers

| State | Owner / location | Authority |
| --- | --- | --- |
| User notes/assets | Vault folder on disk | Ultimate source of truth |
| Snapshot/recovery, named workspaces, `vault_settings`, file/folder view state, `tag_records`, onboarding, theme bundle | `.basalt/workspace.redb` (`WorkspaceDb`, v6) | Authoritative per-vault state |
| App settings, known vaults, last vault, splash RGB | app `config.json` | Authoritative app tier |
| Plugin files + per-plugin KV | `<vault>/.basalt/plugins/<id>/` (`manifest.json`, `plugin.wasm`, `data.json`); wasm cache in app cache | Plugin-scoped |
| Vault metadata cache | app cache `*_<hash>.redb` (`VaultDb`) | Disposable derived cache; `Busy` must not be deleted; corruption rebuilds |
| Search index | app cache `search_<hash>/` (Tantivy) + in-memory Nucleo | Disposable derived cache |
| Vault-interop files | `.basalt/bookmarks.json` (+ `.obsidian` when present); `.basalt/hotkeys.json` only | Vault files |
| Pre-paint theme cache | `localStorage["basalt.theme"]` | Disposable cache only |

- No `localStorage`/`sessionStorage` for workspace/preferences/pins/layout;
  `.basalt/workspace.json` is migration/export input only; `gpu-preference.json`
  and `cached_splash_rgb` are derived mirrors, never authoritative.
- Workspace snapshot is v4; Rust stores the typed envelope with opaque JSON
  tabs/docks and normalizes paths; TS owns layout semantics. Live expanded
  folders/recents are currently also emitted as outer legacy fields; live
  `useVaultTreeStore`/`app.recents` are authoritative — do not add another copy.

## 8. Rust backend

- `crates/basalt-napi` is the only host binding/command router: process
  `AppState`, boot lanes, session swap, watchers, indexing, workspace/config
  persistence, plugin ports, handlers.
- Domain crates are host-free libraries (not all pure compute: `basalt-vault`
  owns `VaultDb`/watcher, `basalt-search` owns Tantivy I/O). Leaf contract types:
  `basalt-types`; parsing: `basalt-parser`; format crates: `basalt-canvas`,
  `basalt-drawing`, `basalt-kanban`, `basalt-calendar`, `basalt-doc-text`;
  engines: `basalt-vault`, `basalt-search`, `basalt-tables`, `basalt-bases`,
  `basalt-folder-view`, `basalt-mutate`, `basalt-onboarding`, `basalt-paste`,
  `basalt-media`, `basalt-task`, `basalt-graph`. Plugins: `apps/plugins/host` +
  `apps/plugins/sdk` (shared WIT only). Remaining WASM artifact:
  `crates/basalt-wasm/frontmatter-wasm`; graph layout is native core session
  work (ADR-0148), not a WASM worker.
- **Commands:** `basalt-napi/src/ipc/manifest.rs` tables: `ENDPOINTS` (sorted
  query/JSON), `HEAVY_ENDPOINTS` (blocking-pool audit), `BULK_ENDPOINTS`
  (`get_vault_tree` + graph session), `CODED_ENDPOINTS` (coded-error twins),
  `BYTE_ENDPOINTS` (blob input); `commands/router.rs` dispatches panic-isolated.
  Host commands are TS-owned (`hostEndpoints.ts`, main `hostAdapter.ts`).
- **Session/fencing:** `AppState` holds `RwLock<Option<Arc<VaultSession>>>`;
  `VaultSession` owns index, search, databases, watcher, change publisher, body
  cache; swap is atomic/generation-guarded. Rust `GenerationSource`/
  `GenerationToken` rejects stale async/cache installs; revisions include
  `VaultGraphRevision` (`note_revision`, `link_revision`, `asset_revision`),
  `data_revision`, `body_revision`, `graph_tree_revision`.
  **Distinct TS fence:** `DirectTransport` keeps its own numeric generation
  stamped on frames/adopted on switch/stage/respawn; Rust echoes it and does not
  validate it as its own token. Boot stage (`Booting|Ready|Empty`) is
  generation-guarded; warm boot hydrates `VaultDb`, publishes tree, then Ready;
  cold boot indexes fused; UI settled state is `vault://indexing-complete`.
- **Writes:** document-shaped saves go through `core/write_lane.rs`
  (`commit`/`commit_batch`: canonical path/containment, sorted per-path locks,
  one disk read for CAS + validation, self-write markers before disk, atomic
  temp write/rollback, ordered tail: vault + `VaultDb` transaction, search update,
  recovery capture, body cache/revision, Base notification). `ExpectedRev` is
  `Blind | Absent | Rev(MD5)`; refusal mutates nothing. `core/write_choke.rs`
  owns the general marker/rollback/handle contract; asset/folder mutations use
  their own sanctioned paths; plugin `delete_note`/`rename_note` currently
  bypass the lane (known asymmetry to resolve, not a pattern to copy).
- **Search/events:** `SearchState` flushes pending before query, idle commit
  ~10s / flusher 2s; `SearchUpdate::{Raw, Prepared}` avoids double projection;
  per-channel tickets fence superseded queries. Bounded 64-slot event queue +
  dispatcher; `ChangePublisher` coalesces (16ms, capped batch, revision at
  flush, stale tokens dropped); app self-writes suppress watcher re-emits;
  watcher errors trigger single-flighted resync; bulk loaders suspend
  app-origin recording via RAII guard.
- **Shared helpers:** search all crates before adding a Rust helper; shared
  utilities live in the leaf crate (`basalt-types`; parser helpers in
  `basalt-parser`). Query `Vault` intent methods; never reach into private
  arena/metadata internals from `commands/`.

## 9. Known transitional / duplicated paths — do not copy

- Setting scope differs across TS `settingScope()` (vault set, default app),
  Rust `SettingScope::of_key` (12-key app set, default vault), and onboarding's
  third map; no full TS↔Rust parity test exists.
- Workspace save writes v4 `vaultTree` alongside outer `treeExpandedFolders`/
  recents; live folders are `useVaultTreeStore.openFolders`, so inner
  `vaultTree.expandedPaths`/`sortOrder` is stale migration debt
  (`fileSortOrder` setting is live).
- Per-file editor view state flows through `setTabViewState` +
  `persistFileViewState` + `ViewStateRegistry` harvest + `open_note_bundle`;
  dirty/open ownership is split among `DocumentAuthority`,
  `EditorController.dirtyDocs`/`isPathDirty`, and `WorkingCopyRegistry`.
- `bootstrapSession`'s boot/session subscription store lives alongside
  `AppRuntime`; do not add a third lifecycle owner.
- Endpoint tables are reachable via `app.endpoints`, `useViewServices()`,
  `getViewEndpoints()`, `getSharedEndpoints()`, `getBootEndpoints()` (stateless
  wrappers over one transport); no new accessor.
- View/navigation metadata has hand-maintained lists (`ViewRegistry.
  NON_NAVIGATION_TYPES`, default dock lists, dock commands, ribbon); `outline` is
  listed in some docs/lists but is not registered.
- `commands.json` filtering removes undeclared IDs before
  `validateCommandDeclarations`, so stale manifest entries are not reported;
  validate the full manifest.
- Rust endpoint categories have hand-maintained duplicates
  (`CODED_ENDPOINTS` twins, TS `DIRECT_BINARY_COMMANDS`/`BYTE_COMMANDS`,
  `KNOWN_TRANSPORT_CODES`, legacy aliases) — do not extend casually.

## 10. Reuse triage — before creating anything

Search existing symbols/files first (`rg`, feature barrel, registry, GLOSSARY,
ADRs); reuse or extend the existing owner. A new module/component/hook/store/
service/global/registry requires written proof the existing interface cannot
express the need + the deletion test. New runtime/session/transport/event/
persistence owners require an ADR.

| Need | Use / extend |
| --- | --- |
| Vault read / mutation / save | existing Rust command + write lane / generated endpoint + shared hook pattern |
| New IPC endpoint | Rust command manifest/handler + generation scripts; never a separate transport |
| Open/create/switch vault action | `shared/session` (`switchVaultOrchestrated`, session actions) |
| New view or pane surface | `ViewDescriptor` + `app-shell/registrations.ts` (`registerBuiltinViews`) |
| New user action | `commands.json` + `commandDeclaration` + `ContributionHost` |
| New UI control | existing `packages/ui/src/components/ui/*` adapter (or add adapter + docs) |
| New shared hook/action | `shared/hooks` / `shared/actions` existing pattern (`useVisiblePathQuery`, etc.) |
| New state | hub-owned data or per-feature store only as projection; no mirror/sync store |
| New event / invalidation | existing `AppEventMap`/ingress topic; no second bus |
| New utility | `@workspace/utils`, `packages/ui/src/lib`, or canonical Rust leaf crate |
| New persistence | existing `WorkspaceDb`/`config.json`/vault-file tier; no new store without ADR |

## 11. Canonical docs & checks

- Rules [`CONVENTIONS.md`](./CONVENTIONS.md) · vocabulary [`GLOSSARY.md`](./GLOSSARY.md)
  · detail [`docs/conventions/frontend.md`](./docs/conventions/frontend.md),
  [`file-org.md`](./docs/conventions/file-org.md),
  [`rust.md`](./docs/conventions/rust.md),
  [`shared-utils.md`](./docs/conventions/shared-utils.md),
  [`testing.md`](./docs/conventions/testing.md),
  [`review-standards.md`](./docs/conventions/review-standards.md)
- Decisions/history [`docs/adr/README.md`](./docs/adr/README.md) + category
  indexes. `Status: proposed` with cost claims may already be landed — check
  code/implementation; `docs/agents/domain.md` explains ADR conflict reporting.
- Verify: `bun run lint` (context/architecture/budget/token/UI/workspace gates),
  desktop typecheck, bounded tests, behavioral probes for runtime changes.
