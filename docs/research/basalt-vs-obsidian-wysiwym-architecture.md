# Basalt vs Obsidian: WYSIWYM / live-preview architecture

**Scope.** Source-level audit of current Basalt code and ADRs, cross-checked against Obsidian **1.14.4** evidence in `/home/pranav/Projects/obsidian-bundle-recovered`, especially `recovered/modules/entry.js`, `subsystems/live-preview/`, `subsystems/parser-syntax/`, `subsystems/markdown-renderer/`, and `subsystems/markdown-view/`. The older Basalt comparison docs are treated as hypotheses, not current truth. This document is a summary, not a reimplementation task; **no editor code was changed**.

## Executive summary

Basalt is **not starting from a blank slate**. Both products use CodeMirror 6 (CM6), keep ordinary Markdown source as the document of record, leave source bytes untouched, and render styles/widgets as decorations. Basalt calls this **WYSIWYM**, not WYSIWYG: *what you write is what you mean*. Raw syntax remains real text; it is merely concealed or revealed according to render mode and selection.

The precise architectural difference is:

| Axis | Obsidian | Basalt |
|---|---|---|
| CM version / syntax engine | CM6 editor, but Markdown grammar is a CM5 **`hypermd` `StreamLanguage` bridge** (`gp` → Lezer nodes carrying `tokenClassNodeProp` / `lineClassNodeProp`) | Native **single `@lezer/markdown` grammar**, `createBasaltGrammar()`, `windowedMarkdown`, incremental Lezer; no CM5 bridge |
| Construct semantics | Mostly CM5 token-class strings; features re-derive structure | Typed Lezer nodes + syntax manifests + hidden-mark registry |
| Decoration construction | Historical **two-tier** pipeline: `z3` inline `ViewPlugin`, `q3` line-class `ViewPlugin`, separate block-widget `StateField`; separate walks | **One fused windowed pre-order walk**, then emit four sets |
| CM6 output tiers | Inline/line plugin + block `StateField` | `inlineDecorations` `ViewPlugin` + `blockDecorations` `StateField` + `atomicRanges`, backed by **one cache owner** |
| Windowing | Inline over `visibleRanges`; block over tree produced by viewport-bounded `ensureSyntaxTree(viewport.to + 2000, 20)`; no explicit visible-range cap on block iteration; no document-size guard | `PreviewWindow` = visible ranges + 30-line overscan + selections; custom `iterateWindow`; 15-line hysteresis; 2 KB parse lookahead; bounded work independent of note length |
| Ordinary edits | Rebuild vs map depends on tree/viewport/selection/composition/mousedown; maps decorations through changes on miss | Cached `DecorationSet`s mapped through `ChangeDesc`; rebuild only on relevant invalidation |
| Parse readiness | Map when tree short / composition / mousedown; table `is-loading` placeholder; idle/measure parsing | Raw source fallback in editing; reading-mode `unparsedPlaceholder`; idle `ParsePublicationPlugin`; partial-prefix decoration; no blocking full-document parse on keystroke |
| Widgets | `WidgetType`, content matching, `noReuse`, reuse + `setPos`; `estimatedHeight`, `ResizeObserver`, edit actions | `BlockWidget` kernel; `eq`, `updateDOM`, `estimatedHeight`, `ignoreEvent`, `destroy`, host-owned lifecycle, content keys, `ResizeObserver`, shared loads |
| Rendering | CM6 live preview **plus separate reading `MarkdownRenderer`** (markdown-it/worker + post-processors) | **One renderer**: same CM6 grammar/engine for `live`, `reading`, `source`, search preview, PDF/export; no second reading parser |
| Plugins | Arbitrary JS `registerMarkdownPostProcessor`, `registerMarkdownCodeBlockProcessor`, `MarkdownRenderChild`, `EditorSuggest`, CM extensions | Declarative block-widget specs, syntax manifests, WIT/plugin host, iframe leaves; no arbitrary rendered-markdown DOM injection |

**Verdict on the user's “single walk” statement.** It is **correct about tree traversal, incomplete about output**. Basalt has one `buildPreviewWindow` / `iterateWindow` per rebuild; handlers never start another syntax-tree pass. But it still has **two CM6 decoration tiers**, four output sets, a cache, and separate scheduling/widget plugins. Obsidian is more complicated **and** has more tiers. The difference is not merely Obsidian's age; CM6 itself forces block decorations out of `ViewPlugin` into `StateField`, and Obsidian's CM5 history adds token-class complexity. Basalt simplifies ownership and typed constructs, not the CM6 tier constraint.

**Architectural correctness.** The single walk is architecturally sound. Basalt's stronger typed grammar, one cache owner, explicit invalidation, window scope, concealment atoms, composition/pointer gates, host-owned widget lifecycle, safe plugin boundary, and single renderer are all correct or defensible. Remaining risks are not “single walk vs two walks”; they are (1) **no explicit Obsidian-style selection normalization after concealed ranges change shape**, (2) **tooling map drift**, and (3) **stale prose in older docs**. Those do not invalidate the architecture but should be tracked honestly.

---

## 1. What WYSIWYM means in Basalt

Basalt does **not** convert Markdown into a separate rich-text document. It does not mutate hidden syntax to make rendering easier.

- The CM6 document remains Markdown source. Rendering emits **decorations only**: `Decoration.mark`, `Decoration.line`, `Decoration.replace`, `Decoration.widget`, block replacements, atomic ranges.
- **Live preview (`"live"`):** raw syntax is hidden on inactive lines; caret/selection can reveal it. `makeDecorationContext` sets `activeLine` only when the editor has focus, the main selection is empty/collapsed, not in reading mode, and no pointer hold is active. `handleMarkHidingNode` reveals concealed marks according to selection and line/span rules.
- **Reading (`"reading"`):** same grammar and engine; `activeLine = null`; raw syntax is never revealed; widgets stay rendered.
- **Source (`"source"`):** `buildPreviewWindow` returns empty preview decorations; CM6 syntax highlighting remains. Per-tab source mode reconfigures `renderModeFacet.of("source")`.
- **Concealment is atomic.** `hideDeco = Decoration.replace({})`; `EditorView.atomicRanges` receives `atomicRanges`, so cursor motion skips hidden runs and hidden syntax has no geometry to land in. Block replacements are also atomic while revealed source is editable.
- **Block widgets are DOM-only.** `BlockWidget` does not rewrite the document; `handleBlockWidgetsNode` only decides whether a syntax node is claimed and replaced on screen.

Relevant terms in `GLOSSARY.md`: **WYSIWYM**, **delimiter mark**, **mark hiding**, **syntax reveal**, **source mode**, **block widget**, **widget spec**, **block-widget kernel**, **decoration walk**.

> **Naming correction.** `render-mode.ts` still comments that `"source"` is “reserved”, and `GLOSSARY.md` says “reserved render mode”. Current code and `EditorController.setSourceMode` / `toggleSourceMode` implement it. Treat those comments as stale.

---

## 2. Shared substrate: CM6 is not the difference

Both Obsidian and Basalt use CM6 transactions and decoration primitives. Neither is a WYSIWYG HTML editor. The source document and editor selection remain authoritative; DOM is a projection.

CM6 mechanisms used on both sides include `syntaxTree`, `ensureSyntaxTree`, `ViewPlugin`, `StateField`, `StateEffect`, `Decoration.mark/line/replace/widget`, `RangeSetBuilder`, `EditorView.decorations`, `EditorView.atomicRanges`, `Compartment`, `requestMeasure`, and `ChangeDesc` mapping.

The key CM6 restriction is explicit in `live-preview.ts`:

> CM6 rejects `block: true` / line-spanning replacements supplied by a `ViewPlugin` (“Block decorations may not be specified via plugins”); Basalt's block widgets are exactly that, so block decorations stay in a `StateField`.

That is why **single walk does not imply single output tier**. Obsidian has the same restriction. Basalt solves it differently by building all sets in one walk and caching them together, then exposing inline ranges through a tiny view plugin.

---

## 3. Obsidian's actual live-preview pipeline (recovered 1.14.4)

Evidence: `/home/pranav/Projects/obsidian-bundle-recovered/recovered/modules/entry.js`; `subsystems/live-preview/README.md`; `subsystems/parser-syntax/README.md`; `docs/research/obsidian-live-preview-vs-basalt.md`.

### 3.1 Syntax engine: CM5 hypermd bridged into Lezer

- The main editor uses **`LJ = StreamLanguage.define(CodeMirror.getMode({}, { name: "hypermd" }))`**; a restricted `OJ` is used for table cells.
- `gp` converts CM5 token classes into Lezer `NodeType`s. `Ep` attaches `tokenClassNodeProp` or `lineClassNodeProp`. Decorators read class strings from those props.
- `syntaxTree(state)` returns current `Language.state.tree`; `ensureSyntaxTree(state, to, timeout=50)` forces parsing or returns `null`.
- `lineHighlighter` (`xp`) is itself a CM6 view plugin reading the bridged tree.
- The recovered docs explicitly say there is **no native Lezer markdown grammar**. “It's CM6” does not mean “typed Markdown tree.”

**Architectural read.** Obsidian inherits CM5 `hypermd` behavior and adapts it to CM6. That is a historical compatibility seam, not a simpler construct model. Basalt's native typed grammar is ahead.

### 3.2 Two-tier decoration ownership

Obsidian's live preview is not one walk. It has at least:

1. **`livePreviewState`**: `ViewPlugin.define` returning `{ mousedown }`; note the recovered dossier corrects an older comment claiming it is a `StateField`.
2. **`editorLivePreviewField`**: a boolean `StateField` for source/live-preview mode, not the block decoration cache.
3. **`z3` / `_3` inline concealment ViewPlugin**: `buildDeco` iterates each `view.visibleRanges` segment, walks syntax tree, emits concealment marks/widgets, reveals when selection touches a range, gates on focus, handles task lines.
4. **`q3` / `K3` line-class ViewPlugin**: separate line-class decorations.
5. **Separate block-widget `StateField`**: `provide → EditorView.decorations.from`; `ensureSyntaxTree(view.viewport.to + 2000, 20)`; walks `syntaxTree(state)`; emits table/fenced-code/callout/math/embed/HTML block widgets; `isDocComplete` / `is-loading` behavior; widget reuse.
6. **`U3` mouse tracking**, focus effects, selection normalization (`z3` remaps anchors/heads across concealed ranges up to 10 iterations and dispatches corrected selection), `livePreviewState.mousedown`, `composition` gating.
7. **`MarkdownRenderChild` / post-processor infrastructure** for rendered-markdown surfaces, separate from CM6 live preview.

**Rebuild triggers (inline).** Tree changed, viewport changed, selection set, relevant transaction/effect; on incomplete tree, short tree, composition, or mousedown, map instead of rebuild. Focus changes trigger rebuild. Scrolling can rebuild because `viewportChanged` triggers work; Obsidian accepts that tradeoff and bounds it to `viewport + 2 KB`.

**Block widget reuse.** Previous walk's widget instances are retained (`E = r.slice()`); content predicates match e.g. `(lang, code)`, `(math, block)`, `(html, block)`, table content; `X3` finds reusable instance; then `setPos`. `noReuse` opts out for async-identity types.

```mermaid
flowchart LR
  src[Markdown source] --> cm5[CM5 hypermd stream parser]
  cm5 --> bridge[gp: Lezer bridge]
  bridge --> tree[(syntaxTree / budgeted tree)]
  tree --> inline[z3 inline ViewPlugin<br/>visibleRanges]
  tree --> lines[q3 line-class ViewPlugin]
  tree --> blocks[block-widget StateField<br/>ensureSyntaxTree viewport+2000,20]
  inline --> deco[CM6 decorations]
  lines --> deco
  blocks --> deco
  deco --> dom[CM6 DOM projection]
  mode[editorLivePreviewField / source / preview] --> inline
  mode --> blocks
```

### 3.3 Reading mode is separate in Obsidian

`MarkdownView` owns **`editMode`** and **`previewMode`**. Reading mode is `MarkdownPreviewView`, which extends `MarkdownRenderer`. `MarkdownRenderer` uses `MarkdownPreviewRenderer` + `_W`, a `worker.js`, parses to sections, renders HTML, sanitizes, loads embeds, and runs sorted post-processors. One-shot `MarkdownRenderer.renderMarkdown` uses markdown-it-style `WT` / `KT` / `GT`, `sanitizeHTMLToDom`, then post-processors. Mode names in recovered code are `source | preview`, plus `sourceMode` inside edit mode; live-preview docs describe `source | live-preview | read`.

**Architectural read.** Obsidian pays for compatibility: two editor decoration tiers + a separate reading renderer + post-processor lifecycle. Its strength is plugin expressiveness, not minimality.

---

## 4. Basalt's actual live-preview pipeline

Evidence: `packages/editor/src/preview/live-preview.ts`, `preview/collector/walk.ts`, `preview/collector/window.ts`, `preview/collector/dispatch.ts`, `preview/collector/range-collector.ts`, `preview/preview-decoration-cache.ts`, `packages/editor/src/syntax/windowed-parser.ts`, `packages/editor/src/syntax/registry.ts`, `packages/editor/src/block-widgets/kernel.ts`, `docs/adr/editor/0012-editor-performance.md`, `docs/adr/editor/0120-two-tier-live-preview-and-fold-floor.md`, `docs/adr/editor/0122-cached-preview-decorations.md`, `docs/adr/editor/0123-viewport-bounded-syntax-parse.md`, `docs/adr/editor/0026-syntax-registry.md`, `docs/adr/ui-layout/0022-single-renderer.md`.

### 4.1 One grammar

- `windowedMarkdown({ base: markdownLanguage, extensions: createBasaltGrammar(), ... })`.
- `createBasaltGrammar()` folds `basaltSyntaxManifests`, plugin manifests, and typed fenced blocks into **one `MarkdownConfig[]`**.
- `SyntaxManifest`: `id`, `nodeNames`, optional `grammar`, `hiddenMarks`, `policies`, `fixtures`, `documentOnly`.
- Custom Lezer nodes are added only for collisions/gaps (frontmatter vs `HorizontalRule`, `==` vs `Emphasis`, `[[` vs `Link`, `![[` vs `Image`, task statuses, footnotes, block ids, math, typed fences). Built-ins are not renamed.
- `mark-hiding` derives `HIDE_MARKS` from registry `hiddenMarks`, so new syntax gets concealment automatically.
- ADR-026 explicitly rejects a second frontend rendering parser. Separately, Rust `basalt-parser` / `basalt-vault` serves indexing/search/graph/backlinks/rename; parity is tested, not a second editor renderer.

### 4.2 Window scope

`PreviewWindow = { from, to }`. `windowSync` computes it from `view.visibleRanges`, adds `OVERSCAN_LINES = 30`, includes every selection range, clamps to document, and dispatches `setPreviewWindow`. `WINDOW_HYSTERESIS_LINES = 15` avoids re-walking on small scrolls. Bounded-window checks prevent retained-set blowup.

`iterateWindow` is deliberately **not plain `tree.iterate({from,to})`**:

- `cursor.childAfter(from)` starts at first top-level child ending after `from`.
- Skips nodes ending at/before `from`.
- Stops when `cursor.from > to`.
- Skips non-overlapping children.
- Enters nodes that start before `from` but overlap whole, so block spans are not clipped.
- Still pre-order; handlers never add another tree pass.

`window-scope.test.ts` compares `iterateWindow` to filtered full walk, checks identical work at 4/10/100/500 KB, checks bounded nodes on 500 KB, and checks window invariants. The only legitimate whole-document mode is `previewBuildModeFacet.of("document")`, for export/PDF/print; `buildPreviewState` uses it for tests/export, not editing.

### 4.3 One walk, one cache, two output tiers

`buildPreviewWindow(state, window, opts)`:

1. Clamps window.
2. Handles `renderMode === "source"` by returning no preview decorations.
3. Uses current incremental `syntaxTree`, or forced `ensureSyntaxTree` only for export/fixtures; `PARSE_LOOKAHEAD_CHARS = 2000`.
4. Computes `complete` and parse `frontier`; clamps output at frontier; reading mode can reserve `unparsedPlaceholder`.
5. Builds `DecorationContext` once (focus, active line, reading, pointer hold, window).
6. Reads block-widget `specs` once; dispatch happens inside the same walk.
7. `iterateWindow(...)` pre-order once.
8. Fast-skips `Text` / `CodeText`, `Document`, lists; O(1) node-category dispatch (`dispatchNodeCategory`); one block owner per fence; monotonic code-block cursor; no handler adds another tree pass.
9. Folds in frontmatter regex fallback, heading-7 scan, tag scan over same window lines, `handleTagsInLine`, and sorting. These are small string/line passes inside the build, **not second syntax-tree walks**.
10. `makeCollector(frontier)` buffers and sorts ranges; concealments are deferred until `finish*` so hides inside widget replaces can be dropped. `hideDeco` uses one shared instance; marks/lines use caches.
11. Emits **`decorations`**, **`inlineDecorations`**, **`blockDecorations`**, **`atomicRanges`**, `codeBlockRanges`, `window`, `complete`.

`PreviewDecorationCache` adds tree identity, style/facet identity, and visible coverage. `livePreviewField` provides `EditorView.decorations.from(field, blockDecorations)` and `EditorView.atomicRanges`. `inlineDecorations` ViewPlugin **filters cached `inlineDecorations` over visible ranges**; it does not re-walk syntax. This is the “two-tier” seam in ADR-0120.

```mermaid
flowchart LR
  src[Markdown source] --> grammar[single @lezer/markdown grammar<br/>createBasaltGrammar]
  grammar --> tree[(incremental Lezer tree)]
  view[EditorView visibleRanges + selections] --> sync[WindowSyncPlugin]
  sync --> window[PreviewWindow<br/>overscan + selection]
  tree --> build[buildPreviewWindow<br/>ONE iterateWindow pre-order walk]
  window --> build
  specs[block-widget specs read once] --> build
  build --> dispatch[dispatchNodeCategory<br/>no extra tree passes]
  dispatch --> collector[RangeCollector]
  collector --> cache[PreviewDecorationCache<br/>one owner; tree+style+coverage]
  cache --> block[livePreviewField<br/>blockDecorations StateField]
  cache --> inline[inlineDecorations ViewPlugin<br/>visible-range filter only]
  cache --> atomic[atomicRanges]
  block --> widgets[blockWidgetKernel<br/>CM6 DOM projection]
  inline --> dom[CM6 inline DOM]
  atomic --> dom
  widgets --> dom
```

### 4.4 Ordinary edits map; real invalidations rebuild

`decorationInvalidation` + `mapDecorationCache`:

- **Map, no tree walk:** ordinary document change with same relevant structure; same tree; `ChangeDesc.mapPos` for all four sets, windows, and code ranges.
- **Rebuild:** viewport change/outside coverage; style/facet change; render mode; focus; relevant raw state; composition/pointer state transitions; tree identity; `sameRelevantTree` says node-type stack at changed edges differs; selection invalidates caret-sensitive decoration; `touchesWidget` says edit intersects widget.
- `sameRelevantTree` checks node **names/stack**, not full text; widget content is protected by `touchesWidget` and content-keyed `eq`.
- `shouldKeepPreviousBuild` can keep prior complete set while truncated rebuild would drop visible blocks.
- **Composition + pointer hold:** `compositionField` mirrors `view.composing`; `pointerHoldField` tracks primary mouse; while active, cached sets are mapped, DOM under caret is not rebuilt; release triggers rebuild.
- **IME:** `compositionstart` / `compositionend` dispatch `setComposing`.
- **Pointer:** mousedown / window mouseup / blur track `setPointerHold`.
- **Focus:** `setPreviewFocus`.
- `forced` rebuild effects include `rebuildPreview`, callout/table raw mode, folds, facet swaps, etc.

### 4.5 Windowed parse + idle publication

- `windowedMarkdown` wraps the same parser in `WindowedParser`. For viewported parses not starting at zero, `BoundedParse.stopAt(limit)` bounds `stopAt`; `PARSE_LEAD_CHARS = 2000`. Explicit `ensureSyntaxTree(...doc.length...)`, parses without view, and viewport-from-zero retain unbounded behavior.
- ADR-0123 says keystroke dispatch no longer pays for visible-window parsing; CM6 own `work(20, upto)` still exists, but `windowedMarkdown` bounds `upto` to `viewport.from + 2000`; measure phase advances; consumers needing beyond frontier call `ensureSyntaxTree`.
- Keystroke does **not** force full parse. `buildPreviewWindow` reads incremental tree as-is. Only export/fixtures force `ensureSyntaxTree`.
- `ParsePublicationPlugin` schedules idle work (`requestIdleCallback`, `setTimeout` fallback), calls `ensureSyntaxTree(state, target, PARSE_BUDGET_MS=20)`, dispatches one `rebuildPreview`, no dispatch in measure phase, backs off when no progress, stops for source/export/composition/pointer. CM6's own background parse also republishes tree identity.
- `PARSE_BUDGET_MS = 20`; `FULL_PARSE_BUDGET_MS = 300` for PDF/print; `PARSE_LOOKAHEAD_CHARS = 2000`; no document-size threshold.
- **Partial tree behavior differs by render mode.** Editing shows raw source at frontier rather than hiding editable text; reading can add fixed-height `unparsedPlaceholder`. Partial parsed prefix is still decorated. `complete=false` triggers later rebuild.

### 4.6 Block widgets are a kernel, not one-off plugins

`BlockWidgetSpec` is declarative: claim, span, key, parse, mount, height, events, `documentOnly`, precedence. `spec.parse` gets `BlockWidgetEnv`, not `EditorState`, so a contribution cannot walk the document from render path. `BlockWidget` implements `eq`, `updateDOM`, `estimatedHeight`, `ignoreEvent`, `destroy`, `toDOM`. One shared `blockWidgetKernel`; `WeakMap<Element, Controller>` because CM6 reuses DOM across widget instances; `updateDOM` validates `specId + key + mode`; `controller.adopt`; `ResizeObserver`; `contain`; content caches. `document` mode can render all blocks; editing remains windowed.

### 4.7 One renderer

`renderModeFacet` has `"live" | "reading" | "source"`. `renderModeReading` uses same engine read-only; `readingExtensions`; `readingModeExtras`; same `EditorView`, grammar, undo/scroll where applicable. Reading and PDF do not get a second Markdown parser. `render-mode.test.ts` checks live reveal vs reading no-reveal and table/DQL rendering. `RenderMode` naming differs from Obsidian `source/preview`, but concepts map cleanly.

### 4.8 Performance instrumentation

Basalt includes `rebuildStats`, `resetRebuildStats`, `nodesVisited`, `docBytesVisited`, `ranges`, `widgetRanges`, `toDom`, `eqHits/eqMisses`, `sanitizeCalls`, `watchdog`, `layout-probe`, benchmark harness, perf lens, window invariant tests. ADR-0012 demands no document-wide work and bounded query widgets. Obsidian recovered bundle has no equivalent built-in benchmark/counter contract.

---

## 5. Construct coverage: Obsidian 23-class list vs Basalt

`scripts/compare/constructs.mjs` re-extracts Obsidian's **own live-preview construct list** from recovered `entry.js` by brace-matching `buildDeco`, finding the body that branches on `formatting-header`, extracting `.has("...")`, requiring at least 20 classes. It reads Basalt `packages/editor/src/preview/collector/dispatch.ts`, extracts `case "..."`, checks hand `MAP`, writes `constructs.json`, and fails `--check` on unmapped Obsidian constructs.

The extracted Obsidian list has **23** entries. Basalt's mapping table in `constructs.mjs` is the hand-maintained seam. Current equivalents:

| Obsidian construct | Basalt equivalent / rule | Notes |
|---|---|---|
| `formatting` | `EmphasisMark`; `HIDE_MARKS`; `Emphasis`, `StrongEmphasis`, `Strikethrough`, `InlineCode`, `Highlight` | Generic formatting class maps to typed marks + inline rendering. |
| `formatting-header` | `HeaderMark` | Concealed on inactive lines; active marker shown; marker-only line safeguard. |
| `formatting-quote` | `QuoteMark` | Same concealment; callouts separate line/widget layer. |
| `formatting-list-ul` | `ListMark`, `ListItem`, list rendering | Bullet replacement / indentation handled in `preview/lists.ts`. |
| `formatting-list-ol` | `ListMark`, `ListItem`, list rendering | Ordered list rendering / continuation. |
| `formatting-task` | `Task`, `TaskMarker`, task widget | Checkbox widget; Basalt has wider task statuses. |
| `formatting-link` | `LinkMark` | Link markers hidden unless selection reveals. |
| `formatting-link-start` | `LinkMark` | Same. |
| `formatting-link-end` | `LinkMark` | Same. |
| `formatting-embed` | `EmbedMark` | `![[...]]` embed marker. |
| `link-has-alias` | `WikiLink` + alias rendering | Alias source vs rendered alias in `preview/links.ts`. |
| `link-alias-pipe` | `WikiLink` + alias rendering | `[[target|alias]]`. |
| `quote-1` | `QuoteMark` | Blockquote marker. |
| `image` | `Image`; media embed block widget | Images / local media. |
| `link` | `WikiLink`, `Image`, bare links | `preview/links.ts`, `dispatch.ts`. |
| `hmd-codeblock` | `FencedCode`, `CodeBlock`, typed fenced nodes; code-card block widget | Fence concealment + code chrome + optional widget. |
| `hmd-embed` | `EmbedMark`, `WikiLink` | `![[...]]`. |
| `hmd-internal-link` | `WikiLink` | Obsidian-style internal links. |
| `hmd-barelink` | `preview/links.ts` bare URL | Bare URL rendering. |
| `hmd-footnote` | `FootnoteRef`, `FootnoteMark`, `cm-footnote-def` | Footnote syntax + rendering; no auto-numbered document list yet. |
| `hmd-escape-backslash` | **`Escape` + `handleEscapeNode`** | Backslash concealed on inactive lines; escaped char stays. **`constructs.mjs` currently says `null (no rule)`; that row is stale.** |
| `math` | `InlineMath`, `BlockMath`, math marks + widgets | KaTeX; `InlineMathMark`, `BlockMathMark`. |
| `string` | code token color / syntax theme | No decoration construct; grammar remains. |
| `url` | `preview/links.ts` bare URL | URL rendering / link marks. |

**Basalt-only constructs** in `constructs.mjs`: `TaskQuery`, `Drawing`, `BlockId`, `Tag`, `Callout`, `HtmlBlock`. Current actual HTML block node is **`HTMLBlock`**; the tool's `BASALT_ONLY` says `HtmlBlock`. Callouts are line-decorated blocks + header widget, not a monolithic callout widget. Block ids use `BlockId`; drawings use `Drawing`; `#tags` use `Tag`. Also Basalt dispatches `FootnoteRef`, `BlockMath`, `BlockMathMark`, etc.; see `dispatch.ts`.

**What construct checking does and does not prove.** `constructs.mjs --check` proves no Obsidian construct is unmapped in the hand table and drift is visible. It does **not** prove rendered pixels, accessibility, selection behavior, async widgets, or correctness. `editor.mjs` is similarly regex/source-presence evidence, with `--probe`, not runtime proof.

---

## 6. What Basalt does differently, and whether it is architecturally correct

| # | Difference | Correctness verdict | Reasoning / evidence |
|---:|---|---|---|
| 1 | Native typed grammar vs CM5 `hypermd` + Lezer bridge | **Correct, Basalt ahead** | Typed `WikiLink`, `EmbedMark`, `YAMLFrontMatter`, `Task`, `FootnoteRef`, `BlockId`, math, typed fences, callouts; no class-string re-derivation. ADR-026; Obsidian `gp`/`Ep`. |
| 2 | One `buildPreviewWindow` walk vs Obsidian separate inline + line + block walks | **Correct** | Removes cross-plugin ordering hazards, duplicate scans, contradictory reveal decisions. `dispatchNodeCategory` called once per node; no handler adds tree pass. `walk.ts`, `dispatch.ts`, `GLOSSARY` “decoration walk”. |
| 3 | Not actually one output tier | **Correct with nuance** | CM6 forbids block widgets from `ViewPlugin`. Basalt still has `inlineDecorations` + `blockDecorations` + `atomicRanges`, but one `PreviewDecorationCache`, one walk, one invalidation path. The user's “single walk” must not be restated as “single tier.” |
| 4 | `PreviewWindow` + `iterateWindow`, not document-wide field | **Correct** | Bounded work independent of note length. `tree.iterate({from,to})` would still visit siblings; Basalt deliberately does not use it. ADR-012/0120/0122; `window-scope.test.ts`. |
| 5 | Cached mapping + explicit invalidation | **Correct** | Maps 4 sets through `ChangeDesc`; rebuilds on real structure/style/viewport/widget/selection invalidations. `sameRelevantTree`, `touchesWidget`, `sameStyle`. Avoids O(document) per keystroke. |
| 6 | Windowed parse + idle publication, no blocking full parse | **Correct** | `windowedMarkdown` + `PARSE_LEAD_CHARS=2000`; `PARSE_BUDGET_MS=20`; `ParsePublicationPlugin`; raw-source/reading-placeholder fallback. Caveat: CM6 still has bounded parse floor; no full document guarantee on partial tree. ADR-0122/0123. |
| 7 | Read raw source when unparsed in editing; placeholder in reading | **Correct** | Do not hide editable text; reading can reserve fixed height. Different from Obsidian table-only `is-loading`; not a correctness loss. `walk.ts`, `unparsed-placeholder.ts`. |
| 8 | Concealment + atomic ranges | **Correct** | No hidden text geometry; hidden runs cannot swallow caret; active-line reveal. `range-collector.ts`, `live-preview.ts`. |
| 9 | Caret reveal rules | **Mostly correct; one gap** | Focus + collapsed selection + no pointer hold + span/line reveal; reading disables; pointer hold prevents mid-gesture reflow; source disables. **No explicit selection normalization after concealed replace ranges change.** Obsidian has `z3` remap + corrected selection. Current Basalt has `atomicRanges`, but not equivalent remapping. Existing research calls this gap; verify with multi-selection tests. |
| 10 | Composition + mousedown gating | **Correct** | Maps under composition / pointer; rebuild on release; prevents DOM mutation under IME / moving click targets. `composition.ts`, `pointer-hold.ts`, `livePreview.ts`; `window-scope.test.ts`, `decoration-cache.test.ts`, `pointer-hold.test.ts`. Current code is ahead of stale 2026-10 research claims. |
| 11 | Focus gating | **Correct** | Unfocused pane keeps rendered presentation; `hasFocus` part of style/cache. `context.ts`, `live-preview.ts`. |
| 12 | `"live" | "reading" | "source"` render modes | **Correct** | Source mode raw + syntax highlighting; reading same renderer; per-tab source; reading wins in controller. Stale comments say source “reserved.” `render-mode.ts`, `controller.ts`, `render-mode.test.ts`. |
| 13 | One renderer, not Obsidian's live + reading split | **Correct** | ADR-022 deleted second `Reading.tsx`; same CM6 grammar/engine; reading extensions read-only; PDF/search reuse. No second Markdown parser. |
| 14 | Block-widget kernel | **Correct** | CM6 `WidgetType`, `eq`, `updateDOM`, `estimatedHeight`, `ignoreEvent`, `destroy`, host lifecycle, shared loads, WeakMap DOM identity. Stronger host control than ad hoc widgets. `kernel.ts`. |
| 15 | Widget instance reuse vs content DOM reuse | **Correct with nuance** | Obsidian reuses widget instance + `setPos`, `noReuse`. Basalt constructs new models/descriptors, reuses DOM via `eq` / `updateDOM` and content caches. Not a correctness flaw; optional optimization. |
| 16 | No document-wide work in editing | **Correct** | One O(document) mode reserved for export; no second cache; no idle converge inside edit path. ADR-012 rejects document-wide block decorations and dirty-range invalidation; ADR-0122 says coverage comes from tree growth + window rebuild, not document build. |
| 17 | Rust off keystroke, one grammar in webview | **Correct** | Lezer hot path; Rust search/index/IO off keystroke; no Rust/WASM parser replacing Lezer; no stream bridge. ADR-0012/0026. |
| 18 | Safe plugin seam | **Correct architecturally; less expressive** | Declarative CM6 specs + WIT + sandboxed iframe vs arbitrary JS post-processors. Trade expressiveness for isolation. Sanitized HTML only. `plugin.wit`, `block-widgets`, ADR-0046/0049. |
| 19 | Performance instrumentation | **Correct** | Counters, invariant tests, benchmarks, watchdog. Not just a style choice. ADR-0012; `perf/`. |
| 20 | Obsidian features Basalt lacks | **Not necessarily architectural flaw** | Per-cell table editor, broader link completion, hover preview wiring, fold persistence, some settings, etc. Feature parity ≠ pipeline correctness. Compare `docs/research/obsidian-editor-vs-basalt-2026-10.md`, but re-check current code. |

---

## 7. Is the user's model correct? Precise correction

**User's claim:** “Basalt has a single walk while Obsidian slightly complicates the thing due to their older nature of implementation.”

**Accurate version:**

- **Basalt:** one native grammar + one `iterateWindow` pre-order syntax-tree walk per rebuild + one cache. Handlers emit into one collector. Small string/line fallbacks are inside that build. Output is split for CM6. Ordinary edits often map with no walk.
- **Obsidian:** CM5 `hypermd` → Lezer bridge; separate inline `ViewPlugin`, separate line-class `ViewPlugin`, separate block `StateField`; separate reading renderer; post-processors. Parse is windowed, but block construction is not necessarily capped to visible ranges. Ordinary edits map on incomplete parse/composition/mousedown; otherwise rebuild on tree/viewport/selection.
- **Obsidian's extra complexity is partly historical** (CM5 `hypermd`, reading compatibility, arbitrary plugins), **but not only historical**. CM6 forces block `StateField`; two output tiers exist in Basalt too. Obsidian's separate reading renderer is historical; Obsidian's separate inline/block tiers are inherent CM6 design.
- **Basalt's single-walk architecture is correct**, provided the caveats remain: no second tree pass, no document-wide editing build, no handler-owned viewport, no arbitrary document access in widget parse, explicit invalidation, atomic concealment, composition/pointer handling, and no second renderer.

---

## 8. What the comparison tooling actually proves

### `scripts/compare/constructs.mjs`

- Primary source: recovered Obsidian `entry.js`.
- `OBSIDIAN_RE` default `/home/pranav/Projects/obsidian-bundle-recovered`.
- Finds `buildDeco`, brace-matches body, filters body containing `formatting-header`, extracts `.has("X")`.
- Fails if fewer than 20 classes or live-preview `buildDeco` not found.
- `ourNodes()` extracts `case "..."`.
- Hand `MAP` maps Obsidian → Basalt node/where; `nodes: []` + `where` means intentional no decoration counterpart; `null` means unmapped and fails `--check`.
- `BASALT_ONLY`.
- Writes `Basalt Improvisations/data/constructs.json`; reads `Basalt Improvisations/05-construct-rules.md` to see analysed rows; prints pending/unmapped/unreferenced.
- This is a **coverage guard**, not a full semantic differ. `hmd-escape-backslash` and `HtmlBlock` drift prove the hand table needs auditing.

### `scripts/compare/editor.mjs`

- Phase A capability crosswalk; pinned Obsidian 1.14.4; CSS `app-1.14.4.css`.
- Basalt roots `packages/editor/src`, `apps/desktop/src/renderer`.
- `FEATURES` probes `obsidian` / `basalt` patterns; status `both`, `obsidian-only`, `basalt-only`, `neither`; `—` means re-probe.
- `MECHANISMS` presence only, not frequency; Obsidian 7MB bundle vs Basalt source tree not comparable counts.
- Writes `Basalt Improvisations/data/editor-crosswalk.json` and generated section in `Basalt Improvisations/03-editor-core.md`; `--probe`, `--check`.
- `docs/research/obsidian-editor-vs-basalt-2026-10.md` cites this generated evidence. Source-presence matching can miss semantics and can go stale; it is not a runtime behavioral probe.

---

## 9. Stale docs vs current code (do not repeat old claims)

The repo already contains useful research, but some claims are superseded. Current **ADR-0120 / 0122 / 0123 + code** should win.

### `docs/research/obsidian-editor-vs-basalt-2026-10.md`

This is valuable but **older than current Basalt code**. It claims, among other things:

- no `composing` gate; no mousedown gate for rebuild; no selection normalization; **current code has composition + pointer hold**, though selection normalization remains absent;
- source mode unimplemented; **current code implements `renderModeFacet.of("source")` + per-tab source mode**;
- footnotes absent; **current `footnoteExtension`, `FootnoteRef`, `FootnoteMark`, line class exist**, though auto-numbered list/backlinks may remain incomplete;
- block ids absent; **current `BlockId`, `[[note#^id]]` resolution, etc. exist** in current direction, though Rust metadata/backlink extraction may lag;
- older ADR-012 wording; **ADR-0120/0122/0123 amend**;
- feature gaps like per-cell tables, fold persistence, settings, hover preview; **re-check current source**, not all are necessarily still true.

### `docs/research/obsidian-live-preview-vs-basalt.md`

Useful recovered-bundle evidence. But it says Basalt had 1 MB problem, no composing gate, no placeholder, no map-on-miss, etc. Current `live-preview.ts`, `range-collector`, `windowed-parser`, `unparsed-placeholder`, `preview-decoration-cache`, ADR-0120/0122/0123 include those mechanisms. The earlier **Obsidian** evidence remains valuable; the **Basalt-measured gap** is historical.

### Naming / comment drift

- `render-mode.ts` says `"source"` reserved; implemented.
- `GLOSSARY.md` says source mode reserved; implemented.
- `preview-state.ts` says document-level `StateField` no longer exists; actual `livePreviewField` is **window-scoped**, not document-wide.
- ADR-0012 originally fused single `StateField`; amended by ADR-0120 two-tier. Read order is 0012 → 0120 → 0122 → 0123.
- Recovered Obsidian `live-preview` dossier corrects `livePreviewState`: it is `ViewPlugin`, not `StateField`; `editorLivePreviewField` is a boolean mode field, not block cache.
- `constructs.mjs` maps `hmd-escape-backslash` as no rule; current `Escape` rule exists.
- `constructs.mjs` `BASALT_ONLY` uses `HtmlBlock`; actual `HTMLBlock`.

---

## 10. Remaining correctness risks / gaps

These are **not reasons to reject the single-walk design**, but they are real areas to verify or improve.

1. **Selection normalization.** Obsidian remaps selection across concealed ranges. Basalt has atomic ranges + caret-sensitive invalidation, but no equivalent corrected-selection dispatch. Multi-selection, concealed span edge crossing, hidden marker expansion, and selection direction need tests. Current research `P3` calls this out.
2. **Invalidation subtleties.** `sameRelevantTree` uses node type stack at edit edges; `touchesWidget` protects widgets; `eq` uses content keys. This is sound, but changes inside a construct that do not change node names must not leave stale inline marks. Existing `decoration-cache.test.ts` is the place to prove it.
3. **Partial parse.** Raw markdown fallback in editing is safe but can flicker; reading placeholder prevents layout jump. Any future “eventual coverage” must not become document-wide. Keep `complete=false`, `shouldKeepPreviousBuild`, idle publication.
4. **CM6 still does parse work.** Windowed `stopAt`, 20ms idle parse, `PARSE_LEAD_CHARS=2000` reduce work but cannot remove CM6 incremental parse floor. No claim of zero O(document) CM6 internals.
5. **Widget async identity.** Obsidian `noReuse`; Basalt `eq` + `updateDOM` + async `DataRequest`. Content keys must include all async-affecting fields. `updateDOM` checks `specId + key + mode`. Keep.
6. **Plugin seam vs Obsidian expressiveness.** Correct safe tradeoff, but ecosystem parity is a feature decision, not architecture correctness.
7. **Tooling map drift.** `hmd-escape-backslash`, `HtmlBlock`, source-mode comments, stale research claims. The compare scripts re-extract Obsidian but not fully re-derive Basalt semantic equivalence.
8. **Feature gaps.** Table editing feel, link completion, hover preview, fold persistence, source-setting UI, reading-specific features etc. Should not be conflated with decoration-engine correctness.

---

## 11. Bottom line

- **Reuse Basalt's mechanism.** It is a known quantity: CM6 + `windowedMarkdown` + `createBasaltGrammar` + `buildPreviewWindow` + `iterateWindow` + `PreviewDecorationCache` + `RangeCollector` + `blockWidgetKernel`. Do not reimplement a second parser or second renderer.
- **Do not reimplement Obsidian's historical split.** Obsidian's separate CM5 bridge, separate inline/line/block tiers, and separate reading renderer are compatibility history; Basalt's single walk + one cache + two CM6 output tiers + one renderer is architecturally cleaner.
- **“Single walk” means one syntax-tree traversal, not one decoration tier.** Say exactly that.
- **Basalt is correct in the core**, with the caveats above. The highest-value next correctness work is **selection normalization after concealed-range changes**, **construct tooling audit**, and **stale-doc cleanup**—not a redesign.

---

## Evidence index

### Basalt

- `packages/editor/src/preview/live-preview.ts`
- `packages/editor/src/preview/preview-decoration-cache.ts`
- `packages/editor/src/preview/collector/walk.ts`
- `packages/editor/src/preview/collector/window.ts`
- `packages/editor/src/preview/collector/dispatch.ts`
- `packages/editor/src/preview/collector/range-collector.ts`
- `packages/editor/src/preview/collector/context.ts`
- `packages/editor/src/preview/collector/constants.ts`
- `packages/editor/src/preview/render-mode.ts`
- `packages/editor/src/preview/mark-hiding.ts`
- `packages/editor/src/preview/composition.ts`
- `packages/editor/src/preview/pointer-hold.ts`
- `packages/editor/src/preview/unparsed-placeholder.ts`
- `packages/editor/src/syntax/windowed-parser.ts`
- `packages/editor/src/syntax/registry.ts`
- `packages/editor/src/syntax/footnotes.ts`
- `packages/editor/src/syntax/block-ids.ts`
- `packages/editor/src/block-widgets/registry.ts`
- `packages/editor/src/block-widgets/kernel.ts`
- `packages/editor/src/editor-groups.ts`
- `apps/desktop/src/renderer/features/editor/lib/controller/controller.ts`
- `apps/plugins/sdk/wit/plugin.wit`
- `docs/adr/editor/0012-editor-performance.md`
- `docs/adr/editor/0026-syntax-registry.md`
- `docs/adr/editor/0120-two-tier-live-preview-and-fold-floor.md`
- `docs/adr/editor/0122-cached-preview-decorations.md`
- `docs/adr/editor/0123-viewport-bounded-syntax-parse.md`
- `docs/adr/ui-layout/0022-single-renderer.md`
- `docs/adr/ui-layout/0061-live-preview-interactions.md`
- `GLOSSARY.md`
- `packages/editor/tests/preview/window-scope.test.ts`
- `packages/editor/tests/preview/decoration-cache.test.ts`
- `packages/editor/tests/preview/render-mode.test.ts`
- `packages/editor/tests/preview/pointer-hold.test.ts`
- `packages/editor/tests/syntax/windowed-parser.test.ts`
- `scripts/compare/constructs.mjs`
- `scripts/compare/editor.mjs`
- `docs/research/obsidian-live-preview-vs-basalt.md`
- `docs/research/obsidian-editor-vs-basalt-2026-10.md`

### Obsidian recovered bundle (`/home/pranav/Projects/obsidian-bundle-recovered`)

- `recovered/modules/entry.js`
- `recovered/inputs/app-1.14.4.css`
- `subsystems/live-preview/README.md`, `evidence.md`, `extract.js`
- `subsystems/parser-syntax/README.md`, `evidence.md`
- `subsystems/editor-core/README.md`
- `subsystems/markdown-renderer/README.md`
- `subsystems/markdown-view/README.md`
- `manifest.json`, `inventory.md`, `MODULE-NOTES.md`, `FINAL-AUDIT.md`
- recovered line anchors cited by Basalt research, e.g. `entry.js:183235`, `184561-184894`, `184629-184858`, `185516-185628`, `185568-185589`, `185638-185729`, `187531-187605`, `187699-187755`, `127391-127621`, `157764-157779`, `24612-24954`
