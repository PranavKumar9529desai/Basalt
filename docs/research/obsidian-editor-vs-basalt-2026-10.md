# Obsidian editor vs Basalt — feature and primitive comparison

Date: 2026-10-23 · Obsidian bundle: 1.14.4 recovered (`entry.js`) ·
Basalt: `packages/editor`, `apps/desktop/src/renderer/features/editor`, plugin SDK

Evidence rules: every Obsidian claim cites `entry.js` (recovered bundle) or a
dossier under `obsidian-bundle-recovered/subsystems/`; every Basalt claim cites
a repo path. A claim marked **[inference]** follows from code shape, not a
runtime observation.

This extends `docs/research/obsidian-live-preview-vs-basalt.md` (which covered
the decoration-engine gap) to the whole editor surface. ADR-012 and the
windowed engine it describes were merged into `main` as `35a2cb26`
(branch `arch/preview-window`, commit `568aca4c`).

---

## 1. Scorecard

| Area | Obsidian | Basalt | Verdict |
|---|---|---|---|
| Markdown syntax engine | CM5 `hypermd` stream parser bridged into Lezer | native Lezer grammar + manifest registry | **Basalt** |
| Decoration scope | windowed, two-tier (plugin marks + field blocks), maps on incomplete parse | windowed, single field + viewport bridge (ADR-012) | parity |
| Viewport parse strategy | parse to `viewport.to + 2000`, 20 ms, map on miss | parse to window end, 16 ms, empty on miss | Obsidian (ahead-parse + graceful degradation) |
| IME / composition gating | rebuild suppressed while composing | no `composing` gate | **Obsidian** |
| Mouse-drag / selection reveal gating | `mousedown` gate + selection normalization | pointer-hold for reveal only | **Obsidian** |
| Incomplete-parse placeholders | fixed-height `is-loading` block placeholder | raw markdown until parse reaches the window | **Obsidian** |
| Widget instance reuse | previous walk's instances reused by content | new models/instances each build, DOM reused via `eq` | Obsidian (mostly) |
| Source mode | per-tab boolean, same CM6 view, config + command | `"source"` reserved, unimplemented | **Obsidian** |
| Folding | fold service + gutter + fold commands + per-file persistent fold state | `codeFolding` + `foldKeymap` only | **Obsidian** |
| Editor settings | live compartment reconfigure for 8 editor options | settings UI exists, **none wired to the editor** | **Obsidian** |
| Block references / footnotes | ids, refs, link insertion, footnote command + rendering | absent from editor/parser | **Obsidian** |
| Link completion | files, headings, blocks, aliases, plugin contributions | wiki links + tags only | **Obsidian** |
| Hover page preview | hover popover on links | absent | **Obsidian** |
| In-note link navigation | `#heading` / `#^block` subpath + scroll/selection | path only | **Obsidian** |
| Table editing | in-place CM6 editor per cell, dimension locking | HTML table widget, raw-mode toggle, structural ops | split: Obsidian cells, Basalt structure |
| Reading renderer | two renderers (CM6 + markdown-it/worker sections) | one CM6 renderer for both modes | **Basalt** |
| Plugin rendering seam | arbitrary JS post-processors + render children | declarative extension specs + iframe leaves | depends on goal |
| Command focus guards | per-command `allowPreview` / `allowProperties` + focus guards | one runtime `isEditorEditable()` check | Obsidian |
| Metadata/properties | typed metadata editor + global metadata cache | typed frontmatter widget + Rust/WASM parser | near parity |
| Clipboard | clipboard manager, HTML/MD conversion, images | paste cleaner/picker, images, URL policy | near parity |
| Performance instrumentation | none in bundle | benchmarks, counters, watchdog, invariants | **Basalt** |

---

## 2. Findings, one by one

### 2.1 Syntax engine — Basalt is architecturally ahead

**Obsidian.** There is no native Lezer markdown grammar. The editor registers a
CM5 `hypermd` mode wrapped in a Lezer `StreamLanguage`
(`entry.js:157764-157779`, mode at `133498`); a bridge (`gp`,
`entry.js:24612-24892`) turns CM5 token classes into Lezer nodes carrying
`tokenClassNodeProp` / `lineClassNodeProp` (`entry.js:24899-24926`). Every
decorator reads class strings off those props (`entry.js:24925-24954`).
Consequence: the "tree" knows tokens and line classes, not document semantics;
features re-derive structure from text patterns.

**Basalt.** One native grammar assembled from syntax manifests
(`packages/editor/src/syntax/registry.ts`, ADR-026) with typed nodes
(`TasksQuery`, `DqlQuery`, `Mermaid`, `YAMLFrontMatter`, …), incremental Lezer
parsing, and handlers keyed on node type rather than class strings.

**Verdict.** Keep Basalt's. Obsidian's bridge exists because of CM5 history; it
cannot type plugin-contributed block nodes without another mode. The one thing
worth copying is the *contract*: a stable, cheap class layer for styling
(`line-*` classes) is useful for theme CSS. Basalt already emits line classes
from typed nodes, so no action.

### 2.2 Decoration pipeline — parity after ADR-012; three missing gates

**Obsidian.** Inline marks/task lines are a `ViewPlugin` over
`view.visibleRanges` (`entry.js:184852-184879`), rebuilding on
tree/viewport/selection/effect and **mapping** when the tree is short, the
composition is active, or the mouse is down (`184566-184570`). Block widgets
live in a `StateField` (`185516-185628`) whose parse is viewport-bounded, and
whose decoration set is exposed with `EditorView.decorations.from`
(`185621-185628`). Selection is normalized around concealed ranges after reveal
changes (`z3`, `184582-184625`).

**Basalt.** Window-scoped field + `WindowSyncPlugin`
(`packages/editor/src/preview/live-preview.ts`, ADR-012). It rebuilds the window
on doc change/selection/viewport/tree growth/effects. It has a pointer-hold
field for reveal gating, but:
- no `view.composing` gate — an IME composition transaction rebuilds the
  window each time, mutating DOM under the IME;
- no mouse-drag gate for the rebuild itself (only reveal);
- no selection normalization after a concealed range changes shape.

**Upgrade.** Add `composing` and pointer-hold to the field's rebuild condition
(skip rebuild; map or hold the last build), and a selection-normalization pass
when the built window's replace ranges change. Small, low risk; this is exactly
the class of bug ADR-061 already fought once.

### 2.3 Viewport parse strategy — Obsidian parses ahead, Basalt stops at the window

**Obsidian.** `ensureSyntaxTree(state, viewport.to + 2000, 20)`
(`entry.js:185568-185569`); on failure it maps (`185586-185589`). Parsing 2 KB
past the viewport is scroll headroom; mapping is graceful degradation.

**Basalt.** `buildPreviewWindow` parses to `window.to` with a 16 ms budget
(`preview/collector/walk.ts`). On failure it returns empty decorations and waits
for the background parse to grow the tree (field rebuilds on tree identity).
There is no lookahead beyond the overscan window and no mapping path — the
window is simply blank (raw markdown) until the parser catches up.

**Upgrade.** Parse `window.to + ~2 KB` (lookahead) and, on budget miss, decorate
the parsed prefix instead of returning empty; combine with 2.5 placeholders.
Small.

### 2.4 Incomplete parse — Obsidian shows placeholders, Basalt shows raw source

**Obsidian.** The table widget takes `isDocComplete`; until complete it renders
no table, adds `is-loading`, and sets height to `1.1 × editor height`
(`entry.js:129395-129415`), then renders when completeness arrives. Layout does
not jump.

**Basalt.** The collector clamps decorations to the parsed frontier
(`range-collector.ts:49-60`, `walk.ts:117`), so a partially parsed window is
decorated up to the frontier. Only a window that starts beyond the parsed tree
returns `Decoration.none` (`walk.ts:91-101`); that is when raw markdown is shown
until the background parser reaches it, then rich rendering snaps in.

**Upgrade.** Introduce a "frontier placeholder": when `tree.length < window.to`,
emit a fixed-height `is-loading` block for the unparsed span (or a per-block
placeholder), replacing Obsidian's editor-height heuristic with the editor's
line-height estimate. Medium; needs a design for monotonic layout.

### 2.5 Widget reuse — Obsidian reuses instances, Basalt reuses DOM only

**Obsidian.** The previous walk's widget instances are carried forward
(`E = r.slice()`, `entry.js:184895-184910`) and matched by content
(`X3(E, w => w.lang === lang && w.code === code)`, `185320-185330`), then
repositioned with `setPos`. Types with async identity opt out (`noReuse`).
This avoids re-parsing and re-rendering heavy blocks, not just DOM churn.

**Basalt.** Every build constructs new models through `spec.parse` and new
widget instances; CM skips `toDOM` when the content-keyed `eq` matches. Content
caches exist (`tableParseCache`, mermaid SVG cache, DQL/task results, drawing
SVG) but the model construction still runs.

**Verdict.** With windowed builds the cost is bounded, so this is an
optimization, not a correctness issue. Worth adopting for scroll-in/out on
widget-heavy notes, but below the feature gaps.

### 2.6 Source mode — missing in Basalt

**Obsidian.** `sourceMode = !vault.getConfig("livePreview")`
(`entry.js:159125-159127`). Toggling dispatches
`kJ.of({field: editorLivePreviewField, value: !sourceMode})`
(`159607-159620`) and reconfigures dynamic extensions; the same CM6 view keeps
syntax highlighting but disables concealment/widgets. Mode is persisted per leaf
(`getState`/`setState`, `187531-187605`) and exposed as a command and pane-menu
item (`187900`, `232081`).

**Basalt.** `RenderMode = "live" | "reading" | "source"` with `"source"`
explicitly reserved and unused (`preview/render-mode.ts`). No source toggle,
no command, no per-tab persistence. Reading mode exists as a separate tab mode,
but raw source does not.

**Upgrade.** Implement `"source"` as a render mode that skips preview
decorations but keeps the grammar's syntax highlighting
(`syntax/code-highlight-style.ts` already replays highlight styles), plus a
per-tab toggle (state cache already exists) and a command. Small–medium; high
Obsidian-parity value.

### 2.7 Folding — Basalt has the mechanics, not the memory

**Obsidian.** Folding is composed from config in `getDynamicExtensions`
(`entry.js:160556-160585`): `foldHeading`/`foldIndent` add `codeFolding()` plus
custom fold services (`Oq`, `dJ`, `cJ`, `fJ`). Fold operations exist in the
editor command table (`toggleFold`, `foldAll`, `unfoldAll`,
`159090-159110`) plus `toggleFoldFrontmatter` (`159660-159675`).
Fold state is **persisted per file**: `getFoldInfo()` serializes folded ranges
as line numbers with a `lines` count (`159636-159650`), `applyFoldInfo()`
re-folds only when the line count matches (`159652-159680`), and the manager
saves/loads it on unload, mode switch, and file open
(`165192`, `165338`, `187730`, `187876`). Reading mode has its own fold info
(`127887-127891`).

**Basalt.** `codeFolding()` + `foldKeymap` are installed
(`packages/editor/src/editor-groups.ts:231,262,272`) — so folding works via
commands/keys. CM6's `codeFolding()` does **not** include `foldGutter`, so there
is no gutter affordance either. There is no fold persistence, no
fold-all/unfold-all commands, no frontmatter-fold toggle, and no fold state in
the per-tab cache (grep for `foldInfo`/`foldManager` returns nothing; the tab
cache is in-memory only — `ViewTabInfo` carries no cursor/scroll/folds).

**Upgrade.** Serialize `foldedRanges` into the existing per-tab state cache
(controller already persists cursor/scroll/undo), keyed with the doc line count
to invalidate safely; add foldAll/unfoldAll/toggle-frontmatter commands.
Small.

### 2.8 Editor settings are dead toggles

**Obsidian.** `onConfigChanged` reconfigures CM6 compartments for `useTab`,
`tabSize`, `rightToLeft`, `spellcheck`, `autoPairBrackets`, `autoPairMarkdown`,
`smartIndentList`, `vimMode` (`entry.js:159600-159620`), and
`getDynamicExtensions` composes the whole editor stack from vault config:
line numbers + gutters, fold services, indent guides, smart list indent,
auto-pair, properties-in-document (`entry.js:160545-160585`).

**Basalt.** The settings UI exposes `defaultViewMode`, `readableLineLength`,
`strictLineBreaks`, `showLineNumbers`, `foldHeading`, `autoPairBrackets`,
`tabSize`, `vimMode` (`apps/desktop/src/renderer/features/settings/lib/specs/editor.ts`),
but **none of these keys is read outside settings storage** (grep for each key
in `apps/desktop/src/renderer` and `packages` finds only `settings-data.ts`, specs and
contract tests). Basalt also has no `lineNumbers`/gutter extension at all
(grep for `lineNumbers` in `packages/editor/src` is empty), so
`showLineNumbers` is not merely unwired — the primitive is missing. `EditorController` builds the extension list once and never
imports settings (`features/editor/lib/controller/controller.ts`). A user can
toggle "Vim key bindings" and nothing happens.

**Upgrade.** Wire a settings→editor compartment (`tabSize`, `autoPairBrackets`,
`readableLineLength`, `strictLineBreaks`, `showLineNumbers`, `foldHeading`) and
reconfigure on change, mirroring Obsidian's `updateOptions`. Vim needs a CM vim
extension; either implement it or remove the toggle. Small–medium; this is a
trust bug, not a feature gap.

### 2.9 Block references and footnotes — missing

**Obsidian.** Link insertion generates `#^id` for a block and reuses an
existing id (`entry.js:115534-115600`); the API exposes
`editor:insert-footnote` (`70966`, `232611`); the preview parser tracks
`footnoteById`/`footnoteDefinition` (`87579-87588`). Blocks and footnotes are
first-class in metadata and navigation.

**Basalt.** No footnote syntax or rendering in `packages/editor` or the Rust
parser (grep for `footnote` in `crates/`, `packages/`, `apps/` returns only
nothing editor-related). Block ids exist only inside the kanban plugin
(`crates/basalt-kanban/src/parse/metadata.rs`). Wiki-link targets carry no
`#^id` handling (`input/embed-utils.ts`, `controller/linkFetch.ts`).

**Upgrade.** Footnotes first (grammar + rendering + reference definitions), then
block ids (emit/parse `^id`, resolve in link navigation and backlinks). Medium;
both are table-stakes Obsidian-compatible Markdown features.

### 2.10 Link navigation loses the subpath

**Obsidian.** `setEphemeralState({scroll, subpath})` resolves `#heading` /
`#^block` to a line and applies scroll/selection (`entry.js:70400-70403`,
`99325`, markdown-view dossier §14). Link targets are parsed into
`path + subpath` (`115520-115600`).

**Basalt.** The subpath is stripped before navigation:
`normalizeWikiLinkTarget` does `.split("#")[0]`
(`packages/editor/src/syntax/wiki-links.ts:97-100`), so
`openLinkedNote` (`.../controller/linkFetch.ts:4-17`) only ever sees a path. No
scroll target or selection. Opening `[[Note#Heading]]` lands at the top.

**Upgrade.** Parse `#`/`#^` in wiki links, resolve heading/block to an offset
(via the Rust index or a document scan), and scroll/select after open. Medium;
pairs with 2.9.

### 2.11 Link completion is narrower

**Obsidian.** `EditorSuggest` (`entry.js:115131-115245`) is a public async
suggestion framework; the link suggester offers files, aliases, headings and
blocks, including `#^block` creation (`115520-115600`). Plugins can register
their own suggesters.

**Basalt.** `input/suggestions.ts` implements CM6 `autocompletion` for exactly
two sources: `[[` links (name/path/type) and `#tags`. No headings, aliases,
blocks; no public suggestion registration for plugins.

**Upgrade.** Add heading/block/alias completion from the existing metadata
index; expose a suggestion seam (even a declarative one) for plugins. Medium.

### 2.12 Hover page preview — absent

**Obsidian.** Editor and preview carry `hoverPopover` / `HoverParent`
(`entry.js:99012`, `117278`, `118316`); internal links open a hover preview with
a rendered page.

**Basalt.** The primitive exists but is not wired: `wikilinkHoverTooltip`
(`packages/editor/src/syntax/wiki-links.ts:186-231`) is installed from
`editor-groups.ts:308` with `config.onFetchPreview`, and the type is declared
(`types.ts:157`), but no app layer supplies `onFetchPreview` — the tooltip shows
"Loading preview…" only. So the gap is "wire + render a real preview", not
"build hover from scratch".

**Upgrade.** A hover-preview primitive (modifier-hover on wiki links) reusing
the reader/renderer; must be window-aware and cached. Medium.

### 2.13 Properties editor — near parity, different strengths

**Obsidian.** In-document metadata editor (`metadata-container`,
`entry.js:117286`) with typed property editors, add-property menu
(`187879-187939`), and command guards that treat the properties pane as
non-editor focus (`188341`). Global metadata cache is the data source.

**Basalt.** `block-widgets/frontmatter-block.ts` + `frontmatter/widget.ts` render
a typed properties widget (`text/number/date/datetime/checkbox/link/list/null`)
with icons and span-aware surgical edits via the Rust/WASM parser (ADR-015).
The properties panel is a separate dock. Data source is the document parser
(`keys` + spans), not a cache.

**Verdict.** Parser consistency and span-precise editing favor Basalt; Obsidian
has richer add-property/type UI and cache-wide metadata queries. Add-property
polish is a small upgrade; do not replace the parser.

### 2.14 Tables — Obsidian edits cells in place, Basalt edits structure

**Obsidian.** Editing a table cell creates a `table-cell-wrapper` and swaps the
cell's content for a child CM6 editor (`activeCM` returns `tableCell.cm`,
`entry.js:160310-160350`), locking dimensions to avoid layout thrash and
restoring the rendered cell on blur. Cells are edited with a restricted
hypermd language (`OJ`, `157779`).

**Basalt.** A rendered HTML table widget with raw-mode toggle, row/column
mutations, CSV paste, formulas, sorting, and Tab/Enter navigation
(`block-widgets/table-*.ts`, `tables/*.ts`). No per-cell editor: editing happens
by revealing the raw table.

**Verdict.** Basalt has stronger structural operations; Obsidian has the better
editing feel. Adopt a cell-editor swap with dimension locking if table-heavy
notes are a target; keep the structural ops.

### 2.15 Widget primitives — Obsidian's base class is richer

**Obsidian.** Block widget base provides `estimatedHeight`, `ResizeObserver` →
`requestMeasure` (`entry.js:123689-123698`), `setOwner`/`selectElement` for
click-to-edit with caret placement (`123715-123745`), edit/action buttons
(`123650-123677`), lazy `initDOM` with memoized `containerEl`
(`123700-123712`), and per-type `noReuse`.

**Basalt.** `code-toggle-button.ts` covers the raw-source toggle; widgets
implement click-to-edit individually; `estimatedHeight` exists only on math and
table widgets; there is no generic resize tracking or action-button base.

**Upgrade.** A small `BlockWidgetBase` with `estimatedHeight`, optional
`ResizeObserver` → `requestMeasure`, and a standard action/edit-button API.
Medium, mostly mechanical.

### 2.16 Plugin rendering seam — declarative vs arbitrary

**Obsidian.** Public APIs: `registerMarkdownPostProcessor`,
`registerMarkdownCodeBlockProcessor`, `MarkdownRenderChild` lifecycle,
`EditorSuggest`, workspace editor extensions. A plugin can inject arbitrary DOM
into rendered markdown and own its lifecycle (markdown-renderer dossier).

**Basalt.** WIT `editor.register-extension(extension-spec)` (declarative CM6
specs; block widgets are sanitized templates), `ui.register-leaf` (iframe),
commands, events (`apps/plugins/sdk/wit/plugin.wit:60-110`). No post-processor or
render-child equivalent; plugins cannot contribute arbitrary rendered-markdown
DOM.

**Verdict.** Basalt's isolation is a security feature; Obsidian's expressiveness
is why its plugin ecosystem exists. If plugin parity matters, add a
*sanitized-HTML-only* post-processor contract with host-owned lifecycle, not
arbitrary JS.

### 2.17 Command focus guards — Obsidian's are registration-level

**Obsidian.** `checkCallback` guard chain: no active editor → no command;
`allowPreview` vs preview mode; inline-title focus; title focus;
`allowProperties` vs `.metadata-container` focus (`entry.js:188323-188355`).
Guarded commands disappear from the palette because `listCommands` filters on
`checkCallback(true)` (`188380-188393`).

**Basalt.** The infrastructure exists — `CommandService.execute` and
`getCommands()` honour `checkCallback`, and the palette filters on it
(`packages/commands/src/service.ts:78,86,103`) — but there is exactly one coarse
guard, `hasActiveEditor`, applied to all editor commands
(`apps/desktop/src/renderer/shared/commands/editorCommands.tsx:403`), plus a runtime
`isEditorEditable()` check in callbacks. No per-command `allowPreview` /
`allowProperties` metadata or focus-domain distinction.

**Upgrade.** Move the guard into command metadata (`allowPreview`,
`allowProperties`, focus domains) and filter the palette at list time. Small.

### 2.18 Performance instrumentation — Basalt is far ahead

**Obsidian.** No benchmark harness or counters in the recovered bundle.

**Basalt.** `perf/benchmark.ts`, `layout-probe.ts`, `rebuild-stats.ts`,
`watchdog.ts`, the window invariant test, and the benchmark gate in AGENTS/ADR.
This is a durable advantage — protect it, and extend it with scroll/mode-switch
runs.

---

## 3. Modern primitives worth adopting (ranked)

| Primitive | Why it matters | Basalt today | Effort |
|---|---|---|---|
| Composing + mousedown rebuild gates | IME and drag-selection correctness; avoids DOM churn under the caret | absent | S |
| Parse lookahead + map-on-miss | scroll headroom; no blank window on cold open | parse exactly to window | S |
| Incomplete-parse placeholder | no raw-markdown flash / layout jump on huge notes | empty decorations | M |
| Source mode | Obsidian parity; plain-text escape hatch | reserved string only | S–M |
| Fold persistence + fold commands | per-file reading position across reopen/mode switch | fold works, state lost | S |
| Settings → editor reconfigure | eight visible toggles do nothing today | extension list built once | S–M |
| Subpath link navigation | `[[Note#Heading]]`, `[[Note#^block]]` | path only | M |
| Block ids + footnotes | Markdown/Obsidian table stakes | absent | M–L |
| Heading/block/alias completion | link authoring speed | links/tags only | M |
| Hover page preview | navigation without context switch | absent | M |
| Per-cell table editor | in-place editing feel | raw-table editing | M–L |
| Widget base (resize, edit/action) | consistent widget UX; fewer one-off impls | ad hoc | M |
| Sanitized post-processor seam | plugin parity without arbitrary JS | templates only | M–L |

---

## 4. What Basalt should not copy

- **The CM5 `hypermd` → Lezer bridge.** It caps the tree at token classes and
  makes typed plugin nodes impossible without another mode. Basalt's native
  grammar is the better foundation.
- **Two renderers.** Obsidian keeps `MarkdownRenderer` (markdown-it + worker)
  beside the CM6 editor for historical plugin compatibility; Basalt's single
  renderer (ADR-022) avoids implementing every feature twice. Keep it.
- **Unrestricted DOM from plugins.** The Obsidian plugin API is powerful because
  it is arbitrary JS in the renderer; Basalt's declarative/WIT model trades that
  for isolation. Prefer sanitized HTML extension points over arbitrary code.
- **`editorLivePreviewField` as a global boolean.** Basalt's `renderModeFacet`
  is the cleaner primitive; only the `"source"` value is missing.
- **Document-wide decoration sets.** Both engines now avoid them; do not
  reintroduce them for any "eventual coverage" drain. Coverage is achieved by
  the parser growing and the window being rebuilt, not by building the document.

---

## 5. Suggested order of work

1. **Trust fixes:** wire or remove the eight dead editor settings; add
   composing/mousedown gates. (S)
2. **Parity features with small surface:** source mode, fold persistence +
   commands, parse lookahead. (S–M)
3. **Navigation completeness:** subpath resolution, heading/block/alias
   completion, hover preview. (M)
4. **Markdown completeness:** footnotes, then block ids. (M–L)
5. **Editing feel:** per-cell table editor, widget base class. (M–L)
6. **Plugin surface:** sanitized post-processor contract if ecosystem parity is
   a goal. (M–L)

Each item should land behind its own ADR addendum and the window-scope invariant
tests must stay green (no feature may reintroduce document-wide work).

---

## 6. Advisor-reviewed implementation plan

The plan below was reviewed independently against the repo. It supersedes §5:
the report's dependency groups were right, but command guards must precede new
commands, `#heading` navigation must not wait for block IDs, and five factual
claims were corrected above.

### P0 — Land ADR-012 first

`arch/preview-window` merges cleanly against main (0 conflicts at review time;
main is 3 commits ahead in unrelated pre-Electron Chromium host/devtools work). Every later phase edits
`live-preview.ts` / `walk.ts` / `editor-groups.ts`, so the engine must land
before tests are written twice against the scheduler-era code.

Pre-merge gates (on the merged tree): full `bun run test`, `bun run lint`,
`tsc --noEmit`; PDF/print smoke (document mode is the only O(document) path);
properties-panel edit smoke (the panel now parses frontmatter text itself).
Recorded, not blocking: real-app `dev:bench:all` + one scroll pass, with the
invariant gate (`builds/keystroke ≈ 1`, widgets bounded by window content,
document mode unreachable from editing surfaces) rather than an absolute time.

### Phases

Status: P0 merged (`35a2cb26`); P1 committed (`7875d00d`); P2–P11 implemented
and committed together in the follow-up commit. Deliberate limits of that
pass:

- P4 placeholder is **reading-mode only** (replacing editable text would be
  worse than raw markdown); editing surfaces rely on the 2 KB lookahead.
- P6 folds persist **in memory per tab**, not across app restart, and
  `foldHeading` remains unwired pending the folding decision.
- P8 is footnote **syntax + styling** (refs hide brackets, definitions get a
  line class); no auto-numbered footnote list/backlinks yet.
- P9 block ids are parsed/styled and resolve for `[[note#^id]]` navigation;
  no Rust metadata/backlink extraction yet.
- P10 completes headings/blocks of the target note through the host's
  `onFetchNoteOutline` (controller reads the target note text); aliases reuse
  the existing link results.
- P11 hover previews render with a disposable read-only `readingExtensions`
  view mounted in the tooltip; text fallback remains.
- P2 guards cover preview/properties/title/search focus; not every Obsidian
  flag (`autoPairMarkdown`, smart indent) exists in Basalt.

| # | Phase | Scope / seam | Gate |
|---|---|---|---|
| P1 | Settings → editor compartment | `packages/editor` owns `EditorSettings` + builder; controller owns a `settingsCompartment` in shared extensions; values arrive through `ViewServices` (same pattern as `getPastePolicy`). Reconfigure live view **and** every cached `EditorState`. | Flip a setting with 3 tabs open → every cached state reflects it, no CM extension-set throw; `EditorState.tabSize` facet + `.cm-lineNumbers` DOM observed. |
| P2 | Command guard metadata | Per-command `checkCallback` + `allowPreview`/`allowProperties` focus domains; palette filtering is already free in `CommandService`. | Preview/properties/title focus blocks the right commands; palette hides them. |
| P3 | Engine gates | Composing + pointer-held effects in the field (mirror `pointer-hold.ts`; a StateField cannot read `view.composing`); selection normalization after replace ranges change. | `rebuildStats.builds` unchanged across a doc change while composing/pointer-held. |
| P4 | Lookahead + frontier placeholder | `parseTo = window.to + ~2 KB`; fixed-height `is-loading` placeholder when `tree.length < window.to`. | Nodes still window-bounded; placeholder monotonic; no raw-markdown flash. |
| P5 | Source mode | `renderModeFacet.of("source")` in the presentation compartment; empty preview decorations, syntax highlighting retained; per-tab map. | Zero decorations + highlight marks; reading mode always wins over source. |
| P6 | Fold commands + persistence | fold-all/unfold-all over visible+selection only; `Map<path, FoldInfo>` with doc-line validity; optional restart via `ViewServices.persist*`; decide gutter/`foldHeading`. | Serialize/restore across tab switch; discard on line-count mismatch. |
| P7 | `#heading` navigation | Split `normalizeWikiLinkTarget` into name + subpath; thread `subpath` through `onOpenLink`/`OpenNoteOptions`; resolve after load (`applyPendingMentionLinks` precedent). | `[[Note#Heading]]` lands on the line; plain links unchanged; embeds still strip subpaths. |
| P8 | Footnotes | Lezer manifest + decoration + reference definitions. Independent of P7/P9. | Grammar + render + link tests; backlinks policy decided. |
| P9 | Block IDs / `#^ref` | Grammar `^id` + Rust metadata (rule already in `basalt-kanban`) + insert/generate command + resolve via P7. Shared TS/Rust fixture first. | Same fixture passes both parsers; ref jump lands on the block. |
| P10 | Completion | Aliases via existing Rust link suggestions; headings/blocks via one `note_outline(path)` command (search already has a heading scanner). No vault-wide index. | `[[`, `#`, heading and block completions in the same suggestion UI. |
| P11 | Hover preview | Wire `onFetchPreview`; render with one reusable `readingExtensions` `EditorView` inside the tooltip (no second markdown renderer). | Rendered preview appears; text fallback; no cross-pane state leak. |

### Cut / defer

- **Per-cell table editor** — M–L, needs dimension locking and a child view;
  Basalt already has structural ops + raw mode.
- **Generic `BlockWidgetBase`** — extract only when P4 or the table editor needs
  `estimatedHeight`/ResizeObserver; do not build speculatively.
- **Sanitized plugin post-processor** — defer until a concrete plugin needs it.
- **Widget instance reuse** and **vault-wide heading index** — no payoff now.

### First three PRs

1. Merge ADR-012 + the three pre-merge smokes; record invariant numbers.
2. P1 settings compartment (wire `tabSize`, `autoPairBrackets`,
   `showLineNumbers`, `readableLineLength`; remove/re-scope `vimMode`,
   `strictLineBreaks`, `foldHeading`).
3. P3 engine gates (composing/pointer-held + selection normalization).

### Decisions

Resolved:

- **Source mode** is a facet inside edit mode, not a third `viewMode`; it is
  command-only (no topbar toggle), matching Obsidian's separation of
  `viewMode` (source/preview) from the live-preview toggle.
- **Hover preview** is rendered (a reusable `readingExtensions` view in the
  tooltip), not text-only.
- **Plugin rendering seam** is deferred to a separate session; drop it from this
  cycle's scope rather than carrying it as debt.

Deferred to a separate session (require their own research/planning):

- **`vimMode`.** CM6 has no first-party vim mode; `@replit/codemirror-vim`
  (community, maintained) is the de-facto port and the source of the
  `.cm-vimMode` behaviour Obsidian shows. The toggle stays as-is and stays
  unwired until that session; the decision (add the dependency lazily behind
  the toggle vs. remove the toggle) is not part of P1.
- **Plugin rendering seam** (sanitized post-processor / render-child contract).
  Out of this cycle entirely.

Defaults for P1 (conservative, reversible):

- **`strictLineBreaks`**: remove from the editor settings UI in P1. CM6's
  markdown parser has no equivalent option and the current live-preview
  renderer cannot honour it; leaving a dead toggle is worse than removing it.
- **`foldHeading`**: defer to P6 (folding). It needs a real `foldGutter` plus a
  fold-service policy; CM's `foldable()` falls back to syntax folds, so a boolean
  cannot simply veto heading folds. P6 decides whether the setting maps to
  gutter visibility or is removed.
- **Fold restart persistence**: in-memory per tab in P6; persistence across app
  restart is a follow-up if the per-tab version proves insufficient.
