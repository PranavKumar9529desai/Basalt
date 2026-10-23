# Obsidian live preview vs Basalt — recovered-bundle evidence

Source: `/home/pranav/Projects/obsidian-bundle-recovered/recovered/modules/entry.js`
(recovered Obsidian bundle; vendored CodeMirror 6 is inlined, so CM internals are
excluded below). Line references are to that file.

## What Obsidian actually does

1. **Two-tier decoration ownership, both bounded.**
   - Inline marks + task lines: `ViewPlugin` walking `view.visibleRanges`
     (`184853-184855`, `184870-184875`), rebuild triggered by
     `tree changed || viewportChanged || selectionSet || effect`
     (`184567-184572`), mapping decorations when the tree is short or during
     composition/mousedown (`184568-184570`).
   - Block widgets (tables, fenced code, callouts, math, embeds, HTML): a
     `StateField` (`185562-185564`, `provide → EditorView.decorations.from`)
     whose builder walks `syntaxTree(state)` (`184926-184930`), i.e. **the tree
     that the budgeted parse produced**, not the whole document.
2. **The parse is windowed, not document-wide.**
   `ensureSyntaxTree(state, view.viewport.to + 2000, 20)` (`185568-185569`) —
   parse 2 KB past the viewport with a 20 ms budget. If it returns null, the
   field **maps** the previous decorations through the change and keeps going
   (`185586-185589`) — no retry loop, no full-document parse.
3. **Widget reuse by content, not by range.**
   Previous walk's widget instances are retained (`E = r.slice()`), matched by
   content predicates — `X3(E, w => w.lang === lang && w.code === code)` for
   code blocks, analogous for math/html/callouts (`185320-185330`,
   `184895-184910`) — and the *old instance* is reused, then repositioned.
   Some types opt out with `noReuse` (math `184392-184400`, html
   `184469-184478`, url embeds `183832-183841`).
4. **Incomplete parse → placeholder, not omission.**
   The table widget receives `isDocComplete`; when false, `toDOM` skips the
   render and adds `is-loading` with a height of `1.1 * editor height`
   (`129395-129415`), then renders once completeness arrives
   (`128820-128830`).
5. **No large-file guard.** The only `1_000_000` threshold is clipboard HTML
   (`159443-159446`). Live preview/embeds are not disabled by file size.
6. **Modes**: `sourceMode = !vault.getConfig("livePreview")`
   (`159125-159127`); live preview adds `is-live-preview` + the field
   (`159552-159563`); mode names `source | live-preview | read`
   (`206180-206185`).

## Why Obsidian does not have Basalt's 1 MB problem

Its per-keystroke work is **O(viewport + 2 KB)**, not O(document):
the walk only ever sees the tree the windowed parse produced, and a missed
parse degrades to mapping instead of a 100 ms rebuild. The price it pays is the
opposite: `viewportChanged` triggers a decoration rebuild, so **scrolling a
large note re-renders** rather than typing being slow.

## Basalt today (measured, same machine)

| doc, dense blocks | dispatch p50/p95 | frame p95 | widgets/keystroke |
| --- | --- | --- | --- |
| 100 KB | 2.5–3.2 / 3.5–5.1 ms | 18–74 ms | 312–1 680 |
| 500 KB | 3.9 / 25.1 ms | 115 ms | 649 |
| 1 MB | 5.5 / 30.9 ms | 152–158 ms | 1 186 |

Basalt walks the whole document by design (ADR-012 rule 3,
"viewport-independent decorations") and, after the partial-tree fix, constructs
a widget per block in the walked prefix on each idle pass.

## Recommendation: take Obsidian's boundedness, keep Basalt's coverage goal

Make coverage *eventually* document-wide instead of *synchronously*
document-wide:

1. **Windowed parse**: request `viewportEnd + lookahead(~2 KB)` instead of
   `doc.length`. On miss, map decorations (Obsidian's `e.map` behaviour) — never
   attempt a full-document parse on a keystroke or an idle tick.
2. **Viewport-first walk, resumable drain**: decorate visible ranges
   synchronously (must be correct for interaction), then continue outward in
   idle passes with a small per-pass budget and a resume cursor until the
   document is covered. A pass can never exceed its budget.
3. **Widget pool by content** (adopt `X3`): reuse the previous pass's widget
   instances when `(lang, code)`, `(math, block)`, `(html, block)` or table
   content match; honour `noReuse` for async-identity types. Reused instance →
   `eq` true → CM keeps DOM and skips `toDOM`/`requestMeasure`.
4. **Placeholder over omission** (adopt `isDocComplete`): a block beyond the
   parsed frontier renders a fixed-height `is-loading` placeholder instead of
   being skipped, so layout does not jump while coverage catches up.
5. **Coalesce measure**: one `requestMeasure` per frame per view (currently
   ~8 per keystroke).

Expected: typing cost becomes viewport-bounded (~1–2 ms dispatch, frame p95 at
vsync) at every size, scrolling still never rebuilds (coverage is pre-drained),
and 1 MB converges in the background instead of in one 150 ms pass.

Open question this evidence does not settle: whether Obsidian's scroll-time
rebuild is visible on a 1 MB note. If it is, Basalt's eventual-coverage design
is strictly better; if it is not, fully adopting the windowed model is simpler.
