# Basalt Glossary

Basalt is an Obsidian-class desktop Markdown workspace. This glossary is the
canonical vocabulary for its domain — the concepts humans and agents use to
describe vaults, notes, workspaces, plugins and the dev instruments agents use
to verify them. One concept, one word: the terms
below are reserved, and new synonyms are not introduced.

Definitions here describe concepts, not code. Reserved-vocabulary rules live in
[`CONVENTIONS.md`](./CONVENTIONS.md) §1, implementation detail in
[`docs/conventions/`](./docs/conventions/), and architectural decisions in
[`docs/adr/`](./docs/adr/).

Only the `sidebar` and `strip` _Avoid_ lines are lint-enforced (`no-sidebar-vocabulary`, `no-strip-vocabulary`); every other _Avoid_ line below is guidance.

## Workspace model

**workspace**:
The top-level desktop container governing one recursive, imperative layout tree: ribbon, left and right sidedocks, the main workspace area, and every leaf inside them. The status bar is a floating overlay on the workspace, not a grid row. Distinct from `WorkspaceDb`, the authoritative store of its persisted state, and from the `App` hub that owns it.

**BasaltHost**:
The app-lifetime imperative owner created once by pure-TS `main.ts`, surviving splash, vault switches, and recovery. Owns one `DisposableStore`: transport + generated endpoint tables, app event bus shared as `app.events`, settings service (app layer + replaceable active-vault overlay), command/keybinding factory instances + scopes + keydown listener, appearance/theme/zoom/window chrome, host overlay/notice/recovery state, clipboard/file-DnD, lazy WASM runtime, boot failure screen, transition overlay, and `HostDevBridge`. There is no React escape root. See ADR-0149 and [`ARCHITECTURE.md`](./ARCHITECTURE.md) §3.
_Avoid_: AppRuntime, route loader, React root, service locator, global singleton

**vault runtime** / **app hub**:
`VaultRuntime` (implementation) and `AppHub` (pure contract in `@workspace/app-api`) — the vault-lifetime owner constructed once per active vault before paint and disposed as one unit on switch/close. Owns `DisposableStore` + reset registry, vault/tree (`VaultTreeIndex`), `DocumentAuthority`, `ViewStateRegistry`, workspace/drag/persistence, `ViewRegistry`/`ViewHost`, plugin host + contribution registry, search, graph sessions, recents, bookmarks, tag records, and bounded presentation caches. It is a plain contract/object, never a React context. Internal vault wiring lives in `app-shell/appRuntime.ts` (`AppRuntime`, `getRegisteredAppRuntime`, implementing `VaultRuntime`) and `app-shell/viewServices.ts` (`ViewServicesBundle`, `createViewServices`); these are host/vault-scoped wiring names, not globals.
_Avoid_: global service locator, singleton vault runtime, second vault runtime

**app-api**:
`@workspace/app-api`, the pure TypeScript contract package below `features/`: canonical interfaces (`BasaltHost`, `VaultRuntime`/`AppHub`, service ports, `BasaltView`, `ViewMountContext`, `ViewDescriptor` metadata, event map, document/settings/workspace contracts, shared domain types) plus pure domain classes (`DocumentAuthority`, `ViewStateRegistry`, `EventBus`). Forbidden imports: React/JSX, UI/editor/views/commands/keybindings packages, features, app-shell. Client implementations stay in shared wiring behind its interfaces.
_Avoid_: contract bucket with runtime implementations, service locator

**view services** / **picker services**:
Retired per-vault global service locators (`useViewServices`, `getViewServices`, `usePickerServices`, `getViewEndpoints`, `getViewTransport`, `getSharedEndpoints`, `getBootEndpoints`, and their module stores) deleted in Stage 2. Views/controllers receive typed `ctx.app` capabilities or host/vault ports from `@workspace/app-api`; there are no module service stores. `PickerServices` remains a plain service type/object and `ViewServicesBundle`/`createViewServices` remain internal vault wiring in `app-shell/viewServices.ts`, passed explicitly to native view descriptors — never a global accessor.
_Avoid_: global service locator, module service store, boot services

**legacy view bridge** (retired):
Former typed, allowlisted compatibility surface (`LegacyViewBridge`) used during Stages 2–4 to adapt not-yet-migrated legacy React views. Deleted in Stage 4 along with `@workspace/views` and `reactEscapeRoot.tsx` (`check-ui-contract.mjs`).
_Avoid_: permanent compatibility layer, LegacyViewBridge, second service locator

**overlay host**:
The imperative, lazy host-owned stack (`app-shell/overlayHost.ts`, `nativeOverlays.ts`) for modals, pickers, notices, and recovery UI. Resets recovery/overlay state on vault switch and hoists modal pickers/conflict banners/context menus out of leaf containment. See ADR-0151.
_Avoid_: React `Overlays.tsx` gate, per-leaf modal root

**pull-on-read**:
The data rule that a visible view pulls `app.vault` / hub endpoint-derived data through the shared feature/secondary-read hooks when it mounts and when a targeted invalidation event names its data, instead of duplicating Rust state into a renderer store. Hidden and collapsed views fetch nothing.
_Avoid_: mirror store, eager cache, fetch-all

**push invalidation**:
The data rule that the owning authority for a domain pushes targeted invalidation events carrying identities or kind — Rust for vault truth, `Workspace` for layout/activation/visibility through the hub — and consumers pull current state on notification; no renderer store owns that truth.
_Avoid_: polling, renderer-owned vault cache, global change version

**split**:
A `WorkspaceSplit` container dividing its children along one axis with an imperative sash; recursive in `main`, `left` and `right`.

**pane**:
A `WorkspaceTabs` container in the layout tree — the geometry node that holds an ordered set of leaves. Panes live in the main area and inside either sidedock.
_Avoid_: group, panel, tab group (as a container name)

**tab strip**:
The container within a pane that holds its ordered tabs and the active-tab pointer.
_Avoid_: tabs (as a container name), tab bar, tab row

**tab**:
An open item in a tab strip.

**tab overflow**:
The state where a pane has more open tabs than its strip can show at once; the surplus tabs keep their place in the strip but are not drawn.
_Avoid_: tab culling, hidden tabs, clipped tabs

**tab overflow menu**:
The popover at the right end of a tab strip that lists every open tab in the pane plus its pane actions; the only place tabs hidden by tab overflow can be reached.
_Avoid_: tab switcher, tab list, dropdown, "show all tabs"

**leaf**:
A `WorkspaceLeaf`: one view host — its tab header plus content container — rendering one registered `view descriptor` (`BasaltView`) in any pane of `main`, `left` or `right`. The leaf owns stable `id`, `viewType`, `state`, `pinned`, `history` and its `contentEl`; a move reparents that DOM without remounting the view.
_Avoid_: editor type, content kind (a separate text-versus-binary classification), tab content

**view**:
A registered surface — one `view descriptor` on `app.views`; a leaf renders a view, and the same view may appear in the main area and in either sidedock.
_Avoid_: panel, sidebar tab, dock-only view

**view descriptor**:
The single registration record on `app.views`: stable `type`, primary native `BasaltView` factory/lifecycle, extension contract, chrome flags (`canRename`, `canToggleMode`, `canPin`, `closable`, `defaultOpen`, `keepAlive`), all placement metadata (side, `defaultOpen`, dock/ribbon order, icon), and `navigation: boolean` — false for tool views (File Explorer, Backlinks, Outgoing Links, Calendar, Bookmarks, Tags, Search, Recent files, Assets), which never take the active note target or `Escape` focus. All built-in views are native `BasaltView` descriptors; the legacy React component slot/bridge is retired. Replaces the former leaf-registry/dock-view split and duplicated dock/ribbon lists.
_Avoid_: leafRegistry, dock view registration, duplicated dock/ribbon metadata, component switch

**BasaltView**:
The native view lifecycle contract in `@workspace/app-api`: `mount(containerEl, ctx)`, `updateState?`, `onShow?`, `onHide?`, `getViewState?`, `dispose()`. Mounted lazily on first visibility by `ViewHost` once per stable leaf; stays mounted across tab switches, occlusion, and pane moves (`onShow`/`onHide` suspend/resume heavy engines); disposed only on leaf close or view-type change. `ctx.disposables` owns listeners/effects and `ctx` provides passive view-state provider registration.
_Avoid_: React component as primary descriptor shape, remount-on-move, per-pane root

**ViewHost**:
Pure-TS vault-lifetime service on `AppHub` that owns mounted `BasaltView` instances keyed by stable `leaf.id`, mounts them on `leaf.contentEl`, delivers state/update/visibility, harvests view state only through `ViewStateRegistry`, and disposes on close/type change.
_Avoid_: LeafPortalHost, per-leaf React root, view-service store

**signal**:
The single pure reactivity primitive in `@workspace/utils`: `signal`, `computed`, `effect`, `untrack`, `batch` with synchronous glitch-free propagation, lazy computed, equality guard, cycle detection/error, safe disposal during effects, cleanup integration with `DisposableStore`, error isolation, and no tracking outside a scope. DOM bindings (`bindText`/`bindAttr`/`bindClass`/`bindShow`/keyed list) live in `@workspace/ui` on top of it. Continuous state exposes `ReadonlySignal<T>`; discrete notifications stay on `app.events`.
_Avoid_: Zustand, second signal implementation, SolidJS signals, ad-hoc observable

**sash**:
The divider between workspace regions — either an interactive resize handle on a split or side dock, or a static chrome boundary (ribbon edge, tab strip rule, active-tab outline, status bar).

**self-healing normalizer**:
The invariant process that prunes empty panes, unwraps single-child splits and keeps partition fractions summing to one across `main`, `left` and `right`.

**drag shield**:
The transparent full-viewport veil the workspace `DragController` mounts for the duration of a pointer drag, stopping sandboxed iframes and editors from stealing pointer capture.
_Avoid_: drag mask, pointer blocker

**drop overlay**:
The single fixed-position overlay the `DragController` morphs between a narrow tab-insertion pill and a split-zone highlight box, so the destination is always visible before release.
_Avoid_: drop indicator, drop ghost

**fake target**:
The clone of a destination pane that the `DragController` slides into the post-split complement rectangle while the real pane is hidden, previewing the resulting geometry.
_Avoid_: split preview, drag preview pane

**React escape root** / **vendor island**:
The host-owned React escape root (`vendorEscapeRoot.tsx`) is retired and deleted. The only React left in first-party code is `features/drawing/excalidrawMount.ts`, the sole lazy leaf-local `React.createElement(Excalidraw)` adapter (zero JSX / `@vitejs/plugin-react`), mounted on stable per-leaf host elements so reparenting or hiding moves DOM without unmounting. A **vendor island** is that single lazy vendor leaf with documented agent coverage limits; host-owned shell chrome outside it remains agent-legible. Zero first-party React remains (`check-ui-contract.mjs`); Calendar runs natively on `@fullcalendar/core` and Canvas runs natively in Vanilla TS.
_Avoid_: LeafPortalHost, per-leaf React root, React in first-party code, multiple React roots

**canonical document authority**:
The principle that dirty state, title and disk synchronization are keyed by canonical path, keeping cloned tabs consistent. At runtime `DocumentAuthority` owns one `DocumentPath` state machine per canonical path — the single baseline revision and fingerprint, conflict state, one in-flight save and autosave timer shared by every lease of that path — plus the path registry, the one external-change subscription and the one quit/vault-switch flush barrier (spec #510).

**ribbon**:
The far-left quick-access bar; its sidedock toggles double as drop targets for collapsed docks.

**sidedock**:
A `WorkspaceSidedock` — the collapsible left or right host (short form: dock), itself a recursive vertical layout tree of panes and splits with a pointer width. Its content surface is the only concept permitted to carry the "panel" suffix.
_Avoid_: sidebar, side panel, dock group

**header band**:
The top row of the workspace grid.

**active note**:
The note open in the most recently focused navigation leaf (`Workspace.mostRecentNavigationLeaf`) — a leaf whose view descriptor declares `navigation: true`. Tool views never become the active note.

## Layout & rendering model

**layout tree**:
The recursive, imperative `Workspace` tree — `WorkspaceSplit` / `WorkspaceRoot` / `WorkspaceSidedock` / `WorkspaceTabs` / `WorkspaceLeaf` — whose `main`, `left` and `right` roots are all first-class and whose DOM is the geometry authority. The active leaf id lives on the `Workspace`.
_Avoid_: partition tree, flat pane, dock groups

**serialized layout tree**:
The persistence form of the layout tree: typed split / tabs / leaf nodes with stable ids, direction, optional dimension, `currentTab`, `stacked`, `pinned` and `{ type, state }`, validated before hydration.
_Avoid_: layout snapshot, serialized split tree

**workspace snapshot**:
The clean v5 envelope persisted in `WorkspaceDb` — layout tree, active leaf, pinned/stacked/tab state and workspace presentation state (explorer `openFolders`, recents, etc.), with no legacy outer duplicates (`treeExpandedFolders`, recents) and no stale inner `vaultTree.expandedPaths`/`sortOrder`. All v3/v4 migration is isolated in one explicit module; corrupt/partial snapshots recover to a known-good/default layout without deleting vault files.
_Avoid_: session state, workspace.json as live state, v4 snapshot as live, duplicate outer/inner fields, layout snapshot

**flat tree node**:
Legacy row wrapper from the old `FlatTreeNode[]` decode; replaced as the live model by columnar `VaultTreeIndex`. A `toFlatNodes()` compatibility adapter may exist only during migration.
_Avoid_: FlatTreeNode[] as live tree model, nodeMap, mappedNodes, virtual tree

**windowed projection**:
The bounded slice of flat tree nodes left after open-folder and depth filtering, handed to the virtualizer as the visible rows. Distinct from the editor's `preview window`, which bounds syntax-tree decoration work.
(code: `visibleNodes`, fed by `filterVisibleTreeNodes`, in `apps/desktop/src/renderer/features/vault/lib/visibleNodes.ts`)
_Avoid_: filtered tree, expanded tree

**windowed stack tabs**:
A pane mode (`WorkspaceTabs.stacked`) that interleaves each leaf's tab header as a sticky vertical spine with its pane in the horizontal track; every stacked leaf stays mounted and selection moves the track with cached geometry and compositor scroll, without per-scroll culling toggles.
(code: `stacked` on `WorkspaceTabs`, projected by the imperative tab strip)
_Avoid_: stacked group, horizontal carousel, sliding group

**reflow**:
The brief, single-beat motion of a keyed list's surviving entries from their previous slots to new slots when the ordered key sequence changes. Filtering, opening, closing and reordering are triggers of reflow, not separate motion concepts.
_Avoid_: filter animation, layout animation, reorder animation

## Command model

**command**:
A registered action with a stable `feature:action` id, a `name`, optional category and icon, and an `available` guard plus `action` handler; `commands.json` is the single source of truth for command IDs and metadata. Handlers are declared via `commandDeclaration`/`defineCommand` and contributed through `ContributionHost`. Distinct from host commands and from CodeMirror keymaps.

**keybinding**:
A hotkey bound to a command id or a plain action name, resolved under a `when clause` in a `keybinding scope`.

**command manifest**:
The static id-to-metadata catalogue declaring which commands exist; features and the shell attach callbacks to its ids at runtime. Distinct from the IPC `transport endpoint` table.
_Avoid_: commands.json (as the concept), command registry

**dual-phase command**:
The availability/execution split where `available()` gates palette visibility and `action()` performs execution; `execute` runs the availability check before any side effect.
_Avoid_: two-step command, guarded action

## Keybinding model

**when clause**:
A small typed-value boolean expression — `editorFocused`, `!modalOpen`, `viewMode == 'reading'` — compiled once into a closure against the keybinding context; a syntax error matches nothing.
_Avoid_: when-expression, keybinding condition

**keybinding scope**:
A node on the hierarchical scope stack owning its own hotkey-to-handler bindings; `isolate` stops unhandled keys from falling through to background scopes such as modals and palettes.
_Avoid_: keybinding layer, modal lock

**keybinding context**:
The mutable typed-value map that features update to describe current UI state and when clauses read; it lets the binding service gate hotkeys without importing features.
_Avoid_: context object, when state

## Note model

**note**:
A Markdown file in the vault, distinct from a canvas, drawing or board.
_Avoid_: doc, file

**vault**:
The root folder of notes. Distinct from the in-memory `vault index` and the `VaultDb` cache.

**frontmatter**:
The YAML block at the top of a note; syntactically the `YAMLFrontMatter` node, typed by the Rust-owned frontmatter model and replaced inline by the Properties widget.
_Avoid_: YAML header, metadata block

**frontmatter model**:
The structured result of parsing a note's frontmatter: typed entries, non-fatal diagnostics and an optional UTF-16 block span that gates incremental reparses.
_Avoid_: frontmatter syntax, YAML DOM

**frontmatter property**:
A single parsed key and value with UTF-16 key and value spans; its logical type is one of the six Obsidian types plus a link-aware text type.
_Avoid_: YAML key, metadata field

**frontmatter diagnostic**:
A non-fatal parse issue — malformed value, type mismatch or invalid YAML — that still returns the model so the editor can show the value and offer a fix without blocking typing.
_Avoid_: parse error, validation failure

**frontmatter blob**:
The versioned compact per-note frontmatter encoding stored in redb, with an append-only string pool shared across the vault's encoded frontmatter.
_Avoid_: frontmatter cache, resident frontmatter map

**frontmatter pool**:
The append-only string dictionary shared by the vault's encoded frontmatter keys and values, persisted with the frontmatter blobs. Distinct from the `string arena`, which holds note paths and graph symbols.
_Avoid_: shared string cache, note string arena

**frontmatter sink** / **frontmatter markers**:
The borrowed streaming event interface fed by the YAML fast path and fallback directly into an encoder or staging table without materializing intermediate key/value vectors; the markers are compact bitflags collected during that single parse (excalidraw, kanban, calendar, tldraw) so document classification and body projection never rescan the YAML header.
_Avoid_: YAML visitor, frontmatter AST, rescan markers

**wikilink**:
An inline `[[note]]` link; the source of graph edges and backlinks. Its syntax is a `WikiLink` node with `WikiLinkMark` delimiters, claimed before the base `Link` parser so `[[` is not stolen. In live preview the brackets are concealed while the caret is off it; a caret on it reveals the raw source in place with no beside-source copy.
_Avoid_: internal link, wiki-link token

**embed**:
A `![[...]]` or `![alt](url)` construct that renders another file in place—an `image embed`, audio/video/PDF, `drawing`, or `note embed`, or a fallback chip when unresolved.
_Avoid_: attachment

**image embed**:
An `embed` of a local or remote image. Unlike other embeds, it stays rendered at adjacent carets (`explicit reveal`), supports `object focus`, and shows a floating height-reserved `beside-source preview` during an `edit session`.
_Avoid_: attachment widget, media embed (when specifically naming image-only behavior)

**note embed**:
An `embed` of another note or one of its sections, rendered in place through a nested read-only reading surface. It uses `caret reveal` with an in-flow `beside-source preview`.
_Avoid_: transclusion, note preview

**backlink**:
An inbound wikilink to a note. Distinct from `backlink context`, the resolved mention with offsets.

**backlink context**:
A resolved mention carrying UTF-16 line and column offsets and an unlinked-mention excerpt, produced by matching raw link targets against link keys and aliases.
_Avoid_: grep-based backlinks, resolve-at-write-time

**inline title**:
The note title derived from its first heading; the rename surface. Its layout slot is the editor's scroll header.

**VaultPath**:
A canonical vault-relative path used as identity for notes and assets across the renderer and Rust core.
_Avoid_: absolute path on the wire, hand-parsed path

**link key**:
The canonical spelling table, with a precedence rank, that decides which wikilink forms name which file; shared by the renderer, resolver and rename rewriter.
_Avoid_: normalized link, per-surface resolution rules

**link key index**:
The lazily built vault map from `link key` spellings and aliases to rank-ordered note claimants, invalidated only when paths or aliases change; link queries and the graph snapshot reuse it instead of rebuilding claims.
_Avoid_: backlink cache, per-query claim table

**bookmark**:
A saved shortcut to a file, folder, search, heading, or a group of bookmarks, stored in the vault's redb `WorkspaceDb` bookmarks table (preserving nested groups/opaque fields, validating vault-relative paths). Legacy `.obsidian`/`.basalt` bookmark JSON is read once only when the table is empty, preserved untouched, with errors/invalid entries reported and no JSON writeback; explicit Obsidian export is a future command. (code: `BookmarkItem` in `features/bookmarks/types.ts`)
_Avoid_: bookmarks.json as live authority, dual-write bookmarks JSON, favourite

**HostDevBridge**:
The one dev/bench-gated host bridge for dev-only window globals/probes (benchmark hooks, React probes, drawing/bench state, TTI hooks, active editor/drawing diagnostics). Production code uses host APIs; tests inject fakes; the only separate global handoff is the one-shot early-IPC object consumed and deleted by `BasaltHost`.
_Avoid_: ad-hoc `window.__basalt*`, production state on window

## Storage model

**WorkspaceDb**:
The authoritative redb store for live per-vault state — workspace snapshot v5/recovery, named workspaces, `vault_settings` (validated against the Rust `SettingsSchema`), bookmarks, file/folder view state, snippets, `tag_records`, onboarding state, theme bundle, and recovery/web state — persisted at `.basalt/workspace.redb`. Legacy vault JSON is compatibility import/export only; legacy bookmark JSON is read once when the bookmarks table is empty and left untouched. App bootstrap config remains `config.json`; no JSON dual-write.
_Avoid_: workspace.json as a live store, bookmarks.json as live store, workspace cache

**settings schema**:
The single Rust-defined `SettingsSchema`: every key has an explicit `app`/`vault` scope and canonical default (zero wildcard fallback). Generated TypeScript `settings-schema.generated.ts` supplies the host settings client, `basalt-napi`, and onboarding; hand-maintained TS/onboarding scope maps are deleted. `set` applies optimistically, emits `settings:changed`, persists via Rust, and rolls back with a correction signal; bulk apply is boot/import only; scope migration is explicit/lossless.
_Avoid_: TS scope map, onboarding scope map, wildcard default

**VaultTreeIndex**:
The versioned columnar tree read model on `app.vault`, decoded directly from BTRE v4 bytes: typed columns (`flags`, `depth`, `childCount`, `mtime`, `ctime`), decoded string columns with one shared `TextDecoder`, O(1) path lookup, separate link-key row/rank storage (never packed/sorted integers), ancestor-stack visibility matching the visual filter, cached visible rows, Rust-owned sorting, copy-on-write metadata updates with version/signal notification, previous-index retention on malformed decode, and a temporary `toFlatNodes()` adapter. `openFolders`/sort order live outside the index.
_Avoid_: FlatTreeNode[] live model, client-side tree sort, mutable snapshot, packed rank/index

**VaultDb**:
The disposable, rebuildable redb cache of vault-derived metadata in the OS app-cache dir, keyed by canonical `VaultPath`; the note files on disk remain the source of truth.
_Avoid_: BSLT bincode dump, authoritative vault database

**vault index**:
The host's authoritative in-memory repository — `string arena`, link and tag graph, and asset index — hydrated from `VaultDb` on warm boot or rebuilt from disk on cold boot.
(code: `struct Vault` in `crates/basalt-vault/src/vault.rs`)
_Avoid_: cache, metadata_cache

**string arena**:
The single append-only interned string table in the `vault index` for note paths, note symbols and graph targets, identified by `NodeId`s shared with the graph. Distinct from the `frontmatter pool`.
_Avoid_: string cache, symbol map

**note record** / **packed note arenas**:
The `vault index`'s compact per-note row storing only spans into vault-wide packed arenas instead of owned strings and vectors. The packed note arenas hold encoded frontmatter bytes and unified-arena symbol spans for all notes, with bounded dead-space compaction.
_Avoid_: per-note metadata map, boxed note metadata

**write choke point**:
The mandatory contract for every backend note or asset write: register a self-write marker, do disk I/O, update the `vault index` and search state, then roll back the marker on failure. Its one implementation of the tail is the `write lane`.
_Avoid_: write-behind cache, ad-hoc `fs::write`

**write lane**:
The one implementation of the `write choke point` tail in `WriteState`: `commit` for one document save, `commit_batch` for an all-or-nothing multi-file content transaction, and `commit_delete`/`commit_rename` for guarded note deletion/rename — sorted per-path locks, one read/CAS/prepare pass before disk writes, rollback of written bytes on I/O failure, then batched `vault index`, `VaultDb`, search, recovery, body-cache, `body revision`, and Base-notification updates. Every first-party and plugin note mutation routes through it; raw `std::fs::{write,remove_file,rename}` on vault note paths outside `write_lane.rs`/`write_choke.rs` is banned.
_Avoid_: write queue, generic filesystem transaction, per-note tail, raw fs note mutation

## Asset model

**vault format table**:
The single sorted extension-to-capability table declaring what an extension is, where it opens (`in-app` or `system`), and which vault surfaces include it (graph, full-text index, quick switcher, link completion), with a generated TypeScript copy for the webview. Supersedes the narrower `asset format table`.
_Avoid_: MIME map, extension registry, asset format table

**asset kind**:
What a format *is* for icons, grouping and viewer choice — image, audio, video, pdf, document or other — independent of where it opens.
_Avoid_: file type, asset class

**surface**:
The destination class of an asset format: `in-app`, where a registered view renders it, or `system`, where the OS default handler opens it as a first-class outcome. Other glossary uses of "surface" are not this term and must be qualified.
_Avoid_: bare "surface", viewer mode

## Native bridge model

**native addon**:
`libbasalt.node`: the in-process Rust core built with napi-rs/Node-API that statically links the domain crates, runs in the core process, and exposes `invoke`, binary snapshots and events to Electron.
_Avoid_: Tauri-style commands, backend, embedded runtime

**core process**:
The Electron utility process hosting the native addon, so indexing, search and snapshot construction never share the main loop; a crash is isolated and respawned.
_Avoid_: main process, renderer process

**preload bridge**:
The `window.basalt` surface exposing `invoke`, `listen` and `platform`, and relaying the `core port`; it is the raw host object underneath the `platform bridge`.
_Avoid_: Tauri bridge, IPC adapter layer

**command router**:
The single transport seam: the renderer calls `invoke(cmd, args)`, the router resolves the name against the generated `transport endpoint` table, runs it under panic isolation and serializes errors onto the wire; bulk binary payloads use the `core port`.
_Avoid_: raw `ipcRenderer.invoke` in features, Tauri command

**core port**:
The single direct v5 `MessagePort` brokered between the core process and renderer through preload. Carries all RPC request/response/error frames plus framed event messages (`DirectFrameKind.Event`), with a bounded pre-attach buffer/latest-stage replay and a replaceable `activePort` (HMR/reload closes/detaches the old port). Rust owns framing/dispatch/coded errors; Core is a byte forwarder. A core restart settles in-flight calls with `core_restarted` and adopts the new identity.
_Avoid_: ipcMain binary channel, slice-paged streaming, v4 frame path, Main event detour

**session identity**:
The Rust-owned fencing pair `(coreInstanceId, vaultEpoch)` stamped on every v5 frame and every event, including indexing events. `coreInstanceId` is generated once per Core process; `vaultEpoch` increments on every session switch/clear. A bootstrap/activation handshake informs the renderer; requests carry expected identity, responses carry current identity; `set_vault` transitions old→new in one response; stale replies reject with `stale_generation`; port replacement adopts the new core id and emits `vault:reset{reason:"core-respawn"}`. A new `coreInstanceId` is never rejected as `< oldGeneration`.
_Avoid_: DirectTransport.generation, eventIngress.generation, SessionEpoch (ambiguous), separate renderer epoch counters

**binary-body endpoint**:
A generated v5 endpoint response kind (used by `open_note_bundle`) carrying tiny metadata JSON (revision/view state) plus a raw binary sidecar. The note body is raw UTF-8 from disk/Rust cache via `Arc<str>`/bytes with no owned `String` clone and no JSON escaping/parsing; invalid UTF-8/file errors are coded errors. `open_note`/`open_note_with_rev` stay JSON for small callers.
_Avoid_: JSON-encoded markdown body, owned content clone in open_note_bundle

**host adapter**:
The Electron-main façade for OS concerns — dialogs, shell, clipboard and window chrome — serving `host_*` commands; it is TypeScript, not part of the Rust core.
_Avoid_: runtime adapter, Tauri API, Rust host façade

**platform bridge**:
The typed package-level transport — `invoke`, `listen`, clipboard, shell and window façades — that selects an Electron or Web implementation at load time and is the only host surface features may use; the `preload bridge` is the raw object underneath it.
_Avoid_: platform adapter, IPC adapter layer

**transport endpoint**:
The wire-level identity of an `invoke` target: a frozen, never-reused numeric id plus a name and kind — query, bulk or host — served from the generated endpoint table.
_Avoid_: endpoint id (as a separate concept), IPC route

**host command**:
An `invoke` target served by Electron main for a single OS concern the renderer cannot perform — dialogs, shell, clipboard, window chrome — routed to `handleHostCommand` rather than the Rust core.
_Avoid_: OS command, main-process command

**asset protocol**:
The privileged, unsandboxed `asset://` scheme registered by the host so the renderer can load vault media; paths use a `localhost` authority sentinel and per-segment encoding.
_Avoid_: file:// URL for vault media, widget:// URL

**app events**:
The host-shared event bus (`app.events`) and its single renderer ingress (`shared/app/eventIngress.ts`): framed v5 direct-port events and host topics are fenced by `(coreInstanceId, vaultEpoch)`/revision, classified once, and dispatched to typed `AppEventMap` topics. Host listeners survive vault switches; vault listeners register on the runtime disposal store. Views pull on visible mount/targeted invalidation; components never install raw vault listeners. Supersedes `AppEventBridge` (ADR-0139/0149/0153).
_Avoid_: event bus (as a second owner), second bus, raw `vault://batch-file-changed` listener, AppEventBridge, platform listen for vault events

**ingress reset** / **ingress epoch**:
The vault-switch/Core-respawn reset fence. `vault:reset` invalidates all cached/inflight renderer state and bumps the ingress reset counter carried on reset/dropped payloads so late events from a superseded vault/core fence out (`stale-ingress-epoch`). Distinct from `session identity`, the Rust-owned `(coreInstanceId, vaultEpoch)` stamped on every frame/event.
_Avoid_: session identity, generation (for this counter), revision

**ChangePublisher**:
The session-owned coalescer that turns committed mutations and watcher batches into one revisioned `VaultChangeBatch`, dropping batches from stale generations.
_Avoid_: watcher publisher, generic event emitter

**VaultChangeBatch**:
The wire contract for change notification: changed paths coalesced into one generation-and-revision envelope on `vault://batch-file-changed`; owners derive relevance from its changes.
_Avoid_: vault://file-changed, pane snapshot

**generation**:
The Rust-internal session-lifetime stamp — an atomic counter plus unforgeable token in `GenerationSource`/`GenerationToken` — that lets superseded lanes detect staleness and be dropped instead of clobbering the active vault. Renderer/wire fencing uses Rust-owned `session identity` `(coreInstanceId, vaultEpoch)`, not a separate renderer generation counter.
_Avoid_: session identity, wire epoch, version, revision

**v5 frame**:
The clean direct-port framing that replaces v4 outright (renderer and Core ship together): header fields magic, version, kind, flags, request id, `coreInstanceId`, `vaultEpoch`, JSON length/body presence, and explicit event frame kind; payload is small JSON plus optional raw binary body. Rust owns framing/dispatch/argument parsing/coded errors/response framing; Core forwards bytes; TS decoder/reference dispatcher is only a test oracle/minimal addon-failure fallback.
_Avoid_: v4 parser path, Core JSON parse/stringify, Main response snooping

**VaultSession**:
The atomic-swapped owner of all resources scoped to one active vault — `vault index`, search state, both databases, watcher, change publisher and body cache — replaced as a unit when the generation changes.
_Avoid_: AppContext, active vault holder

## Boot & session model

**two-tier boot**:
The startup design that branches once on cache state: a warm vault returns immediately while hydration and indexing run on a background lane; a cold miss gives that lane the walk and fused indexing.
_Avoid_: parallel booting, two-tier launch

**preboot lane**:
The host-side lane started at native-core init that claims the boot stage and runs boot in parallel with webview/renderer startup.
_Avoid_: PREBOOT mutex, parallel boot

**boot stage**:
The generation-stamped readiness state, booting to ready, that commands read and only the owning boot lane writes.
_Avoid_: cache-ready event, handshake, PREBOOT slot

**warm boot**:
The startup path when the redb lookup hits: the note count comes from the cache header and the tree is rebuilt from redb with no filesystem walk, while a background lane installs search and runs an mtime sync.
_Avoid_: bincode cache, cache-backed startup, warm start

**cold boot**:
The startup path when the redb lookup misses or a cache load fails: a background loader walks the vault, publishes the tree bytes and runs fused indexing; the only path permitted a file-tree skeleton.
_Avoid_: cold start, full scan, cold index

**early IPC**:
Firing the `boot` and `get_vault_tree` invokes from the document head through a tiny separate boot-kickstart entry and one documented one-shot handoff object, consumed and deleted by `BasaltHost`, so a warm vault's tree bytes are ready at first paint without a router/React entry.
_Avoid_: preload boot, prime IPC, `window.__BASALT_EARLY_IPC__` as persistent state

**fused indexing**:
The cold-path indexer that parses each file once and feeds all derived structures in a single pass off the IPC thread.
_Avoid_: full index, reindex

**mtime sync**:
The background reconciliation pass, seeded with the `file stamp`s stored in redb, that reparses only files changed while the app was closed and reconciles search and assets. Each file's current stamp is compared with the cached one by `!=`, never second-granularity mtime `>`.
_Avoid_: file watcher, stale-while-revalidate

**onboarding**:
The first-run import of supported Obsidian vault settings: a plan is built and shown for confirmation, then applied, dismissed, or skipped.
(code: `plan_import` in `crates/basalt-onboarding`; `features/onboarding`)

## Tag model

**tag**:
A `#tag` token in a note. It has no syntax-tree node — the editor finds it with a decoration mark and resolves it through the `tag key`.
_Avoid_: hashtag, tag node

**tag key**:
A tag's canonical identity — normalized, lowercase and slash-separated. The spelling in a note is display data.
_Avoid_: normalized tag, canonical tag

**tag segment**:
One slash-delimited component of a tag key.

**child tag**:
A tag key that extends another.
_Avoid_: subtag, nested tag

**tag pattern**:
A parsed tag search operand: subtree, descendants or leaf.

**tag query**:
A parsed search expression made up of tag patterns.

**tag index**:
The derived in-memory tree of tags, their counts and their reverse mapping to notes.
_Avoid_: tag cache, tag registry

**tag record**:
User-owned data for a tag — display casing, colour, description and pinned state.
_Avoid_: tag metadata, tag settings

**tag view**:
The dock view that lists tags.

**tag browser**:
A tag view scoped to notes rather than tags.

## Task model

**task**:
A checkbox line carrying signifiers, with the status written as one of the `task status` characters.

**task status**:
The checkbox character of a task — `[ ]`, `[x]`, `[X]`, `[/]`, `[?]` or `[-]` — re-emitted as the built-in `Task` and `TaskMarker` tree nodes so every consumer keeps working.
_Avoid_: checkbox state, task marker

**signifier**:
An emoji marker on a task line — priority, date, recurrence, id or dependency. Emoji is the data format, not the rendered glyph.

**kanban board**:
A note whose frontmatter declares it a board.

**daily note**:
A dated note opened from the `daily-note calendar` or by command.

**periodic note**:
A dated note for a recurring period — weekly, monthly, quarterly, or yearly, with next/previous navigation — opened by the `periodic:` commands. Distinct from the single `daily note`.
(code: `periodic:` commands in `commands.json`; `features/templates/periodic`)

**template**:
A reusable note body (with optional frontmatter) inserted into a note, expanding `{{title}}`, `{{date}}`, and `{{time}}` variables.
(code: `features/templates`, `TemplateContext`/`SplitTemplate` in `features/templates/types.ts`)

**daily-note calendar**:
The right-dock mini-calendar view (`daily-calendar`) that surfaces daily-note activity and opens daily or weekly notes. Distinct from the `calendar leaf`.
_Avoid_: full calendar, event calendar

**calendar leaf**:
The full-pane Month / Week / Day / Events scheduler leaf (`calendar`) backed by a `calendar-plugin: calendar` note holding a fenced `ics` block. Distinct from the `daily-note calendar`.
_Avoid_: daily-note calendar, dock calendar

## Query model

**DQL query**:
A fenced dataview block that runs a query against the vault; the `dql` block-widget kind renders its results.
_Avoid_: SQL

**query value**:
The wire-level typed column value — text, number, list, null and three-valued logic — shared by the table engine, DQL results and Bases. Distinct from the evaluator's richer `runtime value` and from a frontmatter `property type`.
_Avoid_: TypedValue, runtime value, evaluator value

**query plan**:
The parsed DQL AST — query type, projected fields, an optional FROM `source filter`, ordered `data command`s and a `WITHOUT ID` flag — that the `table engine` walks.
_Avoid_: DQL AST, SQL execution plan

**data command**:
One ordered `WHERE | SORT | GROUP BY | FLATTEN | LIMIT` step of a `query plan`; commands execute in written order, so a limit before a sort limits first.
_Avoid_: query step, pipeline stage

**source filter**:
A FROM-clause predicate — tag, folder, incoming or outgoing link, and/or/not — evaluated against the vault index before any `page row` is materialised.
_Avoid_: where clause, search query

**page row**:
The per-file query projection — path, tags, links, embeds, backlinks, decoded frontmatter and optional size and times — materialised for DQL and Bases evaluation.
_Avoid_: query row, result row

**table engine**:
The Rust pipeline that parses DQL, pushes sources and predicates down, materialises `page row`s, executes `data command`s in order and dispatches to TABLE, LIST or TASK rendering.
_Avoid_: SQL engine, search engine

## Bases model

**base file**:
A vault asset in the Bases YAML format declaring views, filters and formulas; it is never a note and never enters the graph or full-text index, though it appears in the file tree and suggest index (quick switcher and `[[` completion).
_Avoid_: base document, Obsidian base, base token

**base leaf**:
The leaf that renders a `base file`, showing one `base view` at a time.
(code: no `BaseLeaf` symbol — `createBasesView`/`mountBasesView` in `features/bases/components/native/basesView.ts`, registered as a view)
_Avoid_: folder leaf, base panel

**base view**:
One named view entry of a base file — `cards` (default), `table`, `list`, or `kanban` — with its own filter, sort, group, summaries and layout data-bag; the first view in document order is the default.
_Avoid_: dock view, leaf view

**base layout definition**:
A declarative layout adapter (`cards`, `table`, `list`, `kanban`) declaring its identity, configurable view-option descriptors and renderer behind one Base controller seam.
_Avoid_: layout switch, view type branch

**base property**:
A column or card field candidate available to a base view, drawn from the built-in `file.*` properties, vault-wide frontmatter properties, task properties and inline task fields (task row source), or `formula.*` definitions, optionally with a display name.
_Avoid_: Properties widget, YAML key

**base result**:
The viewport row window, columns, groups, summaries, vault property catalog and honest counts produced for one `base view`.
_Avoid_: base page, table dump

**base query session**:
A `VaultSession`-owned cached query pipeline for an active base view that updates incrementally on vault changes and serves viewport row windows on demand without manual pagination.
_Avoid_: paged base query, query cache, full-vault rescan

**base property mutator**:
The canonical Rust frontmatter mutation surface that applies single-note or batch typed property edits with key-scoped undo and open-tab coordination; a thin Bases-facing surface over the `note mutator`.
_Avoid_: frontmatter string splitter, cell editor writer

**note mutator**:
The pure-Rust, I/O-free structured mutation engine (`basalt-mutate`): one scan of a note into a logical overlay over frontmatter, inline fields and task lines, cumulative ordered edits with per-mutation undo payloads, and one byte-patch materialization. Shared by Bases, Tasks, Kanban, Calendar and future write-backs.
_Avoid_: frontmatter splitter, per-edit reparse, mutator crate per surface

**value options**:
The ordered set of suggested values presented while editing one base property: canonical values first where the property's value set is closed, then values observed in the current rows, with free-text entry still allowed where the set is open.
_Avoid_: autosuggestion list, dropdown values

**cell editor**:
The in-place control that edits one base property cell, committing through the base property mutator into the note mutator without remounting the row or jumping scroll.
_Avoid_: cell writer, inline form

**bulk apply**:
One property mutation applied to many row keys at once — a single cell is the one-row case — reporting applied and refused rows rather than failing silently.
_Avoid_: batch edit, mass update

**config patch**:
A typed, explicit description of a change to a base file or one of its views — including global/view filters, layout type, data-bag options, formulas and property metadata — applied atomically by Rust; an omitted field leaves a setting unchanged and an explicit null clears it.
_Avoid_: YAML patcher, toolbar state write

**column kind**:
The coarse rendered type of a Bases column — text, number, date, bool, link, list or other — inferred from property values.
_Avoid_: cell type, column type, query column

**base formula**:
A named expression in a base file, lowered through the shared DQL expression pipeline and bound as `formula.<name>` so columns, filters, sorts and groups see identical values; cycles fail before any row is evaluated.
_Avoid_: table formula, TBLFM formula

**base filter**:
A base (`All views`) or view (`This view`) row-selection expression — a string or a recursive `and`/`or`/`not` (NOR) tree — lowered into the shared DQL AST; its flattened rules also drive new-item creation and drag-adoption.
_Avoid_: search filter, source filter

**base sort**:
A per-view property and direction ordering result rows, with empty values always sorted last regardless of direction.
_Avoid_: search sort order

**base group**:
Single-level bucketing of result rows by one property's value, with an explicit group order controlling bucket order and visibility.
_Avoid_: tag group, group-by command

**base summary**:
A per-column footer aggregate over the column's `values`, either a built-in aggregate formula or a custom formula from the base's summary map.
_Avoid_: query summary, table total

**view config**:
The typed per-view projection of a base file's editable settings; toolbar edits go through the Rust config patcher and view state lives in the leaf, never in localStorage.
_Avoid_: editor settings, workspace snapshot

**base file text**:
The raw YAML text of a base file, preserved byte-for-byte across parse and save so unknown keys, order, quoting and comments survive.
_Avoid_: source mode, block source, data-bag, base source

**row source**:
What the rows of a base view are made of: file rows (one per vault file) or task rows (one per task line in a note). The row source is base-level — every view in a base file shares it — and switching it seeds default columns only into views that still carry a default order.
_Avoid_: source mode, base source

**identity property**:
The one base property that names a row for the current row source — `file.name` for file rows, the task text for task rows. Every layout titles a row by its identity property; other properties are context or detail.
_Avoid_: title property, primary column

**data-bag**:
The per-view bag of layout options (`cardSize`, `image`, `imageFit`, `imageAspectRatio`, `rowHeight`, `columnSize`) and unrecognised keys kept verbatim so a base file round-trips settings the typed config does not consume.
_Avoid_: view config, metadata bag

**folder view**:
The dedicated folder-browsing surface and peer Rust crate (`basalt-folder-view`) showing a single folder's immediate notes, assets, and subfolders in `cards` (default) or `list` layout, with per-folder state (`FolderViewState`) persisted machine-local in `WorkspaceDb` rather than writing `.base` files into the vault.
_Avoid_: folder base, folder page, Grid

**folder leaf**:
The leaf that renders a `folder view` for a `folder://` path (registered view type `"folder"` in `features/folder-view`).
_Avoid_: folder base, folder page, Grid

**manual order**:
A per-folder custom entry sequence keyed by vault-relative path, placing tracked entries first in stored order and appending untracked entries at the end — a `folder view`-only concept, no longer shared with Bases or task row sources.
_Avoid_: custom order, pinned order, child-name order

## Knowledge model

**graph**:
The network of links between notes.

**graph session**:
A `VaultSession`-owned live graph instance scoped to one open graph `leaf`, holding its filtered subset, local neighborhood, color-group matches and Rust `basalt-graph` layout state (classic or Morton-ordered ForceAtlas2 + SIMD) directly against the `vault index`.
_Avoid_: graph worker, simulation handle, full-graph renderer cache

**graph node type**:
The fill role a graph node draws — note, tag, attachment, unresolved or focused.
_Avoid_: glyph, silhouette

**graph series**:
The derived categorical hues used by the tag, folder and cluster colour modes.
_Avoid_: palette, colors

**canvas**:
A spatial note in the JSON Canvas format.
_Avoid_: viewport

**node**:
A persisted canvas entity — text, file, link or group. Distinct from a card and from an editor syntax node.

**card**:
The rendered panel for a canvas node.

**ghost**:
The uncommitted preview shown during a canvas connect or widget drag.

**scene**:
The full canvas runtime surface: its state, save funnel and verbs. The Excalidraw equivalent is drawing scene JSON, not this concept.
_Avoid_: drawing scene

**guideline**:
The alignment line shown while dragging a card near other cards.

**snap**:
The settled position adjustment and guideline trigger during a canvas drag.

**drawing**:
A note in the Excalidraw format.

## Indexing & search model

**index**:
Any derived, rebuildable projection of vault files; the note files on disk are the only source of truth.
_Avoid_: "the index" as one thing, calling the `vault index` a cache

**full-text index**:
The Tantivy BM25 index over note bodies, titles and tags, persisted in the app-cache dir and incrementally updated with an idle-timer commit.
_Avoid_: milli, simsearch, Tantivy for filenames

**quick-switcher index**:
The on-demand candidate view behind the quick switcher and `[[` completion, derived from the `vault index` through the `suggest index`; there is no persistent filename index, Nucleo index or switcher cache.
_Avoid_: fuzzy search index as an umbrella, Tantivy for filenames

**suggest index**:
The single matcher behind the quick switcher and `[[` autocomplete: the `vault index` supplies candidates and this module owns matching and ranking.
_Avoid_: autocomplete scanner

**SearchState**:
The session-owned engine owning the `full-text index` and its idle-commit policy; it must be installed before any search command is callable. It holds no filename or quick-switcher index.
_Avoid_: search engine as a synonym for Tantivy alone, quick-switcher index

**bulk ingest**:
The cold-index search write mode: Tantivy enters a transient multi-thread writer with segment merging deferred to one final commit, skips redundant delete terms on an empty index, and aborts without committing when the session generation changes while concurrent live edits still win.
_Avoid_: batch commit, per-doc commit

**text extractor**:
The single stage that projects a supported built-in leaf (markdown text, or PDF/Office bytes) into verbatim text units tagged with their `search anchor`, used identically by boot and watcher indexing. Plugin leaves are not projected by it.
(code: `project()` / `Extraction` in `crates/basalt-doc-text/src/project.rs`)
_Avoid_: document projector, per-kind body preparer

**query matcher**:
The single text-matching ruleset shared between the `full-text index`, backend snippet highlighting, and live cross-leaf highlighting, supporting both search-query and exact-phrase modes with UTF-16 ranges.
(code: `TermMatcher` in `crates/basalt-search/src/tantivy/snippets.rs`)
_Avoid_: snippet matcher, fuzzy highlight fallback

**search anchor**:
The typed, leaf-native address of a search hit—title, frontmatter property, source line, PDF page/line, canvas node/edge, drawing element, kanban card/lane, or plugin entity id—never overloaded onto `lineNumber`.
_Avoid_: synthetic line 1, line-0 placeholder

**leaf search target**:
The per-leaf adapter contract (`reveal(focus)` and `highlight(matcher)`) that lets search preview, tab opening, and cross-leaf highlighting locate and mark hits in any leaf without string-guessing.
_Avoid_: pickFocus, preview-focus heuristic

**zero-AST metadata scan**:
The Rust byte-level extraction of frontmatter, links, embeds, tags and tasks with no CommonMark AST; it feeds the `vault index` and search with opaque strings, not tree nodes.
_Avoid_: full AST parse on the index path, Rust AST parse

**asset index**:
The `vault index`'s registry of non-note files with deferred hashing, embed back-references and its own revision folded into cache keys.
_Avoid_: attachment cache, media index

**graph snapshot**:
The revision-cached projection of `vault index` state and the current tree into graph nodes, edges and node metadata for native graph sessions; layout physics runs in Rust (`basalt-graph`) inside the `graph session`, not in a renderer force worker.
_Avoid_: graph walk of the filesystem, slice-level paging, force worker

**vault graph revision**:
The split revision triple — note, link and asset revisions — keying tree and graph snapshot caches; distinct from `generation` (liveness) and the batch revision (delivery order).
_Avoid_: graph version, generation

**document revision**:
The MD5 hex digest of a document's on-disk bytes at load or last save — returned by a successful save and sent back as the expected revision the next save compares under the per-path write lock; distinct from `generation` (session liveness), the batch revision (delivery order) and `vault graph revision` (cache keys).
_Avoid_: file version, etag

**per-note revision**:
The `Vault` counter bumped by every mutation of one note's metadata (add, replace, remove); Bases fingerprints rows on it and syncs only the changed notes instead of hashing counts or rebuilding all rows (ADR-0140 §15).
_Avoid_: note version, content hash

**body revision**:
The session-wide counter bumped once per committed body write; revision-keyed backlink and outgoing-link caches include it so a write invalidates them. Distinct from `document revision` (per-file MD5) and `per-note revision` (metadata counter).
_Avoid_: content version, edit counter

**file stamp**:
The exact on-disk identity of a file for staleness checks: `(mtime_ns, size)` from the filesystem metadata, stored in `VaultDb` alongside the note row in the same transaction that writes the note. Compared with `!=`, never second-granularity `>` (ADR-0140 §16).
_Avoid_: mtime cache, file version

**file watcher**:
The folder-watched filesystem watcher that registers visible directories individually (non-recursively), re-registers newly visible folders, skips dot and `node_modules` trees, and debounces bursts into one batch callback.
_Avoid_: recursive watcher, debounce, coalescing as standalone terms

## Picker model

**file picker**:
An overlay that narrows a set of vault candidates to one and hands it back to the caller. Its chrome, ranking and keyboard behaviour are shared; the candidate set and the action on confirmation belong to the caller.
_Avoid_: importer, chooser, file dialog

**quick switcher**:
The app-wide file picker for opening a vault path. It ranks openable vault entries (notes, base files, PDFs/Office documents, and plugin-claimed leaves) through the suggest index and prioritises recent paths when the query is empty.
_Avoid_: go-to-file dialog, file search modal

**searchable picker**:
The bounded, collision-padded popover picker with integrated search/create input, optional multi-select checkboxes, drill-down sub-views and pinned footer actions shared across Bases and workspace menus.
_Avoid_: unbounded dropdown, ad-hoc filter menu

## Editor architecture

**single Lezer grammar**:
The one parser configuration folded from every `SyntaxManifest` and used by edit, reading, preview, export and tests; there is no second frontend rendering parser.
_Avoid_: editor grammar, second parser

**syntax registry**:
The catalogue in `packages/editor` holding one `SyntaxManifest` per Basalt syntax, folded into the single grammar; distinct from the block-widget, glyph and view registries.
_Avoid_: grammar table, extension list

**SyntaxManifest**:
One row of the `syntax registry`: a stable id, the node names it addresses, optional custom grammar for a base-parser collision or gap, delimiter marks to hide, and fixture documents proving coverage.
_Avoid_: syntax declaration, grammar entry

**syntax node**:
A positioned instance in the syntax tree, with a span and a `node name`; the single structure every editor syntax consumer reads. Distinct from a canvas or graph node.
_Avoid_: AST node, tree element

**node name**:
The Lezer identity of a syntax node — a string such as `WikiLink`, `FencedCode` or `YAMLFrontMatter` — used as the key in manifests and dispatch. Distinct from a graph node type.
_Avoid_: node class, node kind

**built-in node**:
A node the base Markdown parser already emits — `Table`, `HTMLBlock`, `FencedCode`, `Link`, `Image` — declared by name but never renamed or reimplemented.
_Avoid_: native node, default node

**typed node**:
A Basalt-owned node emitted only where the base parser collides or gaps, such as `WikiLink`, `EmbedMark`, `YAMLFrontMatter`, `TasksQuery` or `DqlQuery`.
_Avoid_: semantic node, custom node

**preview window**:
The editor's unit of work: visible ranges plus every selection, padded by overscan, that the decoration walk may read; build cost is a function of this window, not the note. Distinct from the file tree's `windowed projection`.
_Avoid_: viewport, visible range, parse window

**render mode**:
The single facet value — `live`, `reading` or `source` — declaring how the one CM6 view presents a surface; every decoration and block-widget layer reads it instead of re-deriving it.
_Avoid_: view mode, editor mode

**decoration walk**:
The one pre-order pass over syntax nodes in the `preview window` that emits every decoration in a single build; node handlers never add a second tree pass.
_Avoid_: render pass, parser pass

**facet seam**:
The injected facets through which the feature layer supplies link, asset and tag behavior so `packages/editor` imports no app state; construction-time `EditorConfig` callbacks are the other injection surface.
_Avoid_: dependency injection, editor context

**editor capability bundle**:
The single object handed to consumers that must read or write the document without holding the CM6 view — line access, slicing, dispatch, focus, scroll snapshot and range tracking. Distinct from a plugin `capability`.
_Avoid_: widget host, internalBlockView, view facade

**composer**:
Basalt's two-surface interaction model: a text step behind one autocomplete override, and a host-owned overlay for non-text steps such as a calendar or priority grid.
_Avoid_: autocomplete UI, picker dialog, wizard

**insert menu**:
The inline command surface opened by `/` at line start or after whitespace in live preview or source mode; filters the single insert catalogue and replaces the slash token (or inserts a block) in one undo step. Distinct from right-click `Insert ▸` and the composer prompt overlay.
_Avoid_: slash command palette, insert dialog, block picker

**insert entry**:
One descriptor in the insert catalogue — identity, label, aliases, glyph, section/menu placement, optional prompt and a pure recipe that describes a write without dispatching. One entry can appear in multiple menu sections (for example Task in Basic and Common).
_Avoid_: slash command, insert handler, menu item

**block insert**:
A slash or `Insert ▸` insertion that emits a Markdown block (heading, list, fence, callout, table, etc.). On a bare line it replaces existing block markers and the token; with real text before the token the block goes on the next line below and never splits the text.
_Avoid_: block command, snippet insert

**table size picker**:
The shared grid prompt opened by Table's slash entry and `Insert ▸` Table; chooses a 1–8 column by 1–10 row matrix (the first row is the Markdown header row), shows both axes live (e.g. `2 rows × 4 columns`) and defaults to 3 × 3. A prompt surface in the composer overlay, not a per-entry flow.
_Avoid_: table dialog, table wizard, table grid popup

**scroll header**:
The scroller-injected slot that hosts the `inline title` above the content row and publishes the gutter width; the caller owns the view mounted into it.
_Avoid_: editor header, title bar

**marquee selection**:
A rubber-band drag in live preview starting from empty editor space or a non-interactive widget surface that selects a contiguous vertical span of body blocks and widgets, backed directly by their raw Markdown selection range.
_Avoid_: box select, lasso selection, block-ID selection

**object focus**:
The focused state of a single replaced image or object embed (entered by click or edge arrow), backed by a collapsed caret and a dedicated focus record rather than a text range selection; shown as a tight subtle border ring while the editor is focused and cleared on outside click, blur, or `Escape`.
_Avoid_: embed selection, single-embed overlay, green image highlight

**widget selection overlay**:
The focus-gated translucent selection tint rendered on any block or inline widget whose raw Markdown span is covered by a non-empty document range selection (text drag, `Shift+Arrow`, `Cmd/Ctrl+A`). Distinct from `object focus`.
_Avoid_: embed outline, marquee-only highlight

**edit session**:
The single editor-level state marking a block widget or embed explicitly opened for raw-source editing (`</>`, `Enter`/`Tab` on a focused object, or clicking a rendered embed/preview). While active, selections inside its span keep the raw source revealed instead of collapsing back into a widget; clears on `Escape`, blur, or cursor departure.
_Avoid_: raw override, raw mode, editingSpan

## Markdown syntax

**WYSIWYM**:
What you write is what you mean: live decoration of raw markdown syntax in the editor, revealed or concealed based on cursor position (see `mark hiding` and `syntax reveal`).

**delimiter mark**:
A syntax node representing a delimiter token — `WikiLinkMark`, `EmbedMark`, `HighlightMark`, `InlineMathMark` — that pairs an enclosing construct and is concealed off the active line.
_Avoid_: syntax token, glyph

**mark hiding**:
The WYSIWYM feature that removes `delimiter mark` text from the DOM on inactive lines and makes the hidden runs atomic, with its membership derived from the `syntax registry`.
_Avoid_: WYSIWYG, source concealment

**syntax reveal**:
Showing raw Markdown syntax again in live preview while editing—either via `caret reveal` or `explicit reveal`; distinct from `source mode`, where nothing is decorated.
_Avoid_: raw mode, hit reveal

**caret reveal**:
Automatic `syntax reveal` triggered when a focused collapsed caret touches a construct's line or span (used by inline marks, `note embed`s, drawings, audio/video/PDF embeds, math blocks, and fenced blocks).
_Avoid_: line reveal, active-line reveal

**explicit reveal**:
Opt-in `syntax reveal` for object-first constructs (`image embed`s and tables) that stay rendered when a bare caret touches their edge and unfold only during an `edit session` or a search match.
_Avoid_: never reveal, raw mode override

**highlight syntax**:
The `==…==` inline construct: a `Highlight` node with `HighlightMark` delimiters that pairs across soft line breaks in one paragraph, with a setext heading guard keeping a lone `==` line from becoming an underline. Unmatched `==` stays plain text.
_Avoid_: mark, highlight style, syntax highlighting

**syntax highlighting**:
The CodeMirror colouring of tokens inside fenced code blocks with a recognised code language, emitting `.sat-syntax-*` classes; it stays active in `source mode`.
_Avoid_: highlight syntax, highlight (bare)

**code language**:
A programming language of a fenced code block, resolved for syntax highlighting; any fence tag outside the block-language map stays on this path.
_Avoid_: fence language, language tag

**block language**:
A Basalt query or diagram language — `dql`, `tasks`, `mermaid`, plus plugin tags — whose fence tag is claimed by one tagged-fence parser and re-emitted as a `typed node`.
_Avoid_: query language, special code fence

**typed fenced block**:
A fence whose info tag has been claimed by a `block language`, producing a typed node that a block-widget spec claims before code-block chrome applies.
_Avoid_: custom code block, language fence

**callout syntax**:
A `> [!type]` blockquote whose header paragraph is forcibly ended so a table, math or fence in the body parses as a fresh block; callouts are line-decorated blocks, not a monolithic widget.
_Avoid_: admonition, callout widget

**wiki target**:
The parsed payload of a wikilink — a path plus an optional `subpath`, with aliases dropped — shared by clicks, embeds and the static renderer; distinct from the `link key` resolution table.
_Avoid_: link target, resolved link

**subpath**:
The optional selector inside a wikilink's wiki target that names a heading section (`#Heading`, nested `#Parent#Child`), a block (`#^id`) or a footnote instead of the whole note.
_Avoid_: anchor, fragment, heading anchor

**embedded section**:
The heading section, block or footnote range rendered by a note embed, resolved against the embedded note's own `wiki target` and link-resolution context.
_Avoid_: transclusion, inclusion, note preview

**block id**:
A trailing `^id` token on a line, emitted as a `BlockId` node and targeted by `[[note#^id]]`; distinct from a footnote reference.
_Avoid_: block anchor, caret id

## Presentation & widgets

**live preview**:
The editing surface whose renderer is the window-scoped decoration engine: raw syntax is revealed on the caret line and everything else renders from the one walk.
_Avoid_: edit mode, WYSIWYM surface

**reading mode**:
The surface where the caret never reveals raw syntax; the same view and grammar apply, with read-only compartment pieces and rich widgets.
_Avoid_: read-only view, preview pane (the search surface is a `search preview`)

**source mode**:
The per-tab render mode (toggled via `setSourceMode` in the editor controller) in which the preview engine emits no decorations and only code syntax highlighting colours raw markdown; reading mode always wins over it.
(code: `setSourceMode` in `features/editor/lib/controller/controller.ts`)
_Avoid_: raw mode

**search preview**:
The preview shown for search hits: a `document preview` in its `full` variant, with match context. Not a separate implementation.

**document preview**:
The single read-only preview surface for any vault entry — registered document views (drawing, canvas, kanban, calendar), markdown, inline images, or typed asset badges — rendered in either the `full` or `compact` `preview variant`.
_Avoid_: card preview, search preview (as a separate implementation)

**preview variant**:
The presentation mode of a `document preview`: `full` for scrollable inspection with match context (such as search), or `compact` for miniature grid tiles (such as folder view cards).

**hover-peek**:
The floating read-only note popover opened on link hover (`HoverPopoverManager`), rendering the target note or subpath section in a nested reading surface with one-click open and split actions, dual-hover grace, and `Escape`/blur dismissal.
_Avoid_: link tooltip, page preview popup, hover card
_Avoid_: preview mode, thumbnail, pane preview

**preview frame**:
The sizing and alignment container inside a `document preview` that fits arbitrary preview content into its host box (`contain`, `cover`, `page`, or `fill`), isolates SVG sizing, and observes container dimensions for geometry-driven renderers.
_Avoid_: scaled frame, preview wrapper, preview box

**preview adapter**:
The optional `preview` component on a view descriptor (`DrawingPreview`, `KanbanPreview`, `CanvasPreview`, `CalendarPreview`) that renders a domain-specific `document preview` for both `compact` and `full` variants inside `DocumentPreview`.
_Avoid_: card renderer, thumbnail widget

**export**:
Rendering the active markdown note to PDF through the export dialog, with page size/orientation and content options (theme, properties, images, tables, code blocks).
(code: `export:note` command and `ExportOptions` in `features/export`)

**inline mark**:
A styled span over rendered content — strong, emphasis, inline code, wikilink, tag or footnote — that leaves the source bytes in the DOM; distinct from a `delimiter mark`, which is a tree node.
_Avoid_: delimiter mark, mark (bare)

**block widget**:
A DOM-only replacement for a syntax-node-matched block, declared by a `widget spec` and driven by the `block-widget kernel` while the document text stays untouched. Kinds: frontmatter/Properties, html-block, table, mermaid, math, dql, tasks, media, drawing, code-card and plugin block widgets; none is a `widget island`.
_Avoid_: widget (bare), widget island, widget instance

**widget spec**:
The declarative contributor for one block-widget kind — claim, span, fetch, mount, height and event ownership — arbitrated by precedence so the first claiming spec consumes a node.
_Avoid_: widget descriptor, widget interface, registerBlockWidget

**block-widget kernel**:
The single ViewPlugin that owns the entire CM6 widget contract for every kind: identity, DOM reuse, invalidation, shared loads and teardown.
_Avoid_: widget manager, widget host

**widget controller**:
The per-mounted-DOM owner of a widget's mutable state, keyed by element because CM6 reuses DOM across widget instances; the kernel itself is one per editor.
_Avoid_: widget instance, view model

**block source**:
The materialised slice handed to a spec after a claim: full text, prefix-stripped content, body, positions, mode flags and a `write` that re-applies container prefixes.
_Avoid_: widget input, widget props

**beside-source preview**:
A live rendered copy kept visible while raw source is revealed during editing: in-flow directly below the source line for `caret reveal` blocks (`note embed`s, drawings, audio/video/PDF, math), or a floating height-reserved preview for an `image embed` during its `edit session`. Plain wikilinks never mount one; clicking an in-flow preview opens an `edit session` selecting its editable source span.
_Avoid_: live preview, inline preview, ghost

**content recipe**:
The single declaration set for rendered note prose — headings, text, marks, links, lists, quotes, code, the table grid, media and rules — kept in the marked `prose-scope` section of `packages/ui/src/styles/editor.css`; every selector is zero-specificity and reads `--sat-*` tokens.
_Avoid_: typography sheet, prose styles, HTML typography CSS

**content scope**:
The `.sat-prose` class a root carries to declare that its subtree is authored note prose rendered as native DOM, binding it to the `content recipe`; opt-in, not a skin for a particular widget.
_Avoid_: prose mode, markdown class, typography root

**widget chrome**:
Everything a block widget styles that is not prose content — container geometry, gutters, add/copy/source controls, tooltips, focus rings and pointer affordances — declared in its own base theme over its own classes rather than over bare native elements.
_Avoid_: widget theme (bare), widget skin

**root-geometry invariant**:
The rule that the kernel's measured frame (`.cm-block-frame`, with any container shell classes on the same element) carries no vertical margin, because CM6 measures border boxes and untracked margins make clicks land a line low; widget content inside the frame may use margin or padding for rhythm, since the frame measures it with the content; documented in the editor README and reported by a dev-only probe, with no static lint rule.
_Avoid_: padding convention, CSS convention

**callout fold**:
Session view state keyed by a callout header line; the authored `[!type]±` marker sets the initial state and a chevron click overrides it without changing note bytes. Distinct from the generic fold authority.
_Avoid_: callout collapse, fold state

**fold authority**:
The single composite service answering whether a line is foldable and to where, used by the indicator, keymap and commands; a construct can claim a line's fold affordance through fold ownership.
_Avoid_: fold service, fold manager

**foldability probe**:
The O(1) per-line check that determines whether a visible line displays a fold chevron without scanning to the end of the section or document; the full fold range is resolved lazily on fold action.
_Avoid_: eager fold scan, fold cache

**query row window**:
The bounded slice of matching rows rendered by an interactive `tasks` or `DQL query` block widget in live or reading mode while retaining the full match count; full unwindowed output is reserved for document export.
_Avoid_: query truncation, hard query limit

**edit history ring**:
The bounded per-pane ring of serialized undo history, selection, scroll, and fold mementos retained for recently visited notes after their live editor state leaves the hot LRU cache.
_Avoid_: full state cache, tab snapshot

**margin outline rail**:
The quiet tick rail in the editor margin that marks a note's navigable outline and opens a jump card on hover or focus. It is a document-local navigation surface, distinct from a docked outline view.
_Avoid_: outline view, preview rail, minimap

**rail item**:
One navigable or actionable note unit shown in the `margin outline rail`, carrying its kind, label, depth, activation and an optional badge. It is not every syntax node, only what a `rail provider` chooses to surface.
_Avoid_: widget item, outline entry, tick

**rail provider**:
The declarative contributor that produces `rail item`s for one construct family, declaring what it collects, its default visibility and any section label and order. Providers compose into the rail's one source-ordered stream, so the shell never learns their kinds.
_Avoid_: outline source, rail plugin, item factory

## Theme model

### Token graph

**design token**:
A named design decision declared in `tokens/` and compiled into a `--sat-*` custom property; the only permitted source of colour in Basalt. Distinct from the CSS custom property that carries it and from the unrelated generation, syntax, tag and wiki-link tokens.
_Avoid_: CSS variable, custom property, CSS token, token (bare)

**token layer**:
One of the ordered declarations — base, semantic, component — that fixes the direction in which tokens may reference other tokens: a token may reference the same or an earlier layer, never a later one.
_Avoid_: tier, stage, level

**base token**:
A raw literal in `base.json` — colour, size or font stack — the only layer allowed to hold a literal colour and the source of the `:root` fallback.
_Avoid_: primitive token, palette value

**semantic token**:
A named role in `semantic.json` that says what a token is for, such as `surface.1` or `text.primary`, and references base or earlier semantic tokens.
_Avoid_: role token, semantic colour

**component token**:
A context-specific token in `component.json` for one surface — `editor.*`, `graph.*`, `syntax.*`, `layout.*` — that references base and semantic tokens.
_Avoid_: component-local token, local palette

**token family**:
A prefix namespace of `--sat-*` tokens sharing one domain, such as `--sat-surface-*` or `--sat-accent-*`; the colour families are a subset, and an `accent family` is something else entirely.
_Avoid_: token prefix, colour family (unqualified)

**token contract**:
The composite rule set — three ordered layers, `alias-never-copy`, one meaning per name, no dead tokens and no literal colours in derived layers — enforced on the token graph; distinct from the palette `quality gates` and from source lint.
_Avoid_: token lint, token policy

**alias-never-copy**:
The build rule that a pure `{ref}` is emitted as a `var(--sat-<target>)` alias rather than a copied literal, so a theme override propagates instead of freezing derived tokens at the dark baseline.
_Avoid_: var indirection, copy-on-derive

### Theme identity

**theme**:
An authored JSON configuration holding an id, label, mode and `seed`, with no colours; applying it is one `data-theme` attribute change on the document root.
_Avoid_: palette, colour scheme, skin

**seed**:
The authored hue and chroma identity a theme picks — the only colour decision that varies between themes — from which every colour is derived.
_Avoid_: seed palette, palette, hue (alone)

**derived palette**:
The complete override set computed from one `seed` against the shared ladder and emitted as that theme's generated CSS; the authored file still holds no colours.
_Avoid_: theme palette, resolved colours, palette dump

**theme manifest**:
The generated id-to-metadata registry that is the package's identity surface for the theme provider and settings; it carries no file paths because theme files are found by directory scan.
_Avoid_: theme registry, theme index

**accent family**:
The identity cluster of a theme defined by its accent hue and chroma; the `distinctness gate` keeps one representative per family so two seeds inside tolerance cannot both ship.
_Avoid_: accent colour, palette, hue family

### Palette engine

**lightness ladder**:
The single authored, per-mode table of lightness values — canvas, chrome, raised, overlay plus text tiers — shared by every theme so a role has predictable contrast everywhere.
_Avoid_: OKLCH ladder, elevation scale, brightness scale

**surface step**:
One of the four surface rungs — canvas, chrome, raised, overlay — ordered toward the light in both modes, with adjacent steps checked by the `depth gate`.
_Avoid_: surface role, elevation level

**text tier**:
One of the four authored ink positions — primary, secondary, muted, faint — from which the corresponding text tokens are solved; distinct from a type role, which is typography.
_Avoid_: text role, text style, font role

**accent roles**:
The brand and action roles: `accent.primary` is lightness-solved to clear its text floor, while `accent.fill` keeps full chroma for mixes, selection and focus rings.
_Avoid_: brand colour, accent colour (unqualified)

### Quality gates

**quality gates**:
The checks in the theme build that fail before any file is written when a palette breaks a readability, depth or identity rule; distinct from the `token contract` and from source lint.
_Avoid_: palette validation, token checks

**contrast gate**:
The check measuring APCA Lc for declared foreground/background role pairs, with a hard minimum and a preferred target.
_Avoid_: APCA gate, WCAG check, contrast check

**depth gate**:
The check measuring CIE lightness difference between adjacent `surface step`s, because a text contrast metric reads near zero between visibly different panels.
_Avoid_: elevation gate, surface separation gate

**distinctness gate**:
The check rejecting a theme whose `accent family` sits within a hue and chroma tolerance of a same-mode theme, using an authored keep-priority order to break ties.
_Avoid_: dedupe check, duplicate theme check

**contrast baseline**:
An optional shrink-only ledger of pre-existing sub-floor readings the `contrast gate` tolerates; a new or worsening pair fails the build, and absence means no tolerated pairs.
_Avoid_: waiver, exception list, baseline (bare)

## Plugin model

**plugin**:
A sandboxed component that contributes to the same registries as first-party features.
_Avoid_: extension, addon, add-on

**settings registry**:
The dynamic registry of settings sections; sections register and unregister by string id, so enabling a plugin adds its settings tab and disabling it removes the tab.
(code: `settingsRegistry` in `features/settings/lib/registry.ts`)

**settings view**:
The singleton-focused workspace leaf that presents registered settings sections, live search, and controls side-by-side with notes in the active vault.
_Avoid_: settings modal, settings window, preferences dialog

**plugin host**:
The runtime that discovers, loads and unloads plugins.
_Avoid_: plugin engine, plugin manager

**WIT world**:
The versioned typed contract defining what a plugin may import and export.
_Avoid_: contract, interface, SDK, plugin API

**capability**:
A named permission granted to a plugin and enforced by the host. Distinct from an `editor capability bundle`, which grants document access rather than permission.
_Avoid_: permission, scope, entitlement

**guest SDK**:
The author-facing bindings and helpers used to build plugins.
_Avoid_: plugin SDK, plugin API

**plugin port**:
A host-side interface that decouples the plugin host from the app environment.
_Avoid_: host interface, backend seam

**plugin adapter**:
The app-side implementation of a plugin port.
_Avoid_: port impl, plugin bridge

**CM6 extension bridge**:
The path from a plugin's declarative editor extension spec to a real editor extension.

**leaf UI bundle**:
A plugin's self-contained web renderer, mounted in a sandboxed iframe. It is the only way a third party ships leaf pixels.
_Avoid_: plugin frontend, leaf app

**plugin iframe host**:
The generic container that mounts a leaf UI bundle in isolation and bridges messages to and from the app.
_Avoid_: webview container, plugin frame

## Paste model

**paste mode**:
The rich-paste flavor chosen for a paste — smart, keep-formatting or plain-text.

**paste cleaning**:
Always-on removal of terminal and UI artifacts from pasted text, without rewriting content.

**format paste**:
The command that reconstructs Markdown structure from terminal-flattened text on top of safe cleaning.

**widget carving**:
Splitting a paste that would become one HTML widget into Markdown residue and smaller widget islands.
_Avoid_: HTML splitting, fragment extraction, widget chopping

**widget island**:
One carved, self-contained document embedded in the note. Distinct from a `widget asset`, the whole-paste fallback, and from an editor `block widget`.

**widget asset**:
A whole HTML paste written to a `.html` vault asset and rendered only through the sandboxed `widget://` path; the whole-paste fallback to carving.
_Avoid_: HTML widget, widget island

## Icon model

**glyph**:
An in-repo SVG drawing with no library dependency.

**glyph registry**:
The single table of glyph geometry and semantic names.

**icon**:
A semantic name in the glyph registry.
_Avoid_: third-party icon component, icon library

## Benchmark model

Terms in this section qualify "surface" against the asset `surface` in the Asset model; a bare "surface" never means a benchmark target.

**bench anchor**:
The empty, pinned tab that holds the bench pane open while fixture tabs mount and close around it. It gives a suite one stable pane to re-activate between surfaces and keeps every fixture isolated from the user's documents.
_Avoid_: anchor pane, scratch tab

**bench pane**:
The dedicated pane where benchmark runs mount their fixture leaves, isolated from the user's panes. Created on first fixture open and closed once at suite teardown, restoring the pane that was focused before the run.
_Avoid_: test pane, scratch pane

**benchmark surface**:
One measurable leaf driven by a single spec under the benchmark kernel — a modal, a view, a note, a scene, or a direct procedural measurement such as editor typing. Every surface runs its own tiers and phases and folds its rows into the suite's reports.
_Avoid_: benchmark target, bench subject

**point row**:
A single-sample stat row reserved for telemetry measured once by design, such as boot TTI or a convergence settle. It is judged directly at `n = 1` rather than treated as a low-confidence percentile.
_Avoid_: single sample, one-shot measurement

**quiescence**:
The untimed teardown between tiers, entries and sessions that settles paint frames, drains pending saves and timers, trims the backend cache and reclaims the JS heap, so the next measurement starts from a steady host.
_Avoid_: cooldown, cleanup pass

**suite run**:
One sequential execution of every registered benchmark surface under a single host session, sharing one bench anchor, per-entry lifecycle and trace teardown, and folded into one summary report with a machine-readable snapshot.
_Avoid_: bench sweep, benchmark batch

## Agent tooling

**agent tool**:
A named, schema-described capability the running app exposes to a coding agent; it reads or drives the app's own stores, commands and IPC endpoints, never the DOM.
_Avoid_: debug hook, dev command, CDP script

**tool registry**:
The dev-only handle that installs the agent tool catalog and dispatches tool calls from inside the app.
_Avoid_: agent runtime, dev bridge

**agent tool catalog**:
The single descriptor table — name, description, schema, annotations, runtime tag and mutating flag — that the registry, CLI and docs check all read.
_Avoid_: tool list, tool manifest

**runtime tag**:
Where an agent tool executes: in the renderer, or in the CLI over CDP.
_Avoid_: execution mode, tool kind

**scenario**:
A scripted sequence of agent-tool calls that ends in one verdict.
_Avoid_: test, suite, flow

**probe**:
An agent tool that measures the cost or timing of one action — frame gaps, paint, commits, widget lifecycle — rather than reading state.
_Avoid_: benchmark, profiler, metric

**verdict**:
The pass/fail summary a scenario reports after its checks.
_Avoid_: report, result, output

**dev instance**:
An isolated, self-describing development process group (Vite + Electron + Rust core + agent tool registry) launched via `bun run agent:dev` with its own dedicated ports and filesystem root (`~/.local/share/basalt-dev/<id>/`), keeping the user's packaged app, vaults, and parallel agent sessions completely undisturbed.
_Avoid_: test instance, dev server (which is Vite alone), sandbox

**dev instance marker**:
The filesystem descriptor at `<worktree>/.basalt/instances/<id>.json` recording an active dev instance's process group, ports, worktree path, and isolated storage locations for automatic tool discovery.
_Avoid_: pidfile, lockfile, session marker

**screenshot**:
A still image an agent captures from the running app's viewport or one element, used for visual sign-off.
_Avoid_: shot, snap, capture (as a noun)

**video**:
A motion artifact an agent records from the running app for human review; it shows what happened but never establishes a claim.
_Avoid_: clip, recording (as the artifact), film, screencast
