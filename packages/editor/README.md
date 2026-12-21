# `@workspace/editor`

CodeMirror 6 markdown editing surface for Basalt: live preview, reading
mode, read-only preview panes, and block widgets, all driven by **one
registry-assembled Lezer grammar**. The package is pure CM6 primitives —
**no React, no host IPC, no business state** (ADR-005 layer rule; no source
file imports React). Two deliberate guarantees shape everything below:

1. **Block widgets render DOM-only** — one HTML emitter per widget, no React
   host, no portal anchors (see [Block widgets](#block-widgets--dom-only-renderer)).
2. **Syntax is registry-driven** — every Basalt syntax is one manifest folded
   into a single parser; there is no second grammar list (ADR-026).

~130 TS modules across `syntax/`, `preview/`, `input/`, `block-widgets/`,
`frontmatter/`, `styling/`, `perf/`, `lib/` (see [Architecture](#architecture)).

Exported surface: a barrel (`src/index.ts`, pinned exactly by
`tests/api/public-api.test.ts`) plus documented subpaths (`package.json`
`exports`). External consumers import only from these two surfaces.

---

## Public API

### Barrel — value exports (exact list)

````ts
import {
  attachScrollHeader, // ADR-016 title slot into .cm-scroller
  activeNoteTitle, // title of the focused (else first) markdown editor
  buildTaskLine, // canonical "- [x] …" line (Rust serializer mirror)
  clearEditorCaches, // drop all editor-rendered content caches
  clearQueryCache, // drop cached DQL results (vault reindex)
  clearTaskQueryCache, // drop cached ```tasks results
  contextMenuExtension, // right-click state capture, no UI
  createEditorExtensionGroups, // extensions partitioned for isolation benchmark
  createEditorExtensions, // the full production stack
  findActiveMarkdownEditor, // focused (else first visible) EditorView
  handleTagsInLine, // #tag marks for one line, skips code blocks
  readingExtensions, // full reading-mode stack (ADR-022)
  readingModeExtras, // reading-only pieces for the mode compartment
  refreshBlockWidgets, // refresh live tasks + DQL widgets in place
  refreshTaskQueryWidgets, // refresh live ```tasks widgets in place
  renderModeReading, // extension: force full render ("reading" facet)
  requestPreviewRebuild, // one synchronous preview rebuild (WASM boot race)
  sanitizeHtml, // DOMPurify strict allow-list (the XSS boundary)
} from "@workspace/editor";
````

Type exports: `EditorConfig`, `EditorExtensionGroups`, `ContextMenuState`,
`TaskQuery`, `QueryResult`, `TaskRowActionFn` (compile-time-pinned in
`public-api.test.ts`).

**Not in the barrel** (reachable only via relative import or their home
module, or the `./types` subpath): `previewExtensions()` and `renderModeFacet`
/ `RenderMode` live in `editor.ts` / `preview/render-mode.ts`;
`FetchLinksFn`/`FetchTagsFn` live in `types.ts`. The barrel is a consumer
contract — new external imports must update both `src/index.ts` and the test.

### Signature notes

- `createEditorExtensions(config: EditorConfig): Extension[]` — the full
  production stack. Group composition order (behavior, not accident):
  `base → syntax → input → livePreview → suggestions → links → blockWidgets`
  (`editor.ts:39`).
- `createEditorExtensionGroups(config): EditorExtensionGroups` — the same
  stack partitioned into seven named groups (`base`, `syntax`, `input`,
  `livePreview`, `suggestions`, `links`, `blockWidgets`) so the typing
  benchmark can attribute per-keystroke cost (ADR-012/040). The union of all
  groups equals the full stack.
- **Markdown authoring keymaps (ADR-012 §5):** The `input` group registers custom keymaps
  (`fencesKeymap`, `tableNavigationKeymap`, `foldKeymap`, `historyKeymap`)
  followed by `markdownKeymap` (Obsidian-parity list continuation on Enter, double-Enter
  list exit, Backspace list unindent via `deleteMarkupBackward`), `closeBracketsKeymap`
  (pair deletion), `defaultKeymap` (Backspace `deleteCharBackward`, Delete, word
  deletions with `preventDefault()` keeping the key-event queue from backing up), and
  `indentWithTab` (Tab/Shift-Tab indent/outdent outside tables while table navigation
  preserves cell navigation precedence).
- **Selection & caret stability (Obsidian parity):** The `base` group registers
  `EditorState.allowMultipleSelections.of(true)`, `drawSelection()`, and `dropCursor()`,
  drawing selections with themed DOM layers (`.cm-selectionBackground` using `--sat-editor-selection`
  and `--sat-editor-selection-blur`) instead of browser-native selection ranges that glitch
  over custom widgets and tables. The `input` group adds `rectangularSelection()` and
  `crosshairCursor()` for multi-cursor and column edits.
- **Syntax safety & feedback (Obsidian parity):** The `base` group registers
  `highlightSpecialChars()` to surface invisible/zero-width/control characters
  (`.cm-specialChar` styled with `--sat-text-muted`) that could corrupt syntax or
  layout. The `input` group registers `bracketMatching()` (styling `.cm-matchingBracket`
  and `.cm-nonmatchingBracket` with `--sat-accent-primary` and `--sat-state-danger` tints)
  for visual pair feedback, and `indentOnInput()` for reactive block indentation.
- `readingExtensions(config)` / `readingModeExtras(config)` — both take the
  same **inline** config shape (there is no `ReadingConfig` type):
  `{ runQuery?, runTasksQuery?, onOpenLink?, onOpenTag?, openExternalLink?,
resolveAsset?, parseFrontmatter? }` — optional faceted callbacks. See
  [Single renderer](#single-renderer-adr-029).
- `contextMenuExtension(onContextMenu: (state: ContextMenuState) => void)` —
  captures right-click position + selection (`{ from, to, text, isWord }`)
  and `inTable`; on a rendered table widget it first moves the caret into the
  table source so the table submenu appears. Pure state capture. It also
  installs `openContextMenuFacet`, which selectable widgets (media embeds)
  call through the kernel when `ignoreEvent` keeps the native contextmenu out
  of CM; that state carries `embed: { from, to, target, kind, resetText }` for
  remove/reset actions.
- `attachScrollHeader(view, slot): () => void` — slots a full-width header
  block as the first child of `.cm-scroller` and sets the `data-basalt-title`
  layout flag; returns a cleanup. The caller owns the React root (ADR-016).
- `buildTaskLine(parts: TaskLineParts): string` — TS mirror of the canonical
  serializer in `crates/basalt-task/src/serializer.rs` (signifier layout
  `- [x] desc 🔺 ➕… 📅… 🆔… #tags`). Tasks are text; the editor is the only
  file writer (ADR-040).
- `handleTagsInLine(lineFrom, lineText, codeBlockRanges, collector)` — scans
  one line for `#tags`, adds `cm-live-tag` marks, skipping code-block ranges.
- `sanitizeHtml(raw): string` — the one XSS boundary: DOMPurify under the
  browser's own HTML5 parser (closes the mXSS class server-side sanitizers
  can't). Strict allow-list shared by every HTML render surface; insert the
  result verbatim into HTML sinks (`preview/html-sanitize.ts`).
- Cache/refresh API: `clearEditorCaches` invalidates the caches whose contents
  depend on vault data — DQL results, ```tasks results, and drawing SVGs (the
  `.svg` itself can change on disk). It deliberately skips the caches keyed by
  the text they render (mermaid SVG, KaTeX HTML): a vault save cannot stale
  those, so clearing them only re-rendered every diagram in the note. Those
  stay FIFO-bounded and are cleared explicitly by `clearMermaidCache` /
  `clearMathCache` on theme change or vault reload. `clearQueryCache` /
  `clearTaskQueryCache` target query caches specifically;
  `refreshTaskQueryWidgets`/`refreshBlockWidgets` refresh mounted widgets in
  place.

### Subpaths (`package.json` `exports`)

| Subpath             | Surface (pinned by `public-api.test.ts`)                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| `/table-mutations`  | `insertRowAbove/insertRowBelow/deleteRow/insertColumnLeft/insertColumnRight/deleteColumn`      |
| `/table-navigation` | `tablePositionAtCursor`                                                                        |
| `/task-signifiers`  | `parseTaskSignifiers`, `cycleStatus`, `statusToCheckboxChar`, `statusFromCheckboxChar`         |
| `/paste-extension`  | `cleanPaste`, `FORMAT_PASTE_MARKER`, `PasteRichChoice`                                         |
| `/live-preview`     | `livePreviewField`, `getBlockWidgetModel`                                                      |
| `/types`            | `EditorConfig`, `FrontmatterModel`, `FetchLinksFn`, `FetchTagsFn`, paste/frontmatter types     |
| `/active-editor`    | `findActiveMarkdownEditor`                                                                     |
| `/editor-benchmark` | `editorBenchmarkState`, `runTypingBenchmark`, `runIsolationBenchmark`, `formatBenchmarkReport` |
| `/watchdog`         | `startWatchdog`, `stopWatchdog`, `getWatchdogStats`, `formatWatchdogReport`                    |
| `/note-open-trace`  | `noteOpenTrace` note-open benchmark tracing (type `NoteOpenTraceMark`)                         |
| `/lens`             | `lens.attach/detach/toggle/reset/flush/snapshot/formatReport` — EditorLens (dev/bench only)     |
| `/test-utils`       | `makeCollector` (preview-walk test collector)                                                  |

### EditorLens (`/lens`)

Structural introspection for debugging the pipeline itself, not a profiler.
Attaches through public seams only (`appendConfig` + `EditorView.updateListener`,
the widget kernel's lifecycle hooks, explicit measure-site calls) — it never
patches a CM method or a prototype. While attached it records:

- rAF-sampled frames: dispatch updates vs **measure-phase** updates (a
  `ViewUpdate` with zero transactions is CM re-running the view after layout),
  transactions, doc/selection/geometry/height changes;
- a bounded `BlockWidget` ledger keyed by `specId + key`: construct, `eq`
  hit/miss, `toDOM`, `updateDOM`, `destroy`;
- `requestMeasure` calls split by site (`block-controller`, `embed-media`,
  `capabilities`) instead of one global count;
- signals: same widget identity drawn three frames running, measure loop with
  no dispatch behind it, update storm with no doc/selection change, and CM's own
  `"Measure loop restarted more than 5 times"` warning (which production builds
  drop, because `console` is erased).

Unattached cost is one boolean check per widget event. Driven by the
`dev:lens`, `dev:lens-reset`, `dev:lens-report` palette commands, which write
`editor-lens.md` through `write_dev_report` — the report is a file, not a
panel, so a dump works with devtools closed and in the `VITE_BENCH` build.

The `defineBlockWidget` (`registerBlockWidget` is a deprecated alias),
`registerSyntaxManifest`, and facet seams
(`resolveAssetFacet`, …) live in **internal** modules
(`block-widgets/registry.ts`, `syntax/registry.ts`, `facets.ts`) — they are
not subpaths; the public surface is the barrel only.

---

## Markdown Syntax Registry (ADR-026)

All Basalt markdown syntax is **one Lezer grammar**, assembled from
registered `SyntaxManifest`s (`src/syntax/registry.ts`) — never hand-listed
per file. `createBasaltGrammar()` folds each manifest's `grammar` into the
single `MarkdownConfig[]` (identity-deduped, in manifest order) consumed by
every `markdown({ extensions })` call across edit, reading, and preview
surfaces (`editor-groups.ts:72`, `editor.ts`).

```ts
interface SyntaxManifest {
  id: string; // e.g. "wikilink", "frontmatter", "dql"
  description: string; // why a custom node is/isn't needed
  nodeNames: string[]; // Lezer nodes this syntax addresses in the ONE parser
  grammar?: MarkdownConfig[]; // custom configs, ONLY for parser collisions
  hiddenMarks?: string[]; // delimiter nodes live-preview hides/mutes
  fixtures: string[]; // real docs — the mandatory coverage-test gate
}
```

Registered syntaxes (`basaltSyntaxManifests`): `[[wiki-links]]` **and
`![[…]]` embeds**, YAML frontmatter, `==highlight==`, GFM tables, HTML
blocks, `$…$`/`$$…$$` math, `[x]/[/]/[-]` task-list statuses, and the typed
**Basalt fenced blocks** (` ```tasks/task ` → `TasksQuery`,
` ```dql/dataview ` → `DqlQuery`, ` ```mermaid ` → `Mermaid`).

**Built-in markdown stays built-in.** Tables and HTML blocks declare their
base-parser node names (`Table`, `HTMLBlock`) with no custom `grammar`; the
registry never renames built-in nodes. The one exception: Basalt's own fenced
languages. The base parser emits plain `FencedCode`, which would force every
consumer to re-derive the info tag with its own regex — so a single
tagged-fence parser (`syntax/fenced-blocks.ts`, `before: "FencedCode"`)
re-emits those three tags as **typed nodes** with the same span and caret
behavior; every other tag falls through to the base parser untouched.

**Adding a block language** (built-in) = one `BlockLanguage` descriptor row in
`syntax/block-language-data.ts`, owning its aliases, typed node, widget/theme
contribution, hidden marks and spellcheck policy. The fence map, reserved-tag
set, grammar manifest rows, widget claims and rendering registration are derived
from that row. Plugins use the runtime seams below. The merged tag map builds
the ONE tagged-fence parser inside `createBasaltGrammar()`, so no grammar row or
new regex is needed.

**Plugin ecosystem seams** (exercised by `tests/api/plugin-seams.test.ts`) —
the runtime registration surface. The registries are internal modules
(relative imports within this package); the public surface is the `@workspace/editor`
barrel only:

| Module (internal)               | Register / read                                              | What it opens                                                                                 |
| ------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `src/block-widgets/registry.ts` | `defineBlockWidget(spec)`                                    | render any node as an interactive/`dim` widget via the single live-preview walk               |
| `src/syntax/registry.ts`        | `registerSyntaxManifest(manifest)`                           | contribute grammar `MarkdownConfig`s, node declarations, and `hiddenMarks` to the ONE grammar |
| `src/syntax/block-languages.ts` | `registerBlockLanguage(config)`, `unregisterBlockLanguage(id)`, `blockLanguageDescriptors()` | reserve aliases, claim the typed node and contribute the widget in one call |
| `src/facets.ts`                 | `resolveAssetFacet`, `openExternalLinkFacet`, `openTagFacet` | read the host-injected link/asset behaviour                                                   |

The live-preview walk routes plugin contributions on every surface: unknown
node types get a block-widget pass in `dispatchNodeCategory`'s default arm,
plain `FencedCode` gets a widget pass before the code-block chrome claims it,
and typed plugin nodes ride the same path as `TasksQuery`/`DqlQuery`/`Mermaid`.
All registries are module-global — plugin `enable()` registers at boot, before
editors are created. `BlockLanguageRegistration.dispose()` (or
`unregisterBlockLanguage`) removes the reservation, typed node and widget
claim together; `unregisterSyntaxManifest` does the same for manifests. A
built-in alias is refused at registration with the owning block language named
in the diagnostic.

**Precedence is declared per parser, not by list order:**

| Syntax             | Precedence                                     | Why                                                                    |
| ------------------ | ---------------------------------------------- | ---------------------------------------------------------------------- |
| `==highlight==`    | `after: "Emphasis"`                            | base emphasis wins the opener at the same position (`highlight.ts:50`) |
| `$…$` inline math  | `after: "Emphasis"`                            | `_$x$_` → Emphasis wraps InlineMath (`math.ts:59`)                     |
| `![[…]]` embed     | `before: "Image"`                              | `Image` would swallow `![` (`wiki-links.ts:62`)                        |
| `[[…]]` wikilink   | `before: "Link"`                               | base link parser would steal `[[` (`wiki-links.ts:56`)                 |
| frontmatter `---`  | `before: "HorizontalRule"`                     | HR parser would steal the opener (`frontmatter.ts:20`)                 |
| tagged fences      | `before: "FencedCode"`                         | re-emit fences before the base block parser (`fenced-blocks.ts:80`)    |
| `$$…$$` block math | `before: "FencedCode"`                         | idem (`math.ts:118`)                                                   |
| task statuses      | `after: "SetextHeading"`, `before: "TaskList"` | one parser for all six statuses (`task-status.ts:49`)                  |

**Coverage gate:** `registry.test.ts` parses every `fixture` and asserts each
declared `nodeNames` entry appears — the mandatory contract that caught the
`![[` vs `![` Image collision. Fixtures must cover every collision-relevant
form. `hiddenMarks` entries fold into the shared `HIDE_MARKS` set
(`preview/mark-hiding.ts` via `syntaxHiddenMarks()`), so live preview
automatically hides the delimiters the manifest names.

Consumers address parsed nodes by the declared names — e.g. the embed chip
walks `WikiLink`/`EmbedMark` from the same parser. The registry is the schema
preview/input features rely on.

---

## Single renderer (ADR-022)

The editor uses **one CodeMirror 6 view** for live preview and reading mode:
same grammar, same `livePreviewField` StateField, same view — only the
mode-compartment extensions differ.

`renderModeFacet` (`preview/render-mode.ts`) is the single
`Facet<RenderMode>` carrying the surface mode — `"live" | "reading" |
"source"` (default `"live"`; `"source"` reserved). Every cursor-gating
decoration and block-widget layer reads it instead of re-deriving the mode:
in live mode, raw syntax is revealed on the caret line; in reading mode
everything renders fully. The pre-built extension `renderModeReading` sets
the facet to `"reading"`.

The package ships the two reading pieces the app composes:

- `readingExtensions(config)` — the full reading-mode stack: shared markdown
  grammar + code highlighting + live-preview plugins (same as live mode),
  plus task chrome (`TASK_CHECKBOX_THEME`; checkboxes and signifier chips come
  from the preview walk), all block
  widgets rendered rich, embed media plugin, `readingLinkHandler()`, and
  `EditorView.lineWrapping`, with the `resolveAsset` / `openTag` /
  `openExternalLink` facets injected from the config.
- `readingModeExtras(config)` — only the reading-specific compartment pieces:
  task chrome, block widgets, embed media, link handler, `renderModeReading`,
  `EditorState.readOnly.of(true)`, `EditorView.editable.of(false)`. The
  shared grammar + live-preview stay **outside** the compartment.

The package itself owns no controller: the app's
`EditorController.setMode("edit" | "reading")` swaps the compartment without
recreating the view. In reading mode `handleEmbedNode`
(`preview/embeds.ts:124`) returns early — the caret-reveal never applies and
media rendering is owned by the `media`, `drawing` and HTML-card block-widget
kinds (ADR-084). Task checkboxes
stay clickable on readOnly states (they dispatch a doc change; Obsidian
parity, ADR-040).

Read-only preview panes (search results) use `previewExtensions()`
(`editor.ts:57`): grammar + highlighting + live preview + **dim-mode
frontmatter** (tinted YAML, no parser/panel) + the HTML/table/mermaid/math
widgets + `renderModeReading` + line wrapping — no DQL/tasks, no
interaction.

---

## Block widgets — DOM-only renderer, no React host

Historical note: the widget layer used to mount React islands
(`TaskQueryBlock.tsx` + a `taskQueryRendererFacet`); that host is gone.
Block widgets are **DOM-only** end to end — the package kept its purity rule
(ADR-005) and shaved a React reconciler off every keystroke (ADR-012).

For ```tasks, one emitter serves every surface
(`block-widgets/task-query-html.ts`):

```
renderTaskQueryResult(result, parsed, { interactive })
```

- `interactive: false` (reading, search preview, PDF export): static rows,
  `span` checkboxes, no chrome.
- `interactive: true` (live preview): the **same** structure plus the native
  toolbar and per-row action menus, with `button` checkboxes. One stylesheet
  (`TASK_WIDGET_THEME`) for every surface.

Interactivity is bound by `bindTaskQueryInteractions(div, view, from, to,
parsed, deps)` (`task-query-interactions.ts`): one **delegated** listener set
per subtree on the shell div (survives `innerHTML` swaps; re-bound after each
swap so handlers never stack), toolbar edits rewrite the block body through
an undoable `view.dispatch`.

The live gate is the render-mode facet — no other mode flag exists
(`task-query-widget.ts:360`):

```ts
const isLive = state.facet(renderModeFacet) === "live";
```

`inCursor` (raw-source reveal under the caret) is live-mode-only
(`parse` at `task-query-widget.ts:334`); `ignoreEvent` returns `true` so a
click inside the block never moves the caret into it (only the code-toggle
reveals raw text). Content stays cached per query text; the refresh functions
re-render mounted, viewport-visible widgets in place (ADR-012
widget-detachment rule: `toDOM` verifies attachment before painting).

Widget roster (defined via `defineBlockWidget` in `block-widgets/kernel.ts`,
arbitrated by `blockWidgetSpecsFacet` in `contract.ts`, dispatched from the
live-preview walk):

| Widget                 | Node              | Module                                                                |
| ---------------------- | ----------------- | --------------------------------------------------------------------- |
| Frontmatter properties | `YAMLFrontMatter` | `block-widgets/frontmatter-block.ts` (+ `frontmatter/` widget domain) |
| Sanitized HTML blocks  | `HTMLBlock`       | `block-widgets/html-block.ts`                                         |
| Rich tables            | `Table`           | `block-widgets/table-widget.ts` (+ `tables/render.ts`, `table-*.ts`)  |
| Mermaid diagrams       | `Mermaid`         | `block-widgets/mermaid-widget.ts`                                     |
| Math / KaTeX           | `BlockMath`       | `block-widgets/math-widget.ts`                                        |
| DQL results            | `DqlQuery`        | `block-widgets/dql-widget.ts`                                         |
| Task queries           | `TasksQuery`      | `block-widgets/task-query-widget.ts`                                  |

### Beside-source preview (`previewWhileEditing`)

A spec can keep its rendered output on screen while the caret reveals the raw
source. The kernel mounts the **same** `BlockWidget` (same `mount`, same data
plane, same measure path) as a point decoration on the block's last line, with
`BlockSource.revealed = true`; there is no second widget type and no second
walk. Math opts in so a `$$…$$` block stays rendered under the line being
edited.

- Reveal is focus-gated (`DecorationContext.hasFocus`): an unfocused pane
  keeps the rendered presentation instead of showing half-edited markdown.
- The point sits at the end of the block's last line. The preview is only
  emitted when the opening delimiter starts its line and closing delimiter
  ends it — a block widget is only legal on a line boundary and the math
  preview is block-level, so a mid-line `$$…$$` keeps raw source while edited
  (Obsidian renders that case inline; Basalt does not, to keep the height map
  honest).
- `mount` drops collapsed-only chrome when `source.revealed` (the reveal chip)
  and the kernel marks the preview `aria-hidden` in the math spec.
- `contentSpan(source)` turns a click on the preview into "select the source
  it renders" — the kernel dispatches the selection (`anchor` at the end), so
  typing rewrites the equation body while `$$` survive.
- A revealed preview keeps its DOM across edits (`updateDOM`, data request
  reloaded on key change); collapsed widgets still rebuild on content change.
- A predicate form (`(source) => boolean`) declines the preview for sources
  with nothing to render, e.g. empty `$$ $$`.
- Plain `[[wikilink]]` links keep their normal inline rendering only: a caret
  touching the link reveals the raw source in place and never mounts a
  beside-source copy. Enter commits a picked link after `]]`; Tab keeps the
  caret inside the brackets and opens the link-continuation choices (`#`
  heading, `^` block, alias/display text).
- A beside-source preview is a non-selectable mirror (`data-widget-placement="preview"`,
  no `data-widget-from`/`data-widget-to` stamp) mounted only from a real
  widget spec's `previewWhileEditing` (embeds, math, media). Replacement
  widgets keep the span stamp and are the only pointer hit-test candidates.

Callouts are deliberately **not** a block widget (ADR-104): the handler in
`preview/callouts.ts` paints line classes, replaces only the header line, and
leaves the body as real editor lines — so tables, math, mermaid, embeds, and
nested callouts inside a callout render through the normal walk. Block widgets
inside a callout claim the card through `blockShellClassFacet`
(`cm-callout-shell`); the shell — not the widget root — is the card for the
rows a widget replaced, including the closing row's bottom edge
(`cm-callout-shell-last`), because line classes never reach a replaced line.

Chrome ownership is split (`preview/callout-chrome.ts`): the **ring** follows
the outermost callout, so nested callouts never draw a ring inside a ring; the
**chip** follows the edit unit. A nested widget keeps its own `</>` chip,
because an `events: "own"` widget is atomic and ignores DOM events, so its
chip is the only door to its source; the callout chip appears only over the
callout's own lines and switches the container to raw via `calloutRawField`.
The ring measures the container's **rows**, not document lines: a block widget
replaces its lines, so a line-only end lookup ends the ring at the header —
`rowElementAt` resolves `.cm-line` *and* `.cm-block-shell`. Geometry is read
inside `view.requestMeasure`, never in the pointer handler.

Exactly one chip is visible: widget chips carry `cm-widget-source` and reveal
on their own row's hover (or keyboard focus), and the chrome sets
`cm-callout-chip-active` on `.cm-content` while the callout chip is up, which
suppresses them, so a focused widget cannot light a second control.

One painter per row: the container paints the card across *all* its rows,
nested callouts included; a nested callout keeps the parent background and
paints its own inset card 16px in (`cm-callout-nested-card`), so two cards
never share one line's colour. A construct that draws its own card keeps it
only as an inset: fenced code paints a nested card (16px in, own padding and
corners), while the HTML block and nested quote accents drop their box.
Rows are measured at fractional heights, so each row bleeds 1px of the card
colour into its successor (`box-shadow`) — the neighbour paints the same
colour, which kills the hairline seams a per-row background otherwise leaves.
The header
line ends its paragraph (`syntax/callouts.ts`), which lets a GFM table start
directly under `[!type]`.

Table cells are the one static surface. `markdown/` walks the same Lezer tree
(inline nodes only) and returns DOM; `tables/render.ts` installs it per cell.
The rules:

- never build markdown HTML with `innerHTML` (lint-enforced);
- never create a second body renderer — a container either is CM lines or is
  inline-only;
- no legacy path: a replaced renderer is deleted in the same change, not kept
  behind a flag;
- every grammar node must be covered by `tests/parity/matrix.ts` in every
  container that can host it (`unhandled` must stay empty).

`commonBlockWidgetExtensions(config?)` (`block-widgets/common.ts`) registers the
HTML/table/mermaid/math widgets plus themes unconditionally, and adds DQL
(needs `runQuery`/`onOpenLink`) and tasks (needs `runTasksQuery`, plus
`onToggleTask`/`onEditTask` for the row-action seams) when their callbacks
are supplied. The frontmatter widget is a separate group
(`frontmatterBlockWidgetGroup`) gated on a configured parser, with
for read-only panes.

---

## Embeds (ADR-084)

`![[…]]` embeds render through the same block-widget kernel as every other
syntax-node-matched block — there is no embed-specific `WidgetType` host:

- **Facet seam** — `resolveAssetFacet` (`facets.ts`, not `types.ts`) injects
  the target→URL resolver from the feature layer; `packages/editor` stays
  pure.
- **Media block spec** — `mediaBlockSpec` (`block-widgets/media-widget.ts`,
  id `media`) claims resolvable local `![[image|700]]`, `![[clip.mp4]]` and
  `![alt](image.png)` targets in both live preview and reading mode, renders
  `<img>`/`<video>`/`<audio>`/`<iframe>`, and adds source/zoom chrome plus a
  drag-resize handle that writes the width back into Markdown.
  `MEDIA_WIDGET_THEME` styles those elements and the fallback.
- **Drawing block spec** — `drawingBlockSpec`
  (`block-widgets/drawing-widget.ts`, id `drawing`) claims
  `![[Drawing.excalidraw]]` through the injected `getDrawingSvg` facet and
  opens the drawing leaf on click; it carries no hover chrome, since a `</>`
  toggle would reveal Excalidraw JSON.
- **HTML card** — `![[widget.html]]` is handled by `EmbedHtmlCardWidget` in
  `preview/embeds.ts`: a cheap card off the caret line, handing "Open" to the
  sandboxed `widget://` asset leaf.
- **Chip fallback** — `handleEmbedNode` / `handleMarkdownImageNode`
  (`preview/embeds.ts`) walk `WikiLink`/`EmbedMark` and `Image` nodes in the
  single fused walk and emit a compact `EmbedChipWidget` for unresolved,
  remote or otherwise unclaimed targets. The caret reveals raw source for
  those; valid media has no WYSIWYM reveal. Rich table cells route embeds
  through `renderInlineText` + `markdown/media.ts`, called from
  `tables/render.ts`.

`scanEmbedWikiLinks` remains exported from `input/embed-utils.ts` as a pure
helper; it is not a reading-mode emitter.

---

## Live-preview engine (ADR-012)

`preview/live-preview.ts` owns one `livePreviewField` StateField fed by a
**single fused pre-order walk** (`preview/collector/`) — every decoration
(headings, blockquotes, callouts, code blocks, lists, inline marks, tables,
mark hiding, tags, block widgets, HR) is collected in one pass for a **window**
(viewport + overscan + selection), never the document. The field stays a
StateField because CM6 forbids block decorations from ViewPlugins; a
`WindowSyncPlugin` feeds the viewport in through `setPreviewWindow`. There is no
doc-size threshold, no lazy position mapping and no idle scheduler: a doc change
rebuilds the window. `previewBuildModeFacet.of("document")` is reserved for the
PDF/print snapshot. `requestPreviewRebuild` is the one sanctioned synchronous
catch-up for the boot-time WASM parse race.

The live-preview and input engine incorporates three key performance pillars:

- **Change-Filtered Window Updates:** Task checkboxes and signifier chips (`handleTaskMarkerNode`) and tag marks run inside the single preview walk; ordinary edits map the cached decoration sets through `ChangeDesc` instead of re-traversing the viewport syntax tree.
- **In-Place DOM Recycling (`updateDOM`):** Custom inline chips, task checkboxes, and math widgets implement `updateDOM` to mutate DOM nodes directly without full rebuilds.
- **AST Leaf Fast-Exits & Static Singletons:** `walk.ts` skips leaf nodes (`Text`, `CodeText`) to eliminate redundant child checks, while static widgets (`horizontalRuleWidget`, `codeFooterWidget`) reuse cached singletons.
- **Layout Containment & Height Estimation:** Heavy block widgets specify explicit `estimatedHeight` and are styled with CSS `contain: layout style` to prevent line measurement reflow loops and scroll-anchor jumps.

### Block widget geometry — the kernel frame is measured

CodeMirror builds its `HeightMap` from each measured child's
`getBoundingClientRect().height` (`measureVisibleLineHeights`) — the **border
box**. `getBoundingClientRect()` excludes CSS `margin`, and both caret gestures
read positions through that map:

- `posAtCoords()` maps a click y to a line via the map;
- `moveVertically()` (arrow up/down) takes the real DOM caret rect, steps by
  `heightOracle.textHeight / 2` (≈9px at the default 16px face) and looks the
  result up in the map.

A vertical `margin` on the measured element adds real layout space that the map
does not know about, so every line below the widget is shifted in map
coordinates. The symptoms are exact: **a click must land above the line to put
the caret on it**, and **arrow keys skip one or two lines**, cumulatively per
widget (one callout used to cost 30px ≈ 1.2 lines; three of them above the
caret ≈ 3.5 lines). The bug shipped twice — 2026-10-15 `cea7a46c` fixed six
widget types, then the callout/plugin-block themes reintroduced it.

The kernel therefore owns the measured element. `mount()` returns widget
**content**; the controller wraps it in one `.cm-block-frame`
(`block-widgets/frame-theme.ts` — `display: flow-root`, `margin: 0`, no
padding), and that frame is the element CodeMirror measures. A container shell
(a callout claiming the widget) adds its classes to the frame itself, so the
shell's paint and inset ride on the measured element while the content keeps
its own layout.

Rules for widget authors:

1. Return content from `mount().el`. Vertical rhythm on the content root —
   margin or padding — sits inside the frame and is included in the measured
   height; the frame's `flow-root` formatting context contains child margins.
2. If the gap must stay visually transparent (a painted box with a background or
   border), put the rhythm padding on a content-root wrapper around the painted
   element:

   ```ts
   // mount() — the root is content inside the kernel frame
   // (block-widgets/plugin-block-widget.ts)
   const root = document.createElement("div");
   root.className = "cm-plugin-block-root"; // { padding: 0.5rem 0 }
   const box = document.createElement("div");
   box.className = "cm-plugin-block"; // { margin: 0; padding: 0.75rem 1rem; border }
   root.appendChild(box);
   return { el: root };
   ```

3. Keep the measured geometry margin-free: no vertical margin on
   `.cm-block-frame`, on `.cm-block-shell` (the same element when a container
   claims the widget), or on `.cm-line`. Widget themes own their content box;
   the frame presents zero margin to the height map.
4. Padding on a `.cm-line` is measured, so clicks stay correct. It does change
   arrow travel: during an upward move `posAtCoords` treats the text-less top of
   a line as padding and hops over that line. A line is skipped when
   `padding-top > lineHeight + (dead space below the incoming line's text) - textHeight/2`,
   i.e. only lines much taller than their text are affected. Prefer
   `line-height` over large vertical padding for line rhythm.

This contract is documented here and in the widget contract
(`block-widgets/contract.ts`), and reported at runtime by
`warnOnBlockFrameVerticalMargin` in `block-widgets/root-geometry.ts` (dev-only:
a frame margin from a plain stylesheet, an inline style, or a third-party
plugin spec logs a console error naming the spec). The error fallback a widget
controller mounts when a spec fails gets the same frame; its styling lives in a
scoped base theme rather than in code-block typography. Editor-facing plain CSS
scopes its selectors with `.cm-editor`, matching the specificity of injected
styles.

Remaining blind spots: a `WidgetType` used directly (not through the
block-widget kernel) does not reach the runtime probe, and production builds
drop the runtime probe.
### Content scope — prose vs chrome

A widget that renders authored note prose as native DOM opts its root into the
shared content recipe by adding `sat-prose` (ADR-0137):

```ts
const root = document.createElement("div");
root.className = "cm-code-card sat-prose";
```

The recipe is the marked `prose-scope` section of
`packages/ui/src/styles/editor.css`: headings, paragraphs, marks, links, lists,
quotes, inline code, `pre`, the table grid, media and rules, all reading
`--sat-*` tokens. Every selector is wrapped in `:where()`, so the recipe has
zero specificity and a widget's own class rule wins by cascade order instead of
by a selector arms race.

- **Opt in** when the root renders the note body as native DOM. The sanitized
  HTML block, the Markdown table and the reading code card do.
- **Own your theme** when the root renders query results or computed rows
  (DQL, tasks), controls, a diagram or foreign document (Mermaid, KaTeX, an
  HTML widget iframe, a drawing, a canvas), or an error fallback.
- **Chrome only** for an opted-in widget: container scroll and padding, add
  strips, copy and source controls, tooltips, focus rings and pointer
  affordances, addressed through the widget's own classes. A widget theme does
  not restyle a bare `pre`, `td` or `h1`; the property either belongs in the
  recipe or is a stated difference on the widget's own element.
- The painted box sits inside the kernel frame, which keeps the geometry
  rule above. The code card is `div.cm-code-card.sat-prose` inside its frame
  (zero frame margin) wrapping the `pre` the recipe paints.

`tests/guard/prose-scope.test.ts` enforces the shape of the section, the
absence of native-element rules outside it, and heading parity with
`.cm-line.cm-live-heading-N`.

---

## Architecture

Organized by conceptual function, not file type:

```
src/
├── syntax/         # Lezer MarkdownConfigs + the SyntaxManifest registry (ADR-026)
├── preview/        # Window-scoped live-preview engine: live-preview.ts, collector/
├── input/          # Interaction: fences.ts (Enter fence seal), table-*, suggestions,
│                   #   task-list, task-signifiers, context-menu, paste-extension,
│                   #   embed-utils / embed-state / embed-selection
├── block-widgets/  # Widget specs + kernel: registry.ts, table-widget.ts, dql/tasks/html/
│                   #   mermaid/math widget specs (+ task-query-parser/, task-query-theme/)
├── markdown/       # the one static markdown→DOM renderer (inline-only: table cells)
├── math/           # KaTeX/MathJax engine: renderMath, caches, stylesheet batching
├── tables/         # table source model + <table> DOM renderer (cells use markdown/)
├── frontmatter/    # FrontmatterWidget CM6 domain: widget, value-utils, icons
├── styling/        # CM6 EditorView.baseTheme/theme + HighlightStyle (NOT SAT tokens)
├── perf/           # typing benchmark harness + dev watchdog
├── lib/            # task-line (Rust serializer mirror), active-editor, cache, escape
├── test-utils/     # makeCollector test harness
├── facets.ts       # the injection seams (resolveAsset, openExternalLink, openTag)
├── editor.ts       # createEditorExtensions / previewExtensions / reading* factories
└── index.ts        # the barrel (pinned by public-api.test.ts)
```

`styling/` is named over `themes/` to avoid confusion with
`@workspace/theme` (the SAT design-token system): the editor "theme" is a
CodeMirror `EditorView.theme()` referencing SAT tokens via CSS variables.

---

## Feature-layer integration

The package is pure; the app injects behavior through facets
(`src/facets.ts` + per-widget facet modules): `resolveAssetFacet`,
`openExternalLinkFacet`, `openTagFacet`, `runQueryFacet`/`openLinkFacet`
(DQL), `getTasksQueryFacet`/`onToggleTaskFacet`/`onEditTaskFacet` (tasks),
`frontmatterParserFacet`/`frontmatterEditFacet`/`frontmatterFetchFacet`
(frontmatter) — all wired from `EditorConfig` callbacks.

App-side consumers of the package surfaces: the `<Host>` wrapper with
`onViewReady` (`apps/desktop/src/renderer/features/editor/components/Host.tsx`), the
`useEditorCommands` command-palette hook
(`apps/desktop/src/renderer/shared/commands/editorCommands.tsx`), the
`EditorController.setMode("edit" | "reading")` compartment swap, and Vault
reindex → `clearQueryCache`/`refreshBlockWidgets`.

---

## ADRs

- ADR-104 One Markdown Renderer — CM pipeline for editable surfaces, inline-only `markdown/` for cells (`docs/adr/editor/0104-markdown-rendering.md`)
- ADR-026 Syntax Registry — one grammar, manifest-driven (`docs/adr/editor/0026-syntax-registry.md`)
- ADR-022 Single Renderer — one CM6 view for live + reading (`docs/adr/ui-layout/0022-single-renderer.md`)
- ADR-084 Embed Rendering (`docs/adr/ui-layout/0084-asset-formats.md`)
- ADR-012 Decoration Pipeline — single fused walk, p95 ≤ 4 ms gate (`docs/adr/editor/0012-editor-performance.md`)
- ADR-012 Window-scoped presentation — viewport-sized builds, no idle scheduler (`docs/adr/editor/0012-editor-performance.md`)
- ADR-015 Frontmatter Engine — widget + facet purity rules (`docs/adr/editor/0015-frontmatter-engine.md`)
- ADR-016 Inline Title — `attachScrollHeader` scroller slot (`docs/adr/editor/0016-document-identity.md`)
- ADR-040 Native Tasks — tasks-are-text, reading-mode chrome (`docs/adr/native-features/0040-task-management.md`)
- ADR-024 PDF Export — snapshots reuse the reading-mode DOM (`docs/adr/editor/0024-pdf-export.md`)
- ADR-005 TS/Rust responsibilities — no host IPC in `packages/` (`docs/adr/foundations/0005-frontend-fundamentals.md`)
