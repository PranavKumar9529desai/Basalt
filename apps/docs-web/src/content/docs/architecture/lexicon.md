---
title: "Workbench Lexicon"
description: "Quick orientation to the workbench terms, lifetimes and architectural vocabulary — anchored by the canonical GLOSSARY.md."
section: architecture
archetype: architecture
order: 3
group: "Architecture"
---
The canonical vocabulary is
[`GLOSSARY.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/GLOSSARY.md).
This page is a quick orientation to the workbench terms and where they live in
the current code.

| Term | Meaning | Current code |
| --- | --- | --- |
| **BasaltHost** | App-lifetime imperative owner created once by pure-TS `main.ts`; survives splash, vault switches, and recovery. Owns transport/endpoints, shared `app.events`, settings overlay, command/keybinding factories, chrome/theme/zoom, host overlays/notices/recovery, clipboard/DnD, WASM, `HostDevBridge`, and the lazy React escape root. | `apps/desktop/src/renderer/app-shell/basaltHost.ts`, `main.ts` |
| **VaultRuntime / AppHub** | Vault-lifetime owner constructed once per active vault before paint and disposed as a unit on switch/close. `AppHub` is the pure contract; it owns the vault client/tree, document authority, view state, workspace, views, plugins, search/graph sessions, recents, bookmarks, tags, and bounded presentation caches. It is a plain contract/object, never a React context. | `packages/app-api/src/host.ts`, `apps/desktop/src/renderer/shared/app/App.ts`, `apps/desktop/src/renderer/app-shell/appRuntime.ts` |
| **DocumentAuthority** | Sole owner of canonical-path document state: leases, dirty state, revisions/fingerprints, conflicts, single-flight saves, external-change subscription, and the one quit/vault-switch flush barrier. | `packages/app-api/src/document/authority.ts`, `documentPath.ts` |
| **workspace** | The top-level imperative workspace container and recursive layout tree: ribbon, left/right sidedocks, main area, and every leaf. The status bar floats over the workspace rather than occupying a grid row. | `features/workspace/core/Workspace.ts` |
| **split** | A `WorkspaceSplit` container dividing children along one axis with an imperative sash; `WorkspaceRoot` is the main split. | `features/workspace/core/WorkspaceSplit.ts` |
| **pane** | A `WorkspaceTabs` container inside the layout tree holding an ordered set of leaves and one current tab. | `features/workspace/core/WorkspaceTabs.ts` |
| **tab strip** | The header inside a pane holding its tabs, overflow button, and overflow menu. | `features/workspace/core/WorkspaceTabs.ts` |
| **leaf** | A `WorkspaceLeaf`: tab header plus stable `contentEl` rendering one registered view; owns id, view type, state, pin, and history. Moving a leaf reparents its DOM without remounting the view. | `features/workspace/core/WorkspaceLeaf.ts` |
| **sidedock** | A `WorkspaceSidedock`: collapsible left or right split host, itself a recursive vertical layout tree with a pointer width. | `features/workspace/core/WorkspaceSidedock.ts` |
| **ribbon** | The far-left quick-access bar whose dock toggles also act as drop targets for collapsed docks. | `features/workspace/core/WorkspaceRibbon.ts` |
| **active note** | The note in the most recently focused navigation leaf (`Workspace.mostRecentNavigationLeaf`); tool views with `navigation: false` never become the active note. | `features/workspace/core/activeNote.ts`, `Workspace.ts` |
| **workspace snapshot** | The clean v5 persisted layout/state envelope: `main`, `left`, `right`, `active`, `openFolders`, and `recentFiles`, with no legacy duplicate fields. Legacy snapshot migration is isolated in one module; corrupt snapshots recover to a safe layout without touching vault files. | `features/workspace/persistence/schema.ts`, `migrateToV5.ts` |
| **view** | A registered surface — one descriptor on `app.views`; a leaf renders a view in the main area or either sidedock. | `shared/app/ViewRegistry.ts` |
| **view descriptor** | The single registration record for a view type: stable `type`, native `createView` factory, `navigation`, placement/side/glyph, extensions/data mode, chrome flags, and optional preview. | `packages/app-api/src/views.ts`, `app-shell/registrations.ts` |
| **BasaltView** | Native lifecycle contract: `mount(containerEl, ctx)`, optional `updateState`, `onShow`, `onHide`, `getViewState`, and `dispose`. Mounted lazily once per stable leaf; stays mounted across moves and hides. | `packages/app-api/src/views.ts` |
| **ViewHost** | Vault-lifetime mount owner keyed by stable `leaf.id`; mounts native views on `leaf.contentEl`, delivers state/visibility updates, harvests view state through `ViewStateRegistry`, and disposes on close or type change. | `app-shell/viewHost.ts` |
| **ViewStateRegistry** | Passive view-state harvester used by `ViewHost` and `Workspace` for scroll/zoom/selection state saved before switches, closes, and flushes. | `packages/app-api/src/viewStateRegistry.ts` |
| **ContributionHost** | Scoped owner for feature/plugin commands, views, keybindings, context submenus, and manifests; rejects ID collisions and disposes contributions on unload. | `shared/services/ContributionHost.ts` |
| **OverlayHost / NoticeService** | Host-owned imperative overlay stack for modals, pickers, notices, recovery, transitions, and HUDs; `NoticeService` holds the signal-backed notice and recovery-toast state. | `app-shell/overlayHost.ts`, `nativeOverlays.ts`, `pluginOverlays.ts`, `shared/app/NoticeService.ts` |
| **VaultTreeIndex** | Versioned columnar tree read model decoded directly from BTRE tree bytes: typed columns, O(1) path lookup, ancestor-stack visibility, separate link-key rows/ranks, Rust-owned sorting, and copy-on-write metadata updates with a version signal. | `features/vault/lib/treeIndex.ts` |
| **VaultSession** | Atomically swapped Rust owner for one active vault: vault index, search state, `VaultDb`/`WorkspaceDb`, watcher, change publisher, and body cache. | `crates/basalt-napi/src/core/session.rs` |
| **WorkspaceDb** | Authoritative redb per-vault store at `.basalt/workspace.redb`: workspace snapshot v5 and recovery, `vault_settings`, bookmarks, file/folder view state, snippets, tag records, named workspaces, onboarding state, theme bundle, and recovery state. | `crates/basalt-napi/src/core/workspace.rs` |
| **VaultDb** | Disposable, rebuildable redb cache of vault-derived metadata in the app-cache directory, keyed by canonical vault path; notes on disk remain truth. | `crates/basalt-vault/src/db.rs` |
| **write lane** | The single note/asset mutation path: `commit`, `commit_batch`, `commit_delete`, and `commit_rename` with sorted per-path locks, CAS checks, rollback, and the ordered vault/search/recovery/Base tail. | `crates/basalt-napi/src/core/write_lane.rs`, `write_choke.rs` |
| **v5 frame** | Clean direct-port binary frame (32-byte header: magic, version 5, kind, flags, request id, `coreInstanceId`, `vaultEpoch`, JSON/binary lengths) carrying a small JSON envelope plus optional raw binary body. Rust frames and dispatches; Core forwards bytes. | `packages/platform/src/wire/directFrame.ts`, `directTransport.ts` |
| **app events** | The host-shared `app.events` bus fed by the single renderer ingress; framed v5 events and host topics are fenced by `(coreInstanceId, vaultEpoch)`/revision and dispatched to typed topics. Host listeners survive switches; vault listeners register on the runtime disposal store. | `shared/app/eventIngress.ts`, `shared/app/types.ts`, `shared/app/EventBus.ts` |
| **pull-on-read** | Visible views pull data on mount and on targeted invalidation; hidden or collapsed views fetch nothing. Continuous state uses `ReadonlySignal`; there are no mirror stores. | `shared/hooks/`, `packages/app-api/src/` |
| **HostDevBridge** | The one dev/bench-gated bridge for dev-only globals and probes; production uses a no-op bridge and product state never lives on `window`. | `shared/dev/hostDevBridge.ts`, `noopDevBridge.ts` |
| **vendor island / React escape root** | The single host-owned lazy React portal root used only by quarantined third-party React libraries: Excalidraw in `features/drawing` and XYFlow in `features/canvas`, mounted through native `BasaltView` adapters. Zero first-party React remains. | `app-shell/vendorEscapeRoot.tsx`, `vendorViews.ts` |

## Plugin terms

Plugins are WebAssembly components under `<vault>/.basalt/plugins/<id>/`
(`manifest.json`, `plugin.wasm`, and per-plugin `data.json`). The WIT contract
in `apps/plugins/sdk/wit/plugin.wit` is shared by the host and SDK; the
wasmtime host in `apps/plugins/host` enforces manifest capabilities, and
app-facing host ports live in
`crates/basalt-napi/src/core/plugins/ports/`. Plugin WIT/API and storage are
unchanged by the workspace architecture pass.

## Benchmark terms

A **surface** is a measurable entry (modal, view, leaf, or direct function); a
**tier** is a vault scale (for example 25k notes); a **phase** is one measured
step; a **rep** is one repetition; a **paired scorecard** publishes min–max
ranges from at least two runs per side. Rules live in
[`docs/conventions/performance-work.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/performance-work.md)
and
[`scripts/bench/README.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/scripts/bench/README.md);
committed archives live in
[`docs/benchmarks/`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/benchmarks).

