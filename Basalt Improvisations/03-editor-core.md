# Editor core: Obsidian vs Basalt

**Status:** Phase A, editor pass 1 — capability inventory + architectural
divergences. Texture (typography, spacing, reveal rules) is out of scope here
and is the subject of `04-editor-typography.md` / `05-editor-render-rules.md`.
**Pinned:** Obsidian 1.14.4 (`recovered/modules/entry.js`, `app-1.14.4.css`)
against Basalt `packages/editor/src` + `apps/desktop/src/renderer`.
**Regenerate:** `node scripts/compare/editor.mjs` — tables in §3–4 are machine
written; everything else is reviewed prose.

## 1. Question

The bug reports so far are editor reports: tables look compressed, a diagram
renders horizontally instead of vertically, typography feels off. Before
answering any of them, one question has to be settled: **is Basalt missing
editor _capabilities_, or does it have the capabilities and render them
differently?**

That distinction decides where the effort goes. Missing capabilities mean
building; different rendering means matching rules. Guessing at it is how the
last two weeks of manual prompting happened.

## 2. Verdict

**Basalt's editor has near-complete capability parity with Obsidian.** Of 40
probed capabilities, 37 exist on both sides with anchors. Exactly one is
Obsidian-only: **spellcheck** on the editor surface (`entry.js:14386`; no
`spellcheck` reference anywhere in `packages/editor/src`). Two are Basalt-only
innovations Obsidian has no counterpart for: **key-repeat coalescing**
(`preview/key-repeat.ts`) and **paired-delimiter deletion**
(`input/markdown-pair-deletion.ts`).

So the differences are not feature gaps. They are **four architectural choices**
(§5) plus **rendering texture** — which is precisely what the screenshots show,
and which the capability matrix structurally cannot see.

Consequence: stop treating these as missing features. The work is (a) three
cheap parity items, (b) an explicit per-construct rendering comparison.

<!-- generated:begin -->
## 3. Capability matrix

One row per editor capability. `—` means the pattern found no evidence and is a
claim to verify with `node scripts/compare/editor.mjs --probe <id>` before it is
trusted.

| Capability | Obsidian | Basalt | Status |
|---|---|---|---|
| Live preview decoration engine | `entry.js:1437` | `packages/editor/src/preview/live-preview.ts:52` | both |
| Per-view live-preview state plugin | `entry.js:183235` | `packages/editor/src/preview/collector/preview-state.ts:10` | both |
| Formatting-mark concealment | `app.css:11609` | `packages/editor/src/preview/mark-hiding.ts:31` | both |
| Viewport-gated decoration building | `entry.js:12242` | `packages/editor/src/input/task-list.ts:414` | both |
| Rendered table block widget | `app.css:3744` | `packages/editor/src/block-widgets/table-widget.ts:35` | both |
| Table chrome: drag handles, add row/col | `app.css:2866` | `packages/editor/src/block-widgets/table-chrome.ts:52` | both |
| Table model: columns/rows/sort/formula | `entry.js:70963` | `packages/editor/src/tables/columns.ts:30` | both |
| Callout / admonition block | `app.css:3240` | `packages/editor/src/block-widgets/callout-widget.ts:12` | both |
| Note/asset embed `![[…]]` | `app.css:12171` | `packages/editor/src/preview/embeds.ts:32` | both |
| Embed subpath (`#Heading`, `^block`) | `entry.js:89585` | `packages/editor/src/preview/subpath.ts:18` | both |
| Mermaid diagram rendering | `app.css:11875` | `packages/editor/src/block-widgets/mermaid-widget.ts:15` | both |
| LaTeX math rendering | `entry.js:1443` | `packages/editor/src/block-widgets/math-widget.ts:43` | both |
| Footnotes (syntax + rendering) | `app.css:2294` | `packages/editor/src/syntax/footnotes.ts:10` | both |
| List indentation guides | `app.css:2407` | `apps/desktop/src/renderer/features/canvas/lib/guidelines.ts:3` | both |
| List continuation on Enter | `entry.js:134109` | `packages/editor/src/input/outliner-keymap.ts:280` | both |
| Outliner keymap (indent/outdent/move) | `entry.js:685` | `packages/editor/src/input/outliner-keymap.ts:280` | both |
| Heading/list folding | `app.css:8270` | `packages/editor/src/preview/fold-indicator.ts:168` | both |
| Task checkbox toggle | `app.css:14470` | `packages/editor/src/input/task-list.ts:40` | both |
| Code block rendering + decoration | `app.css:11961` | `packages/editor/src/preview/code-blocks.ts:12` | both |
| Copy button on code blocks | `entry.js:126888` | `packages/editor/src/block-widgets/code-toggle-button.ts:3` | both |
| Frontmatter / properties editing | `app.css:3233` | `packages/editor/src/block-widgets/frontmatter-block.ts:19` | both |
| Wikilink decoration | `app.css:12989` | `packages/editor/src/syntax/wiki-links.ts:9` | both |
| Unresolved link styling | `app.css:13790` | `packages/editor/src/block-widgets/callout-render.ts:92` | both |
| Link hover interaction | `app.css:4697` | `packages/editor/src/syntax/link-hover-plugin.ts:3` | both |
| Autocomplete / suggest popover | `entry.js:115131` | `packages/editor/src/input/suggestions.ts:11` | both |
| Paste handling (cleaner / URL → link) | `entry.js:70468` | `packages/editor/src/input/paste-cleaner.ts:19` | both |
| Drop handling (files → embeds) | `entry.js:70542` | `packages/editor/src/block-widgets/task-query-widget.ts:186` | both |
| Reading (rendered) mode | `app.css:3225` | `packages/editor/src/preview/render-mode.ts:13` | both |
| Source mode (raw text, no widgets) | `entry.js:70723` | `apps/desktop/src/renderer/features/editor/lib/controller/controller.ts:143` | both |
| Heading outline / scroll-to-heading | `entry.js:162976` | `packages/editor/src/preview/headings.ts:23` | both |
| Raw HTML block rendering + sanitize | `app.css:3742` | `packages/editor/src/block-widgets/html-block.ts:12` | both |
| Horizontal rule widget | `app.css:12111` | `packages/editor/src/preview/collector/hr-widget.ts:23` | both |
| Image lightbox / zoom | `app.css:2450` | `packages/editor/src/facets.ts:67` | both |
| Block widget registry | `app.css:11895` | `packages/editor/src/block-widgets/registry.ts:35` | both |
| Atomic ranges (widget cursor skip) | `entry.js:14753` | `packages/editor/src/block-widgets/registry.ts:162` | both |
| Editor perf instrumentation (watchdog, rebuild stats) | `entry.js:13313` | `packages/editor/src/perf/layout-probe.ts:22` | both |
| Third-party block/widget hook | `entry.js:151924` | `packages/editor/src/block-widgets/plugin-block-widget.ts:27` | both |
| Key-repeat coalescing (hold-key lag control) | — | `packages/editor/src/preview/key-repeat.ts:15` | basalt only |
| Paired-delimiter deletion | — | `packages/editor/src/input/markdown-pair-deletion.ts:22` | basalt only |
| Spellcheck | `entry.js:14386` | — | **obsidian only** |

Summary: 40 capabilities probed — 37 present on both sides, 1 Obsidian-only, 2 Basalt-only.

- **Key-repeat coalescing (hold-key lag control)** (`key-repeat-coalescing`) — basalt-only
- **Paired-delimiter deletion** (`pair-deletion`) — basalt-only
- **Spellcheck** (`spellcheck`) — obsidian-only

## 4. CodeMirror mechanism presence

Presence, not frequency: a count over a 7 MB single-file bundle and a 161-file
source tree cannot be compared.

| Mechanism | Obsidian | Basalt |
|---|---|---|
| `ViewPlugin.fromClass` | `entry.js:15510` | 9 file(s) |
| `Decoration.mark` | `entry.js:13818` | 4 file(s) |
| `Decoration.widget` | `entry.js:16017` | 4 file(s) |
| `Decoration.replace` | `entry.js:9107` | 3 file(s) |
| `Decoration.line` | `entry.js:15941` | 3 file(s) |
| `StateField.define` | `entry.js:15494` | 7 file(s) |
| `StateEffect.define` | `entry.js:3992` | 6 file(s) |
| `syntaxTree(` | `entry.js:22293` | 16 file(s) |
| `ensureSyntaxTree` | `entry.js:371` | 4 file(s) |
| `EditorView.updateListener` | `entry.js:14745` | 3 file(s) |
| `EditorView.atomicRanges` | `entry.js:14753` | 2 file(s) |
| `EditorView.inputHandler` | `entry.js:14736` | 1 file(s) |
| `EditorView.domEventHandlers` | `entry.js:14844` | 8 file(s) |
| `requestMeasure` | `entry.js:13304` | 3 file(s) |
| `RangeSetBuilder` | `entry.js:45` | 3 file(s) |
| `Compartment` | `entry.js:18` | 6 file(s) |
<!-- generated:end -->

## 5. The four load-bearing divergences

| #   | Concern                        | Obsidian 1.14.4                                                                                                                                                                                                                                                           | Basalt                                                                                                                                      | Verdict                                                                                                                                                |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Markdown syntax source         | No native Lezer grammar. Bridges the vendored CM5 `hypermd` stream parser into a Lezer `Tree` via `StreamLanguage`, attaching `tokenClassNodeProp` / `lineClassNodeProp` so decorations read **token classes** (`entry.js:246`, `22286`, `22408`, `24443`, `24899-24926`) | Native `@codemirror/lang-markdown` + our own grammar (`editor-groups.ts:125` → `syntax/registry.ts`); decorations read **Lezer node types** | **Adapt** — keep ours, borrow the token-class contract where the node type is ambiguous                                                                |
| 2   | Mode model                     | `MarkdownView` owns two live sub-views — `editMode` and `previewMode` — and switches between them, persisting mode, source toggle, backlinks, in-doc search                                                                                                               | One `EditorView`; mode switched through a CM6 `Compartment` that swaps extensions (`editor.ts` `readingModeExtras`, controller `setMode`)   | **Adapt** — ours is cheaper, but scroll/selection/fold restoration on mode switch is entirely our responsibility (`adapter/editorViewStateAdapter.ts`) |
| 3   | Widget lifecycle + plugin seam | `cm-embed-block` DOM contract + `MarkdownRenderChild` ownership + `registerMarkdownPostProcessor` (`entry.js:151924`); renderer virtualizes sections                                                                                                                      | `block-widgets/registry.ts` + `plugin-block-widget.ts` + sandboxed WASM `plugin-runtime.ts`                                                 | **Reject parity** — our sandboxed host is the deliberate difference; registry is cleaner for first-party widgets                                       |
| 4   | Editor API façade              | Callers never touch `EditorView`: an `Editor` façade carries document/selection/cursor/scroll/transaction helpers, `EditorSuggest` extends `PopoverSuggest` (`entry.js:107826-108306`, `115131-115244`)                                                                   | No façade; `Extension[]` and CM6 types are used directly across 161 files                                                                   | **Adapt (later)** — irrelevant for first-party code, load-bearing the moment a third-party editor API exists                                           |

Divergence 1 is the one that explains most class-level differences in the
screenshots: Obsidian's decoration layer speaks `HyperMD-*` / `.cm-formatting`
token classes, so its CSS is a decade of rules over those names. Basalt has to
express the same intent through Lezer node types and its own theme objects.

## 6. Where Obsidian is genuinely better — and what it costs

| Area                               | Why Obsidian wins                                                                   | Cost it pays                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Reveal rules for concealed syntax  | One rule set over a stable token-class vocabulary, shared by edit and reading paths | Whole grammar is a CM5 stream parser wrapped in `StreamLanguage` — it cannot produce a typed tree |
| Mode state continuity              | Two live views; switching never rebuilds a document                                 | Two `EditorView`s per note alive at once                                                          |
| Third-party surface                | `Editor` façade + post-processor API, stable across ~10 years                       | …that API is now frozen; backwards compatibility constrains them                                  |
| Rule coverage of rendered Markdown | ~1177 CSS custom properties + thousands of selectors over the same class names      | a flat namespace we already decided not to copy (`02-token-crosswalk.md` §8)                      |

## 7. Recommendations

| #   | Action                                                                                                                                                                                            | Size                                                                          | Why now                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | `spellcheck` attribute on the editor content DOM                                                                                                                                                  | 1 line + a settings toggle                                                    | only true capability gap found                                                 |
| 2   | Drop handler: file → embed / attachment insert                                                                                                                                                    | small (`input/` extension, no `drop` handler exists in `packages/editor/src`) | Obsidian supports it; today dropping a file on a note does nothing             |
| 3   | Audit mode-switch state restoration (scroll, selection, fold, table selection)                                                                                                                    | small–medium                                                                  | divergence 2 says we own this; no anchor proves it is complete                 |
| 4   | Write `05-editor-render-rules.md`: per-construct concealment/reveal matrix (headings, bold, links, tables, callouts, code, math, embeds) with Obsidian token-class anchors vs our node-type rules | medium                                                                        | this is where the screenshots live; capability parity proves the lever is here |
| 5   | Then `04-editor-typography.md`: type scale, line height, heading rhythm, table cell density                                                                                                       | medium                                                                        | same lever, different axis                                                     |
| 6   | Defer everything plugin-API shaped                                                                                                                                                                | —                                                                             | sandboxed host is a deliberate, better boundary                                |

## 8. Unknowns

- **Texture is invisible to this pass.** Whether a table _looks_ compressed is a
  computed-style question; the matrix only proves both sides have a table
  widget. Needs CDP (`--remote-debugging-port` on Obsidian, 9222 on Basalt) with
  the same note open in both.
- **`[U]` Obsidian's reveal rules.** The token vocabulary is anchored; the exact
  rule (“which line reveals which construct under which selection state”) still
  has to be traced per construct in `entry.js` around the live-preview builders.
- **`[U]` Whether Basalt's mode switch loses view state.** No test was found
  asserting it; the adapter exists, completeness is unproven.
- **`[U]` Perf parity on large notes.** Basalt has instrumentation
  (`perf/watchdog.ts`, `rebuild-stats.ts`, `note-open-trace.ts`); Obsidian's
  numbers are unobservable from the bundle. Any comparison here needs a
  measured baseline, not a bundle reading.
