# 01 — Single-Source-of-Truth Authority Audit (All Domains)

> Every finding below was verified against source files in `crates/`,
> `packages/`, and `apps/desktop/src/`. Target owners reflect the locked
> architecture (ADR-0149–0153, spec #599). Deletions happen in the stage/ticket
> that owns the replacement; no new code may extend a legacy owner.

## Active Defects This Architecture Fixes

1. **Settings scope triple-contradiction:** TS `settingScope()` (vault set,
   default app), Rust `SettingScope::of_key()` (12-key app set, default vault),
   and `basalt-onboarding`'s third map disagree for ~25+ keys. No real
   TS↔Rust parity test existed.
2. **Core respawn desync & dropped indexing events:** Rust `GenerationSource`
   resets on Core respawn while `DirectTransport` generation advanced and
   ignored lower values; `indexing-progress`/`indexing-complete` carried no
   generation.
3. **Plugin delete/rename write-lane bypass:** `core/plugins/ports/vault.rs`
   calls raw `std::fs::remove_file`/`rename`, skipping locks, `VaultDb`, body
   cache, recovery, and Base notifications.
4. **Document / dirty / save / ViewState split:** `DocumentAuthority`,
   `EditorControllerRegistry`, `EditorController.dirtyDocs`,
   `WorkingCopyRegistry`, no-op `markTabDirty`, and three view-state paths.
5. **Leaked subscriptions/registries across vault switches:** untracked
   `viewServices.ts` subscriptions, `leafSearchTargetRegistry` outside `App`,
   `useVaultModalStore` not reset, module-global caches and paste/drag globals.
6. **Bookmarks dual-write divergence:** Rust read `.obsidian/bookmarks.json`,
   then ignored write errors while dual-writing `.obsidian` and `.basalt`;
   renderer kept a separate module-global snapshot/queue.
7. **React leakage and boot overhead:** pure-looking leaf packages transitively
   import React; preview chunks were prefetched 50 ms after boot.

## Target Ownership Map

### 1. Boot, Host & Vault Lifecycle

- **Host-lifetime `BasaltHost`** (`main.ts` / app-shell): one app-lifetime
  `DisposableStore` owning transport + generated endpoint tables, app event bus
  shared as `app.events`, settings service (app layer + replaceable active-vault
  overlay), command/keybinding factory instances + scopes + keydown listener,
  appearance/theme/zoom/window chrome, overlay/notice/recovery state, clipboard
  and file-drag services, lazy WASM runtime, boot failure screen, persistent
  transition overlay, `HostDevBridge`, and the single lazy React escape root.
  `earlyIpc` is a tiny boot-kickstart entry with one documented one-shot
  handoff consumed/deleted by the host.
- **Vault-lifetime `VaultRuntime` / `AppHub`**: vault client/session/tree,
  `DocumentAuthority`, `ViewStateRegistry`, workspace/drag/persistence, views/
  `ViewHost`, plugins/contribution registry, search service, graph session
  service, recents, bookmarks, tag records, vault-scoped caches, reset registry
  and disposal store.
- **Rule:** no module-level mutable state outside a host or vault owner; every
  vault service lives on `AppHub` or registers reset/disposal with the runtime
  reset registry. The active vault path exists only on the vault runtime/vault
  client session info; Main keeps a read-only mirror only for protocol
  containment/respawn.
- **Delete:** TanStack Router, `main.tsx`/route tree/`routes/`, `AppShell.tsx`,
  `WorkspaceHost.tsx`, `bootstrapSession`, `AppRuntime`, `ViewServices`/
  `PickerServices` stores and accessors (`useViewServices`,
  `getViewServices`, `usePickerServices`, `getViewEndpoints`,
  `getViewTransport`, `getSharedEndpoints`, `getBootEndpoints`), pending-boot
  stashing, route invalidation threading, and the StrictMode deferred-disposal
  workaround.

### 2. Transport, Generated Contracts & Fencing

- One v5 `DirectTransport` + one generated endpoint table set on
  `BasaltHost.endpoints`, passed to `AppHub` as the same instance. Rust owns
  framing, dispatch, argument parsing, typed coded errors, and response framing;
  Core is a byte forwarder; the TS decoder/reference dispatcher is a test oracle
  plus minimal addon-failure fallback.
- One Rust-owned `(coreInstanceId, vaultEpoch)` stamped on frames and every
  event, including indexing events. Handshake, stale-reply rejection,
  `set_vault` transition, and respawn adoption follow ADR-0153.
- All Rust-origin renderer events are framed v5 event messages on the direct
  port; Main receives only `active-vault` and `indexing-complete` over a
  lifecycle channel. No response-JSON snooping.
- **Delete:** hand-maintained `DIRECT_BINARY_COMMANDS`, `BYTE_COMMANDS`,
  `KNOWN_TRANSPORT_CODES`, `CODED_ENDPOINTS` twins, legacy string-matched error
  fallback, old v4 parsing path.
- **Gate:** generated clean-diff checks + JS-reference/Rust framing parity tests.

### 3. Documents, Dirty State, Autosave & ViewState

- `app.documents` (`DocumentAuthority`) is the **sole** owner for Markdown and
  non-Markdown documents: leases, baseline revision/fingerprint, dirty state,
  autosave debounce, single-flight CAS saves, conflicts, read flights, external
  change checks, and `flushAll()`.
- Editor controller registry only looks up live CM6 views for commands, focus,
  selection, and block-widget invalidation.
- `app.viewStates` (`ViewStateRegistry`) is the **sole** passive harvester:
  receives state through `ViewMountContext` providers on save/close/switch and
  flushes through the WorkspaceDb file-view-state path; no parallel map.
- **Delete:** `WorkingCopyRegistry`/`app.workingCopies`, `markTabDirty`,
  `pendingFileViewStates`, `EditorController.dirtyDocs`,
  `EditorControllerRegistry` save/dirty/timer machinery and module singleton,
  `noteIO` module-level flight singletons, `setTabViewState` parallel writes.
- **Gate:** absent-module checks + lint restricting note write endpoints to
  `DocumentAuthority`.

### 4. Settings & Scope Classification

- Single Rust-defined `SettingsSchema` with explicit `app`/`vault` scope and
  canonical default per key (zero wildcard fallback). Codegen emits
  `settings-schema.generated.ts`; TS/onboarding maps are deleted; UI specs cover
  every key bidirectionally.
- `BasaltHost.settings` owns the global app layer plus active-vault overlay
  (vault wins per key). `set` is optimistic, emits `settings:changed`, persists
  via Rust, and rolls back with a correction signal on failure. Bulk apply is
  only boot/import; vault switch replaces the vault overlay and removes stale
  vault keys. Lossless scope migration runs once with tests for every previously
  contradictory key.

### 5. Theme, Appearance, Zoom & Window

- One pure-TS `AppearanceController` on `BasaltHost` (disposed with host)
  subscribing to settings and `theme:bundle-updated`, unifying theme/contrast/
  accent/writing-voice/fonts/line-height/root font-size, `appZoom`, editor
  wheel zoom, and window-chrome state.
- `localStorage["basalt.theme"]` and `config.cached_splash_rgb` remain
  documented disposable pre-paint mirrors only.
- **Delete:** React `AppearanceEffects`, `themeSync.ts`'s `started` singleton,
  module-global `appZoom`.

### 6. Vault, Tree, Sorting & Open Folders

- `app.vault` owns session info, indexing snapshot, single tree pull flight,
  `treeReady`, and the versioned columnar `VaultTreeIndex` decoded directly
  from BTRE v4 (ADR-0153). Rust owns tree sorting and cached sort-order bytes.
- `openFolders` is explorer/workspace presentation state; sort order comes
  solely from `app.settings.get("fileSortOrder")`. Metadata patches update
  copy-on-write columns with a new version snapshot and signal notification.
- **Delete:** `refreshTree.ts` second flight cache, `activeSortOrder` global,
  `useVaultTreeStore` as vault-data owner, duplicate `pruneRestoredLeaves`,
  `FileTreeContainer` loader-data coupling, client-side sorting.

### 7. Workspace Layout & Persistence

- Imperative `Workspace` owns live geometry/tabs/leaves/history. One clean v5
  snapshot holds layout and UI state with no outer legacy recents/folded-folder
  duplicates and no stale inner `vaultTree.expandedPaths`/`sortOrder`.
- Legacy v3/v4 migration is isolated in one module. Corrupt/partial snapshots
  recover to known-good/default layout without deleting vault data.
- **Delete:** dual outer/inner snapshot fields; v4 emission as live schema.

### 8. Views, Navigation, Docks, Ribbon, Overlays & Plugins

- `app.views` (`ViewRegistry`) is the sole metadata source: native `BasaltView`
  contract primary; `navigation: boolean`, side, `defaultOpen`, dock/ribbon
  order, icon, capabilities, extensions, and previews live on `ViewDescriptor`.
  Legacy React components adapt only inside the temporary bridge.
- `ViewHost` drives lazy first-visible mount, mount-once lifecycle across moves/
  hides, `onShow`/`onHide`, view-state provider registration, and dispose on
  close/type change. One host-owned React escape root serves legacy/vendor
  components; its host elements are stable across reparent/hide.
- Imperative lazy `OverlayHost` owns modal/picker/notice stack, including
  settings/search/export/template/task/lightbox/recovery/plugin UI; mounts a
  remaining React modal only while open. Recovery modal state resets on switch.
- **Delete:** `NON_NAVIGATION_TYPES`, duplicate default dock lists, hardcoded
  ribbon metadata, module-global `leafSearchTargetRegistry`/`assetUrlCache`,
  React gating `Overlays.tsx` and `ViewServices`-based modals.

### 9. Commands & Keybindings

- `BasaltHost` creates typed `commands`/`keymap` instances via factories and
  passes them to `AppHub`; core contributions register once on the host;
  vault/plugin contributions register in a vault-scoped registry and dispose/
  reload on switch; context keys clear on switch.
- `commands.json` is validated one-to-one without pre-filtering, so stale or
  undeclared IDs fail checks.

### 10. Bookmarks, Notices, Recents, Tags, Search, Graph & Caches

- **Bookmarks:** vault-scoped service; redb `WorkspaceDb` table sole canonical
  store preserving nested groups/opaque fields, validating vault-relative paths.
  Legacy `.obsidian`/`.basalt` JSON read once only when table is empty, errors
  and invalid entries reported, source files preserved, no JSON writeback.
- **Notices:** host-owned notice service decoupled from plugins; plugin UI
  uses host notice/overlay services.
- **Recents:** unified `app.recents` owning file + template recents on one
  persistence path.
- **Tags:** vault-scoped tag-record service, no module snapshot/listeners;
  resets on vault switch.
- **Search:** vault-scoped hub service owning query calls, per-channel
  cancellation tickets, query/result lifecycle, and vault reset; UI keeps only
  local presentation state.
- **Graph:** vault-scoped service owns native graph session IDs, closes them on
  leaf close/view dispose, and Rust clears graph sessions on vault cancel/
  switch (fixing the `GraphSessionCache` gap). WebGL/worker state stays
  view-local.
- **Caches:** no generic frontend cache layer. Delete module-global
  preview/preview-trace/folder-view markdown thumbnail/search preview parse/
  drawing transclusion/editor note-embed caches and their service-store hook.
  Reusable caching lives in Rust Moka/redb/Tantivy; only bounded view-local
  derived presentation state (e.g. CodeMirror thumbnail/editor embed) survives
  if profiling proves necessary, disposed with the view/vault.
- **WASM:** lazy app-lifetime runtime on `BasaltHost` exposing readiness/error
  and injecting canonical link rules into the tree index; no module-level
  resolver installers or `setLinkKeyRules` globals.

### 11. Plugins, Write Lane & Dev Bridge

- Rust write lane exposes `commit`, `commit_batch`, `commit_delete`, and
  `commit_rename`; every first-party and plugin note mutation uses it.
  Raw `std::fs::{write,remove_file,rename}` on vault note paths is banned
  outside `write_lane.rs`/`write_choke.rs`.
- Plugin WIT/API and plugin-scoped storage stay unchanged. Plugin contributions
  are vault-scoped; crash/unload removes contributions and closes plugin UI.
- Dev/benchmark/agent globals (drawing bench state, React probes, TTI hooks,
  active drawing/editor globals, temp diagnostics) consolidate under one gated
  `HostDevBridge`; only the one-shot early-IPC handoff is a separate named
  consumed-and-deleted handoff. Production code reads host APIs; tests inject
  fakes.
- **Delete:** `window.__basaltLastPaste`, module-global clipboard/drag state,
  `pluginRuntime`/`pluginEventBus` globals, `activeRegistry`, `appRuntimeRef`
  globals, and ad-hoc `window.__basalt*` probes outside the bridge.
