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
   - paste extractors).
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

## Completed — unified benchmark framework fixes + 25k baseline (2026-09-16→19)

ADR-053 unified benchmark framework (`packages/benchmarks` kernel + declarative
specs) for search / graph / canvas / drawing / editor shipped. Round 1 (`15913407`)
added the `note-open` editor file-load surface (headline metric), kernel
watchdog `withTimeout` (hung awaited surface → TIMEOUT/ERROR row), `openStored`
mount verb, and dev-quick reps. Round 2 (2026-09-19) found two things:

- The "drawing doesn't start / editor froze" in `dev:bench:all` was **OS memory
  starvation, not a code hang** — caught live: WebKitWebProcess pinned 93% CPU
  for 10min at ~143Mi free RAM; WebKit then aborts on window close
  ("WebProcess didn't exit as expected…" is WebKit's own exit-watchdog SIGABRT,
  read from the core). With ≥2GB free the same drawing mount completes in
  seconds. Kernel watchdog cannot preempt that (sync main-thread block) — run
  the suite with memory headroom.
- Fixed: drawing's prod-gated `large-2000` + dev-reps, watchdog coverage.

**Baseline recorded** in `docs/performance-baseline.md` (first complete
`dev:bench:all`: 2026-09-19, release bench bin, 25k vault, n=8):
editor-typing paint p95 16ms ✅; graph paints ≤101ms ✅; note-open 1KB 314ms /
10KB 325ms / 100KB 1597ms p95 ⚠ vs <150ms target — **100KB+ editor load is the
main app-speed bottleneck to hunt next**; drawing small-200 cold bootstrap
10.2s p95 (was "froze"); note-open 1MB + canvas large-2000 degrade to ERROR
rows (n=0) instead of hanging. TTI 1008ms webview / 1345ms est (no-vault boot).

## Completed — WASM plugin system, Phase 0→0.5 + app integration (2026-09-17→18)

**Full plugin pipeline live on `main`.** Plan: ADR-054 + ADR-056 + ADR-057 +
`docs/research/plugin-systems/plugin-host-architecture.md`; map:
`docs/wayfinder/plugin-system-map.md` (all decisions closed, frontier empty).

Shipped in order:

- **Phase 0 host** — canonical WIT (`plugins/sdk/wit/plugin.wit`,
  single source of truth), SDK `generate_plugin!()`, `basalt-plugin-host`
  wasmtime engine (capability-gated host fns, T1 subscriptions, epoch
  interruption, per-store memory limits, discovery + topo-sort), deep
  `PluginHost` facade (boot/shutdown/enable/disable/plugins), 26 host tests.
- **Phase 0 app integration (T7–T14)** — real `AppVaultPort`, `AppStoragePort`
  (`<vault>/.basalt/plugins/<id>/data.json`), `AppNetPort` (ureq); frontend
  `features/plugins/` + `CommunityPluginsSection`; `AppRegistryAdapter` +
  `usePluginBridge` routing commands/views/toggles/notices; event delivery
  (`PluginHost::dispatch_event`, epoch-deadline + fault isolated); version
  validation + on-disk wasmtime cache.
- **Phase 0.5 showcase trio (T15–T17)** — clipper (`net:http`→`vault:write`,
  YouTube oEmbed), views (dock view + `storage:kv` tracker), metrics (read-only
  `events::on` observer + capability-boundary proof), all installed into
  `~/Documents/obsidian` via `scripts/install-plugin.sh`.
- **T18 security harness** — rogue guest (full/minimal/write builds) +
  `resolve_vault_path` hardening (absolute/`..`/symlink/dangling escapes, fails
  closed without a vault root) + trap → `mark_failed` (never reuse a poisoned
  instance). 6 harness tests.
- **ADR-056 app integration (4 stages, `6d62ae20`…`8a97e9a6`)** — reactive
  workbench UI surfaces (ribbon/status/modals), shared orchestrator
  (`shared/usePluginBridge`), 2-way event bus + real `AppMetadataPort`/
  `AppSearchPort`, declarative CM6 extension runtime
  (`packages/editor/src/plugin-runtime.ts`), editor lifecycle events, and the
  StatusBar selector infinite-loop fix (`88fc9294`).
- **ADR-057 leaf kinds (`c42ed0a6`…`a5c16e67`)** — extensible `LeafKind` (Rust
  authority, `register-leaf` WIT), dynamic custom leaf registry, `PluginLeafHost`
  bridge (`shared/PluginLeafHost.tsx`) + leafRegistry tests.
- **Track 1 — plugin in-note block widgets (`f5346996`)** — new
  `block-widget` extension kind: a plugin claims a free fence info token
  (` ```x-name ```` ) and the host renders the escaped body in an optional
  sanitized template, riding the single-renderer + block-widget kernel (ADR-029/
  022). No grammar/WIT/fence-tag change; built-in tags stay reserved;
  malformed specs fall through to plain code. ADR-056 §5 updated.

## Completed — Track 2: custom leaf showcase plugin (2026-09-18)

`plugins/examples/leaf-lab` proves the ADR-057 custom-leaf contract end-to-end
from the guest side — no host feature code:

- `ui::register_leaf("basalt.leaflab.dashboard", …)` at init → host records it in
  `PluginInfo.leaves` and emits `plugin://registry/leaf`; the frontend registers it
  in `leafRegistry` via `usePluginBridge`.
- Live updates: subscribes `tick:second`, re-emits a JSON snapshot onto the
  `basalt.leaflab:leaf:basalt.leaflab.dashboard` channel every tick — exactly the
  channel `shared/PluginLeafHost` renders; commands increment/reset a persisted
  counter and refresh the note count on demand (never on the tick path).
- **Verified**: `plugins/host/tests/leaf_lab_guest.rs` boots the real
  guest and asserts registration → snapshot → command mutation → tick-driven
  re-emit → disable detach; installed into `~/Documents/obsidian` via
  `scripts/install-plugin.sh --force`. Guest unit tests + a no-extension leaf
  registry test.
- **Surface the 0.2.0 gaps (expected):** (a) no way to _open_ the leaf — WIT has
  `register-leaf` but no `ui::open-leaf` and no core command lists custom leaves
  (`basalt.leaflab:open-dashboard` is a canary that reports this); (c) no prompt.
  Both feed the world bump. A wall-clock import was considered and rejected —
  guests can self-time via WASI clocks, no host surface needed.
- **Bonus lint**: `clippy -D warnings` across the workspace was red on main —
  pre-existing `type_complexity` in `registry_adapter.rs` (ADR-057 4-tuple) and an
  unused `vault_arc` in `apps/tauri/src-tauri/src/core/search_indexer.rs`. Both
  fixed to make the gate green. ~40 files of pre-existing `cargo fmt` drift on
  main were NOT reformatted (out of scope; flag if you want a dedicated fmt pass).

## Completed — WIT world bump to 0.2.0 (2026-09-18)

The three T15/T16 gaps from Track 2 landed as a clean-cut 0.2.0 world, end to end:

- **WIT** (`plugins/sdk/wit/plugin.wit`) — `package basalt:plugin@0.2.0`;
  `ui::open-leaf` (ownership-gated — a plugin may only open its own leaf via
  `owner_of_leaf`); `ui::prompt` (placeholder + title, guest blocks on the
  result). A `clock` interface was prototyped and then dropped: one function of
  no real depth, and guests already get time via WASI clocks — the leaf-lab
  snapshot carries no host timestamp.
- **Host** — `PromptPort` trait + `PluginContext` field + `NoopPrompt`;
  `RegistryAdapter::open_leaf`; `ui::open_leaf`/`ui::prompt` host fns;
  `CURRENT_API_VERSION = "0.2.0"`; discovery rejects stale
  0.1.0 apiVersions (and unversioned manifests, which default to 0.1.0) with a
  migration hint; 20 lib + e2e tests green.
  - **Latent WIT-propagation bugs fixed while upgrading**: `bindgen!`/`generate_plugin!`
    read the WIT at macro-expansion time but cargo never tracked the file — added
    `cargo:rerun-if-changed` build scripts to host (`build.rs`) and SDK, bumped the
    hardcoded `PLUGIN_IFACE` in `host.rs`, and added the WIT to the security-harness
    stamp hash. Next WIT bump can't silently ship a stale world again.
- **App layer** — `PromptBridge` (oneshot, 120s timeout, scoped `app_handle` guard
  so the lock isn't held across the blocking recv), `AppPromptPort`,
  `AppRegistryAdapter::open_leaf` emits `plugin://ui/open-leaf` → frontend opens the
  registered leaf type via `leafRegistry` + `openView`; `plugin_ui_prompt_result`
  Tauri command. Late corrections before merge: the prototyped `clock` interface
  was dropped end-to-end (guests self-time via WASI clocks, so leaf-lab's
  `refreshedAt` is gone); the 823-line `plugins/ports.rs` god file was split into
  `ports/` (one file per port seam, max 227 loc) after being flagged in review.
- **Frontend** — `PluginPromptDialog` (shadcn Dialog, OK disabled on empty, cancel
  resolves null → guest sees `Err("cancelled by user")`), store `pendingPrompt`/
  `openPrompt`/`resolvePrompt`, `usePluginBridge` listeners for both new events.
- **Guests** — all 8 manifests `apiVersion: "0.2.0"` (incl. pomodoro — unversioned
  manifests now default to 0.1.0 and are rejected, so it declares 0.2.0 explicitly);
  leaf-lab rewritten for 0.2.0 (`open-dashboard` calls `ui::open_leaf`);
  `wasm-tools component wit` confirms components link 0.2.0.
- Verified: `cargo test --workspace`, `clippy -D warnings`, `bunx tsc --noEmit`,
  `bun run lint`, `bun run vitest` (514 tests) all green.

## Completed — ADR-058 sandboxed iframe leaf UI (2026-09-26)

Plugin ships real leaf pixels as a self-contained `ui/` bundle (single-file
Vite build, zero app imports, `default-src 'none'` CSP); host mounts it in a
`sandbox="allow-scripts"` iframe over `asset://` + typed `postMessage`
(`1cc387b7`, ponytail cuts `b4a78ba7`, docs `bfbf9d95` + `05af65e7`).
Follow-ups on `main`: live `--sat-*` theme forwarded into the frame
(`7402f79d`), Linux loopback bundle serve (`5c740782`), global-hotkey
forwarding to host keybinding listener (`8d5865c8`), `tick:second`
heartbeat in `usePluginBridge` (`a9457037`), Tabler icons on palette
commands (`5b2765c8`), `LeafHeader` registered-leaf name + fullscreen
handling in `PluginIframeLeaf` (`b163082b`). No `ui/` dir = generic JSON
host fallback, unchanged. Reference bundle: `plugins/examples/pomodoro/ui/`.

## Completed — core calendar Markdown notes, ADR-059 (2026-09-26)

Path: `.ics`-as-note-kind (`edded65d`) → FullCalendar month/week/day/agenda
renderer (`a7b0a6df`, theme colocated `9df71777`) → **core Markdown notes**
(`31533768`, ADR-059): `.md` note with `calendar-plugin: calendar`
frontmatter + one fenced ` ```ics ` block, parsed by new `basalt-calendar`
crate (marker-authoritative `is_calendar_content`, lossless
shell/prefix/suffix round-trip). WASM `.ics` plugin + `canonical_md_path`/
`is_calendar_path`/`CACHE_VERSION` special-cases **deleted**;
`import_calendar` is the only migration path (explicit, never automatic).
Follow-ups: ISO conversions total, never slice-panic (`b2f50407`),
create/edit ops not dialog modes (`9c16fcd0`), untitled defaults to
`Calendars/` + `moveEvent` helper + tests (`f7c35fbe`), mark-done / colors /
drag-range create / filter / shortcuts (`2635e908`), `EventFormDialog`
extraction (`02705f7a`), dead-ops cut + three-mutations-folded-into-one
(`0093684a`).

## Completed — pomodoro clock + theme picker (2026-09-26→27)

- **Pomodoro → Pomodoro Clock** (`3d40e6ba`): 3D canvas + sandboxed iframe UI
  (first real ADR-058 consumer); ponytail cleanup `e5e67be8` (4 unused deps,
  speculative audio/3D bloat cut); `7c587d34` (sat tokens, Space/R/Enter,
  header cleanup); `b8a08873` (default none theme, polar pinch, render loop).
- **Theme picker T1–T5** (`3d019b9d`, `23ca5564`, `a868bcbd`, `ebb79037`,
  `3e93f7e2`): `ThemePreviewCard` miniature workspace + 3D carousel stage +
  live morph hook + input engine + modal + `theme:open-picker` command.
  Palettes expanded to 66 (`68e9c77b`), then 10 low-quality Omarchy/base16
  ports removed (`f671aba8`). Carousel perf: visible-band slicing
  (`8703873e`), review findings (`def30ab6`), speculative-work strip
  (`ec770a11`).

## Completed — small fixes, 2026-09-27

- File-tree: distinct Tabler icons + `leafKind` resolution for kanban/canvas/
  calendar (`c70d436d`).
- Assets: embed targets resolved across vault in `useLeafServices`
  (`cb27d0e9`).
- Search/media: leaf icon in switcher + media streaming updates (`41279fef`).
- Kanban: lane deletion with default-lane protection (`a6d7a208`).
- Boot perf: slim boot IPC + fix every-boot reindex (LeafKind bincode,
  cache v4) (`f8ee0b38`); TTI spawn-relative gap stamps (`befa2126`).
- Repo-wide oxfmt + cargo fmt pass (`b660cbb6`, `1f5bcb5b`); obsolete plans
  cleanup (`6ae9cdb2`).

## Charted — frontier

ADR-054/056/057/058/059 current; plugin + calendar tracks closed.

**Next candidates (unblocked):**

1. **Track 1 Phase 2** — host renderer-by-id, live event-driven widget updates,
   iframe embeds. **Parked** until a real plugin needs it (no speculative build).
