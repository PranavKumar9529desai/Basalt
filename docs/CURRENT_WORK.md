# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/018) auto-load; this file
> only tracks the active workstream. Delete/rewrite freely — it's a scratchpad
> with authority only over "what are we doing right now".

---

## Completed: Deep refactor — naming, structure, vocabulary, crate discipline

**Shipped (2026-09-14) in working tree → commit `refactor: deep refactor…` (v0.1.1).**
Tag `v0.1.0-pre-refactor` / `v0.1.0` predate the refactor; this commit + `v0.1.1`
tag cover rounds 1–2 (TS structure + crates phase 1). All gates green at tag
time: `bun run lint`, `bunx tsc --noEmit`, `bun run vitest` (965 tests),
`cargo test --workspace`.

Highlights (what a future agent should know):

1. **Vocabulary (machine-checked now)** — `oxlint-plugins/basalt-architecture.mjs`
   gained `basalt/no-sidebar-vocabulary` + `basalt/no-strip-vocabulary`
   (CONVENTIONS §1.6). Exemptions: `rightSidebarOpen`/`leftSidebarOpen` (legacy
   persisted Tier-3 keys, still migrated by `useTabPersistence`); tabler
   `IconLayoutSidebar*` icons (third-party); the plugin file itself. `Panel`
   nouns were renamed too: `SettingsPanel→SettingsContent` (both settings +
   kanban copies), `ArchivePanel→KanbanArchive`, `SidebarPanel→DockPanel`
   (canonical compound — stays).
2. **Structure rounds 1–2** — `shared/` ↔ `app-shell/` rebalances (tti → app-shell;
   mediaServer stays in shared by decision), `shared/` barrel rewritten,
   `packages/ui/components/sidebar/ → dock/`, `packages/views/src/leaf.tsx`
   split into leaf-types/services/registry, `resolveLeafType`, `LeafHeader`,
   `usePreviewDeps`, `DockGroup`/`DockTab` extracted from SideDock, feature
   folder lowercasing (`use-graph-engine`, `create-task-modal`, `preview/`,
   `lib/dnd`, `lib/preview`, `lib/controller/`, …), View-suffix renames
   (BacklinksView, TagsView, CalendarView, PreviewView, FileExplorerView),
   `activeEditor` retained per user preference.
3. **packages/editor** — facets.ts extracted, editor-groups.ts split,
   value-utils/paste-utils splits, notifyEditorOfSizeChange,
   findActiveMarkdownEditor, `active-view → active-editor` subpath.
4. **Crates phase 1** — `is_drawing_path` + `status_from_symbol` re-exports at
   crate roots; duplicate `atomic_write_file` deleted (canonical:
   `basalt_drawing::atomic_write_file`; `core/fs.rs` gone); `basalt-tables`
   pub discipline (`mod expr`/`mod page_row`, test switched to
   `basalt_types::compare_typed`); **document→note rename** across crates +
   apps (`is_note_path`, `Vault::add_note/remove_note`, `NoteGraph::add_note/
remove_note`). Tantivy keeps its own `add_document/remove_document` —
   lucene _document_ semantics, deliberate.
5. **Dead code** — `tabCommands` wired into shared barrel (11 commands were
   never registered; now `shared/commands/workspaceCommands.ts`), obsolete
   `graph_renderer.ts` re-export, `TabListFrame.tsx`, `useDockDnd.ts`
   duplicate, `drawing/obsidian/mod.rs` dead test re-export removed.

## Completed — Phase 2 crates (2026-09-14, commit `1c22b6f`, tag `v0.1.2`)

All deferred crate-level items shipped. Gates green at tag time:
`cargo test --workspace` (all crates), `bun run lint`, `bunx tsc --noEmit`.

1. **open_file/save_file → open_note/save_note** — Rust fns, `#[tauri::command]`
   names, and 4 TS invoke sites updated. `open_files`/`save_files` kept (they
   serve canvases/drawings generically).
2. **TaskSignifiers mirror dropped** — `basalt_task::OwnedSignifiers` (crate-owned
   IPC projection, zero-alloc `Signifiers` untouched); apps task IPC uses
   `parsed.signifiers.to_owned_signifiers()`.
3. **DqlError::Task** — `#[error(transparent)] Task(#[from] TaskQueryError)`;
   engine.no longer strings the task-query error.
4. **path_utils consolidated** — `PathError` + `resolve_creation_path` moved to
   `basalt-types` (leaf crate, CONVENTIONS §12.8); apps imports rewired;
   basalt-vault `path_utils` module deleted.
5. **Graph snapshot → `basalt-vault::snapshot`** (NOT basalt-graph — dependency
   cycle). `build_graph_snapshot`, `encode_graph_snapshot_binary`, `cc_clusters`
   - tests moved; apps `vault/graph.rs` + `cc.rs` + tests deleted; `get_graph`
     calls crate directly.
6. **Fused indexing unified** — `basalt_vault::prepare_note_batch` is the shared
   parallel read+metadata+tags kernel for `index_directory`,
   `incremental_reindex`, fused boot indexing, and mtime-sync re-indexing.
   Apps' inline par_iter blocks + per-path re-reads deleted.
7. **Asset rewrite on the primitive** — `AssetRename` +
   `rewrite_wikilinks_asset` in `basalt-parser::link_rewrite` (splices via
   `splice_wikilinks`); apps `assets/rewrite.rs` deleted, `reorganize.rs` +
   tests rewired.
8. **Dead code** — `build_page_rows` + `matches_source` wrappers deleted from
   basalt-tables.

## Completed — Canvas deep-module pass (2026-09-15, 3 commits)

**Flexible scene + node-kind registry + content intake router** over the
canvas leaf (ADR-035). Gates green at each commit: `bun run lint`,
`bunx tsc --noEmit`, canvas vitest (35 tests).

1. **Scene-core modules (commit `37fec49`)** — `lib/scene.ts` (SceneCore verbs +
   CanvasScene store type), `lib/nodeKinds.ts` (CanvasNodeKind registry:
   per-kind geometry/create/accepts/createFromPayload, built-ins
   text/file/link/group, duplicate-throw, `assembleNodeTypes` memoized +
   invalidated on registration), `UnknownCardNode` (unknown document node
   types round-trip verbatim, no data loss), `lib/mapper.ts` registry-driven
   (kanban-style passthrough), `lib/clipboard.ts` intake router
   (`routeExternalContent` over explicit `ExternalContent` union; DragEvent
   + paste extractors).
2. **Hook collapse (commit `b1a0eaf`)** — five state hooks
   (useCanvasState/Persistence/Guidelines/Selection/Clipboard) funneled into
   one `useCanvasScene`; players re-keyed to SceneCore; `CanvasContext`
   slimmed to `{ updateNodeData, saveNow }`.
3. **Tests + regression fix (commit `ef4dafc`)** — nodeKinds/intake/
   connections suites + mapper unknown-passthrough rewrite; **URL routing
   regression fixed** (text kind's `accepts` swallowed URLs, link kind's
   claim was unreachable — now text excludes `^https?://`); 35 canvas tests.

Also `c5c9f63`: canvas node/card/scene/guideline vocabulary added to
CONTEXT.md.

## Active — unified benchmark framework fixes + 25k baseline (2026-09-16)

ADR-053 unified benchmark framework (`packages/benchmarks` kernel + declarative
specs) is committed for search / graph / canvas / drawing / editor. The first
live `dev:bench:all` run found three failures; all root causes are fixed in
this workstream, one live re-run remains:

1. **Canvas/drawing open-cold (`save_note` missing `path`)** — `create_note`
   returns `{ path: ABSOLUTE, name }`; `openFixtureTab` destructured
   `rel_path` (undefined). Fixed in `shared/benchmarks/services.ts`; `.canvas`
   fixtures now bypass `save_note` (`create_untitled_canvas` + `save_canvas`).
2. **Graph 30s frame timeout** — worker error posts / snapshot-load failures
   set the error state but never reached the bench: `nextGraphFrame` hung.
   Added `emitGraphError` + error-latch to `features/graph/lib/benchState.ts`,
   wired into both loader error paths (`use-graph-engine/loader.ts`); bench
   now rejects immediately with the REAL engine message.
3. **Search preview "no such file or directory"** — fixture rows referenced
   files that never existed (`bench-000.md`, relative). Search mount now
   materializes each tier's files once via `writeFixtureFile` (new tier-
   lifetime kernel verb) and rewrites rows to ABSOLUTE paths.
4. **Latent kernel bug** — mount-phase reps never deleted the previous rep's
   fixture: rep 2+ of canvas/drawing would hit `create_note` "already exists".
   `runMountPhase` now restores cold state between reps (delete file + close
   tab), keeping the last rep's leaf mounted for interaction phases.
5. **Bench churn in user panes** — fixture leaves now mount in a dedicated
   bench pane (created on first use, torn down + focus restored at run end)
   so bench runs never touch the user's panes.

**Next:** restart `tauri-dev`, re-run `dev:bench:all` on the 25k vault, record
the green baseline into `docs/performance-baseline.md` (note dev-StrictMode
inflation: a `VITE_BENCH=1` prod bin is the representative pass).

## In progress — WASM plugin system, Phase 0 (2026-09-17)

**Host crate landed; reconciling review findings before app integration.**
Plan: ADR-054 + `docs/research/plugin-systems/plugin-host-architecture.md`;
map: `docs/wayfinder/plugin-system-map.md` (all decisions closed).

Shipped on `main`:

- **Slice 1** (`c5d41a1`): canonical WIT at
  `crates/basalt-plugin-sdk/wit/plugin.wit` (single source of truth, all T1/T6
  corrections); SDK crate with `generate_plugin!()`; showcase
  `crates/basalt-plugin-pomodoro/` (commands, storage, T1 subscribe/emit,
  status bar + notices) → real WASM component. Guest toolchain is plain
  `wit-bindgen` + `wasm32-wasip2` (no cargo-component); the guest is a
  standalone workspace (`[workspace]` opt-out, like `basalt-wasm/*`).
- **Slice 2** (`a5b5a1c`, `9e3dc7b`): `crates/basalt-plugin-host/` — shared
  wasmtime engine + linkers, discovery (manifest validation, topo-sort),
  capability-gated WIT host functions over ports, registry bookkeeping.
  Component exports resolve via `ComponentExportIndex` drill-down
  (`basalt:plugin/plugin@0.1.0#init|deinit|handle-command`), the T6 footgun.
  E2e boots the real pomodoro component → init → execute_command → shutdown.
- **Slice 3** (`4e08787`): `PluginHost` facade (ADR-054 §5) —
  `boot`/`shutdown`/`enable`/`disable`/`plugins`; host owns contribution
  routing and T1 `events::on` subscriptions (dropped on deinit/disable).
  7 unit + 1 e2e green; clippy `-D warnings` + fmt clean.
- **Slice 4** (`9dc7894`, `f2f04d3`): 2026-09-17 review follow-ups —
  per-plugin discovery isolation (`Discover { ready, failed }`) with epoch
  deadlines armed per guest call (epoch interruption on by default);
  standards pass (internals `pub(crate)`, `anyhow` dropped, single capacity
  source, `index_of`/`teardown`). ADR-054 §5 amended to codify the shipped
  interface shape + the phase-ordering note; 13 unit + 1 e2e green.
- **Smoke harness**: `cargo run -p basalt-plugin-host --example smoke -- <dir>
  [--cmd <id>]` boots a real plugins dir through the full lifecycle and prints
  registry/log/event output. Installs the pomodoro guest when the dir is empty.
- **Showcase trio complete** (`dc1a1a81`, 2026-09-18): standalone guest crates
  proving the authoring surface without touching host internals — clipper
  (`basalt-plugin-clipper`, `net:http` + `vault:write`, T15), views
  (`basalt-plugin-views`, dock view + `storage:kv`, T16), metrics
  (`basalt-plugin-metrics`, read-only `events::on` observer + capability
  boundary, T17). All three installed into `~/Documents/obsidian` via
  `scripts/install-plugin.sh` (discovery requires the install dir to equal the
  manifest `id`). Tickets T15–T17 closed.

- **Slice 5** (`df878f96`, `721c0046`, `f3195d24`, `b917b4e5`): App integration (T7–T14) —
  - Real `AppVaultPort` (7 methods, self-write markers + search index updates) + `AppStoragePort` (`<vault>/.basalt/plugins/<id>/data.json`) + `AppNetPort` (`ureq 3.4.2`).
  - Frontend `features/plugins/` (store, hooks, IPC API, types).
  - `CommunityPluginsSection` in settings with full roster, shadcn `Badge`/`Button`/`SettingToggle`, status badges, capabilities tags, error reasons, reload button, wired via `shared/CommunityPluginProvider`.
  - `AppRegistryAdapter` + `usePluginBridge`: live routing of plugin commands to `commandService`, dock view registrations to `viewRegistry` with `PluginViewStub`, toggle sync on enable/disable, notices.
  - Event delivery pass: `PluginHost::dispatch_event` with epoch deadlines and fault isolation, `AppEventsPort` delivering to WASM subscribers and webview, core `vault:modify/delete` watcher events dispatched.
  - T13 resolved: Option (c) for Phase 0 (`storage::kv` direct usage, deferred UI settings).
  - Version validation (`minBasaltVersion` and `apiVersion`) + on-disk `wasmtime::Cache` compilation cache wired.
  - 76 tauri lib tests, 19 basalt-plugin-host tests, 1050 vitest tests, `bun run lint` + `tsc --noEmit` all green.

**Next:** Execute Phase 0.5 showcase plugins (T15–T19) to verify all exposed WIT ports under distinct real-world plugin paradigms.

## Charted — WASM plugin system, app-side integration (wayfinder map)

Map: `docs/wayfinder/plugin-system-map.md`.
- Closed (Phase 0): T7, T8, T9, T10, T11, T12, T13, T14.
- Active Frontier (Phase 0.5 Showcase Suite):
  - [T15 — Web Clipper & Media Note Taker](wayfinder/tickets/T15-web-media-clipper-plugin.md): `net:http` TLS requests, YouTube oEmbed parsing, `vault:write` / `vault:create-note` note generation with frontmatter, and timestamped companion notes.
  - [T16 — Workspace Views (Side Dock + Main Pane)](wayfinder/tickets/T16-workspace-views-plugin.md): `ui::register-view` (Side Dock) and pane leaf registration, paired with `storage:kv` multi-key persistence.
  - [T17 — Word Count event observer](wayfinder/tickets/T17-word-count-events-plugin.md): `events::on` on `vault:modify` and read-only capability enforcement.
  - [T18 — Security sandbox test harness](wayfinder/tickets/T18-security-sandbox-harness.md): automated negative verification of capability gating, path traversal, and epoch recovery.
