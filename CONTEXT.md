# Basalt Context

Basalt is an Obsidian-class desktop Markdown workspace: Electron host + a Rust
core loaded in-process via Node-API (`napi-rs`), React frontend. One concept = one word; the terms below are reserved — do not
introduce synonyms. The machine-checked lexicon table lives in
[`CONVENTIONS.md`](./CONVENTIONS.md) §1.6; this file is the full domain
glossary (glossary only — no implementation detail).

## Workspace model

**workspace**: The top-level desktop container governing the outer grid
(`Ribbon`, `SideDock` left/right, `RootSplit`, and `StatusBar`).

**split**: A container dividing screen space along a horizontal or vertical axis
using sashes (`WorkspaceSplit`, ADR-087).

**tabs**: The canonical pane container holding an ordered list of tabs, the
active tab pointer, and optional sliding stacked spines (`WorkspaceTabs`,
ADR-087). Replaces ambiguous `LeafPane` / `TabsBar` compound nouns.
_Avoid_: group, panel

**leaf**: An individual view host within a pane, rendering `LeafHeader` and
the active view component (Markdown, Canvas, Graph, Kanban) (`WorkspaceLeaf`,
ADR-087). Registered in `leafRegistry` (`packages/views/src/leaf-registry.ts`).
_Avoid_: editor type, content kind

**view**: A side-dock panel (ADR-011 / VS Code sense). Registered in
`viewRegistry` (`app-shell/registrations.ts`).
_Avoid_: panel, sidebar tab
**View suffix**: A registered dock view component is named `<Thing>View`
(FileExplorerView, BacklinksView, TagsView, CalendarView, PreviewView);
leaf service bags that back them are extracted as `LeafServices`
(packages/views/src/leaf-services.tsx), provided via `LeafServicesProvider`,
and consumed through `shared/useLeafServices.ts` (the shell builds the bag;
leaves read it with `useLeafServices()` from @workspace/views). Distinct from
the **preview deps** bag — `shared/usePreviewDeps.ts` composes the
reading-mode dependencies for the search preview only.

**base file**: A vault file holding named database views and their configuration. It is a vault asset, not a note or a dock view.

**base view**: One named configuration inside a base file. A base file may hold several; the first is the default. A base view chooses a presentation such as table, cards, list, or kanban.

**base leaf**: The leaf that renders a base file. A base leaf shows one base view at a time.

**base property**: A column candidate available to a base view, drawn from the file surface or from properties present in the vault.

**base result**: The rows, columns, groups, summaries, and honest counts produced for one base view.

**config patch**: A typed, explicit description of a change to one base view. An omitted field leaves the setting unchanged; an explicit null clears it.

**tab**: An open item in the tab strip (`TabModel`, `useTabsStore`).
**pane**: A tab container in the split-layout tree (`WorkspaceTabs`, ADR-025 / ADR-087).
_Avoid_: group, panel

**partition tree**: The normalized relational tree of splits and panes representing
the layout geometry with O(1) lookups and zero recursive tree cloning (ADR-087).

**self-healing normalizer**: The invariant pipeline (`healLayoutTree`) that
automatically prunes dead branches, unwraps single-child splits, and normalizes
partition fractions to sum to 1.0 (ADR-087).

**drag shield**: The transparent full-viewport veil mounted during active tab
drags to shield sandboxed plugin iframes and editors from stealing pointer
capture (ADR-087).

**canonical document authority**: The principle that document dirty status, title,
and disk synchronization are keyed strictly by canonical path, keeping multi-split
clone tabs synchronized (ADR-088).

**bench pane**: The dedicated split pane benchmark runs mount their fixture
leaves in — created on first use, torn down + focus restored at run end
(keeps bench churn out of the user's panes).

**ribbon**: The far-left quick-access bar (`Ribbon`, `RibbonItem`).

**dock**: A collapsible side-panel host (`SideDock`). The canonical compound
"DockPanel" (packages/ui dock barrel) is the dock's content surface — the one
allowed `-Panel` spelling; all other Panel/Sidebar/Strip nouns are banned
(machine-checked by `oxlint-plugins/basalt-architecture.mjs`).

**dock group**: ADR-043's named cluster of views hosted by a dock
("dock group" is the canonical compound — the only allowed `-Group` noun, an
exception to the one-concept rule; `DockGroupStrip` is its tab strip).

**header band**: The 40px top row of the workspace grid (`HeaderBandRule`).

**active note**: The note open in the focused tab (`useActiveNoteStore`).

## Command model

**command**: A registered action in `CommandService` (packages/commands);
has an id, title, and execute function. Cross-feature command wiring lives in
`shared/commands/workspaceCommands.ts`, imported as a side-effect from the
shared barrel.

**keybinding**: A hotkey bound to a command; resolves under `when`-clauses
(packages/keybindings, `keybindings.json`).

## Note model

**note**: A markdown file in the vault (distinct from canvas/drawing/board
notes). Crate vocabulary follows: `is_note_path`, `Vault::add_note/
remove_note`, `NoteGraph::add_note/remove_note` (basalt-types/basalt-vault/
basalt-graph). The tanity index keeps its own `add_document/remove_document`
— lucene _document_ semantics, not a synonym. _Avoid_: doc, file (generic).

**vault**: The root folder of notes; indexed by `basalt-vault`.

**frontmatter**: The YAML block at the top of a note; typed per ADR-015
(`FrontmatterValue`).

**wikilink**: A `[[note]]` link; the source of graph edges and backlinks.

**embed**: `![[...]]` live rendering of media or another note (ADR-027).
_Avoid_: attachment (that's a raw binary asset).

**backlink**: An inbound wikilink to a note.

**tag**: A `#tag`; indexed with the `tag:` search operator.

**inline title**: The note title rendered from the first H1; the rename
surface (ADR-016).

## Tag model

**tag**: A `#tag` token in a note; indexed with the `tag:` search operator.

**tag key**: A tag's canonical identity — NFC-normalized, lowercase,
`/`-separated (`mainframe/test`). Indexes, comparisons, and records key on
this; the spelling a note contains is display data (`TagKey`, ADR-108).
_Avoid_: normalized tag, canonical tag

**tag segment**: One `/`-delimited component of a tag key.

**child tag**: A tag key that extends another (`mainframe/test` sits below
`mainframe`). _Avoid_: subtag, nested tag

**tag pattern**: A parsed `tag:` operand — subtree (default), descendants
(trailing `/`), or leaf (`*/name`) (ADR-109).

**tag query**: The parsed search expression, tag patterns included, evaluated
by `basalt-search`.

**tag index**: The derived in-memory tree, direct/recursive counts, and
tag→note reverse index rebuilt from vault metadata. _Avoid_: tag cache, tag
registry

**tag record**: User-owned per-tag data — display casing, color, description,
pinned. _Avoid_: tag metadata, tag settings

**tag view**: The dock view listing tags (`TagsView`).

**tag browser**: A tag view scope whose leaves are notes rather than tags.

## Task model

**task**: A checkbox line with signifiers; parsed into `TaskData` by
`basalt-task` (ADR-040).

**signifier**: An emoji marker on a task line (priority, date, recurrence,
ID, dependency). Emoji is the data format; UI uses SVG glyphs.

**kanban board**: A note with `kanban-plugin: board` frontmatter; parsed and
serialized by `basalt-kanban` (ADR-042).

**daily note**: A dated note opened from the calendar or `daily` command
(ADR-029).

## Query model

**DQL query**: A fenced `dataview` block executed by `basalt-tables`
(ADR-020/028/045). _Avoid_: SQL (it is not SQL).

**query value**: A typed column value (`TypedValue`, including `List` and
three-valued logic).

## Knowledge model

**graph**: The note-link network; `basalt-graph` compute + WebGL2 renderer
(ADR-014/044).

**graph node type**: The fill a graph node draws — note (`graph.node` muted
ink), tag (`graph.tag` green), attachment (`graph.attachment` yellow), unresolved
(`graph.unresolved` faint, drawn at 0.5 alpha), focused
(`graph.node-focused` text accent). Every type is a disc, and the priority is
Obsidian's `getFillColor()`. _Avoid_: glyph, silhouette (type is a hue here, not
a shape).

**graph series**: The six derived categorical hues (`graph.series-1…6`) used by
the tag/folder/cluster colour modes, all solved to one APCA floor. _Avoid_:
palette, colors (they are not status roles).

**canvas**: A JSON-Canvas-1.0 spatial note (ADR-028); `basalt-canvas`.
_Avoid_: viewport (retired primitive).

**node**: A canvas note — the persisted JSON Canvas entity (text, file,
link, or group). Distinct from **card**, which is the rendered panel.
Registry vocabulary: `CanvasNodeType` (document kinds), node kinds register
`toXYFlow`/`toDocument` mapping arms (`lib/nodeKinds.ts`).

**card**: The rendered XYFlow panel for a canvas **node**; unknown node
types render as muted unsupported cards.

**ghost**: The uncommitted preview during a canvas connect gesture — drawn
while dragging a link; also used for table-widget dragging.

**scene**: The full canvas runtime surface — `useCanvasScene` owns state,
refs, the save funnel (`apply`), and verbs; `SceneCore` is the stable verb
subset factories drive (`lib/scene.ts`).

**guideline**: The snapped alignment line shown while dragging a card near
other cards (from `applySnapChanges`); walls off the literal viewport
guideline primitive.

**snap**: The settled position adjustment + guideline trigger during a
canvas drag — a card snaps to the grid or a guideline (`applySnapChanges`/
`useCanvasScene`).

**drawing**: An Excalidraw-format note (`.excalidraw.md`, ADR-039).

**index**: The tantivy full-text + nucleo fuzzy search index (ADR-035).

**warm boot**: The two-tier cache load path (`VaultDb` / redb, ADR-038/052);
cold boot scans, warm boot hydrates from the cache.

## Benchmark model (ADR-045)

**benchmark entry**: A measurable leaf surface registered for the bench
kernel (`registerBenchmark` in `shared/benchmarks/registrations.ts`); one
`dev:bench:<id>` command each.

**surface**: A leaf surface the kernel measures; `SurfaceKind` =
`modal | view | note | direct`.

**spec**: A surface's declarative definition (`SurfaceSpec`:
`mount`/`unmount` seams, `tiers`, `phases`, `reps`). Feature-owned, in
`<feature>/lib/benchmark.ts`.

**driver**: The kernel's execution of one entry — rep pacing, paint gating,
stats, kind-derived restoration staircase (`runSurface`).

**kind**: The restoration class: `modal` (no platform cleanup), `view`
(close tab), `note` (delete fixture + close tab), `direct` (run a function).

**tier**: One fixture scale a surface runs, exactly one run per tier.

**fixture**: The tier's input — the real vault (graph), a JSON Canvas /
`.excalidraw` doc (canvas/drawing), a synthetic result set (search).

**phase**: One measured step of a spec: the mount phase (open the leaf,
resolve when interactive) then interaction phases (`{ id, run(ctx), note }`).

**rep**: One measured iteration of a phase; the kernel runs warmup (1) then
`reps` (default 3); `ctx.i` ranges across both for deterministic input parity.

**step**: The kernel's measured unit — `step(fn)` (flushSync commit + paint)
or `stepAsync(fn)` (dispatch → post-frame promise → frame guard). Sync rows
carry commit + paint stats; async rows are paint-only.

**stat row**: Per-phase numbers (`StatRow`: n, commitP50/mean/p50/p95/max);
the summary verdict flags `⚠ over budget` when worst p95 > 16.67 ms.

**benchServices**: The only host-touching seam in the framework
(`shared/benchmarks/services.ts`); kernel + specs stay pure.

## Plugin model (ADR-046)

**plugin**: A WASM component compiled against the versioned WIT world
(`basalt:plugin@0.2.0`); discovered from `.basalt/plugins/<id>/` directories.
Plugins contribute to the same registries as first-party features; the shell
imports no plugin code. Avoid: extension (reserve "extension" strictly for CM6
editor extensions), addon, add-on.

**plugin host**: The deep Rust module (`PluginHost` in `plugins/host/`)
that discovers, hosts, and unloads plugins. Five lifecycle methods (`boot`,
`shutdown`, `enable`, `disable`, `plugins`) plus two dispatch/read seams
(`execute_command`, `subscribers_of`). Runs plugin WASM on tokio blocking
tasks; never on the webview or Rust main thread. Avoid: plugin engine, plugin manager.

**WIT world**: The versioned typed contract (`basalt:plugin@0.x.y`) that defines
what a plugin can import (vault, metadata, editor, ui, net, storage, search)
and export (`plugin::init` / `plugin::deinit` / `plugin::handle-command`). The single
source of truth for both host-side and guest-side generated bindings. Avoid: contract,
interface (too general), SDK, plugin API.

**capability**: A named permission token declared in `manifest.json`
(`"capabilities": ["vault:read", "editor:cm6", ...]`) and enforced by the host
via a per-plugin `CapabilityGranter`. Denies WIT calls whose capability is
not granted. Avoid: permission, scope, entitlement.

**guest SDK**: The `basalt-plugin-sdk` crate that re-exports WIT-generated
guest bindings + author helpers (including the `generate_plugin!` macro);
the plugin-author-facing surface. Avoid: plugin SDK (distinguish guest SDK vs host crate),
plugin API.

**plugin port**: A host-side Rust trait interface in `basalt-plugin-host` (`VaultPort`,
`StoragePort`, `NetPort`, `EventsPort`, etc.) that decouples the `PluginHost` from the app
environment. Avoid: host interface, backend seam.

**plugin adapter**: A concrete app-side implementation in `crates/basalt-napi/src/core/plugins/`
(`AppVaultPort`, `AppStoragePort`, etc.) that satisfies a plugin port seam without leaking
host-runtime or app internals into the host crate. Avoid: port impl, plugin bridge.

**CM6 extension bridge**: The path from a plugin's declarative JSON spec
(exported via `editor::register_extension`) to a real CM6 `Extension` object
constructed on the webview side. Plugins never inject arbitrary JavaScript
into the editor.

**leaf UI bundle**: A plugin's self-contained web renderer (`<plugin_dir>/ui/`,
entry `index.html`, single-file build, zero app imports). Mounted by the host
in a sandboxed iframe over the `asset://` protocol. The only way a third party
ships real leaf pixels — host-owned renderers (`CalendarLeafHost` era) are a
first-party stopgap, not the contract. Avoid: plugin frontend, leaf app.

**plugin iframe host**: The generic host-side container
(`shared/PluginIframeLeaf.tsx`) that mounts a leaf UI bundle in
`sandbox="allow-scripts"` isolation and bridges it over `postMessage`
(`basalt:event`/`basalt:theme` down, `basalt:emit`/`basalt:ready` up, riding
the existing event bus + `dispatch_plugin_event`). No `ui/` dir = generic
JSON host fallback (`PluginLeafHost`). Avoid: webview container, plugin frame.

## Paste model (ADR-041, ADR-047)

**paste mode**: Rich-paste flavor (ADR-041) — `smart`, `keep-formatting`, or
`plain-text`; evaluated per paste by `buildRichPasteChoices` (chooser when
flavors genuinely differ). Orthogonal to cleaning.

**paste cleaning** (ADR-047): Always-on stripping of terminal artifacts inside
the CM6 `pasteExtension` — ANSI/CR/chrome glyphs, unicode whitespace, trailing
padding, dedent. Never rewrites content. `cleanPaste(text)` in
`packages/editor`, zero IPC.

**format paste** (ADR-047): The `Cmd/Ctrl+Shift+V` command that rebuilds
terminal-flattened markdown on top of safe cleaning — quote bars → `> `,
line-numbered runs → fenced code, cycled list markers → numbered, prose
reflow. Marked in the DataTransfer via `FORMAT_PASTE_MARKER`.

**widget carving**: Splitting a paste that would become one HTML widget into
Markdown residue plus smaller **widget islands**. Runs in
`basalt_paste::carve` only when the lane is `widgetAsset`; each island is a
block container that holds a control/canvas/frame/custom element and no prose,
replaced in the Markdown by a `U+E001<index>U+E001` sentinel. Nothing is carved
when the response is only a card (whole-document widget stays) or when an island
loads anything external. _Avoid_: HTML splitting, fragment extraction, widget
chopping.

**widget island**: One carved, self-contained document written through the normal
attachment policy and embedded as `![[file.html]]` (card) or `![[file.svg]]`
(rendered diagram). Distinct from a **widget asset**, which is the whole-paste
fallback.

## Agent tooling (dev-only)

**agent tool**: A named, schema-described capability the running app exposes to a
coding agent through `window.__basaltAgent` (`shared/agent/catalog.ts`), called
by `bun run agent:call <tool> '<json>'`. Reads stores and commands the UI already
uses; never the DOM. _Avoid_: debug hook, dev command, CDP script.

**tool registry**: The dev/`VITE_BENCH=1`-only handle installed from a gated
dynamic import in `main.tsx`. Absent from release bundles — `build:renderer` runs
`check:agent-docs --bundle`, which fails the build if any part of it leaks.

**agent tool catalog**: The pure, import-free descriptor table (name,
description, JSON Schema, annotations, runtime) that the registry, `agent:list`
and `check:agent-docs` all read. One source of truth; the README table is held
to it in both directions.

**runtime tag**: Where a tool executes. `renderer` (page JS) is the only runner
today; the union widens when a main-process or protocol-only runner exists, and a
capability page JS cannot reach is never re-measured in-page.

**remote image chip**: The live-preview affordance for a `![](https://…)` the
renderer will not load (production `img-src` has no `https:`). Shows the host and
one explicit `Save` action that materializes the bytes through the host's media
allowlist and rewrites the Markdown to `![[path|alt]]`. _Avoid_: broken image,
lazy image, remote embed.

## Vault read model (ADR-107)

The write side has one choke point (ADR-063); the read side has one ingress.

- **data family** — the four vault-derived read groups: tree, tags, links,
  assets. Each has exactly one owner store; a new surface picks a family
  instead of inventing a refresh rule.
- **change batch** — `Vault` emits one `VaultChange` per mutation. The host
  `ChangePublisher` coalesces app and external changes into one
  `vault://batch-file-changed` `{ generation, revision, origin, changes,
  flags, truncated }`. Generation is owned by `vault::stage`; a stale batch
  is dropped.
- **owner store** — tags, backlinks, tree, and assets expose `apply(batch)`,
  `ensure(key)`, `reset()`, and one coalesced refresh. An epoch captured before
  an await discards a read that started before a vault switch.
- **derived read** — a view renders the owner store; it does not call
  `get_tag_counts`, `get_backlinks`, `get_assets`, or `get_vault_tree` itself.
  `AppEventBridge` is the only `vault://batch-file-changed` listener.
- **invalid frontmatter** — a block the indexer cannot parse. The properties
  widget is not offered; the note shows the raw YAML with an `InvalidYaml`
  diagnostic so the text stays editable and the panel cannot disagree with the
  index.

## Layer rules (seams agents must not cross)

- features/ import only their own `index.ts` surfaces; cross-feature wiring
  lives in shared/ (types-only exception via `types.ts`).
- packages/ NEVER touch the host runtime (`electron`), IPC, or Zustand (ADR-002/007).
- crates/ are pure compute — the native command layer
  (`crates/basalt-napi/src/commands/`) is the only place that binds them to
  the app.
