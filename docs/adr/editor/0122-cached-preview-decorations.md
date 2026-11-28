# Cached preview decorations

- Status: accepted (amends [ADR-0120](./0120-two-tier-live-preview-and-fold-floor.md))
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-11-28-stage1-isolation/

ADR-0120 put every decoration through one window-scoped walk per transaction and used a synchronous 20 ms `ensureSyntaxTree` lookahead on that path. On a 1 MB note the forced parse usually exhausts its budget and the walk rebuilds 1,470–2,583 ranges per keystroke, spending 23–47 ms in dispatch before a frame is painted. The lookahead and the per-keystroke rebuild were one decision; this ADR separates them.

One preview-decoration module now owns both cached `DecorationSet`s, the tree and facet identity they came from, and the visible coverage they decorate. An ordinary document change maps the sets through `tr.changes` and walks no tree. Rebuilds follow CodeMirror's `TreeHighlighter` conditions: a real tree or style change, a viewport that moves outside the decorated coverage, or a mapped window that no longer covers what the user sees. A caret crossing a revealable widget or a line with different caret-sensitive marks also rebuilds; plain-prose caret motion does not. Edits touching a widget span rebuild so the widget displays fresh content, and background parse growth rebuilds so placeholders resolve and atomic ranges extend with the tree.

The two-tier split is unchanged: inline marks, concealments and line classes stay in a `ViewPlugin` over `visibleRanges`; block widgets stay in the `StateField`. Composition and pointer hold still map rather than mutate DOM under the caret. Reading-mode placeholders keep their fixed height, query widgets keep their bounded row window, and `document` mode stays unwindowed for export; source mode emits no preview decorations. Widget `eq` remains the DOM-reuse contract and encodes the tree-derived content a widget renders, so a mapped widget can never display stale text under a fresh instance.

Parse readiness is the second half of the change. The collector reads the incremental tree CodeMirror already maintains; `ensureSyntaxTree` is reserved for the export snapshot and explicit test fixtures that request a budget. A measure-phase plugin pushes parsing up to the decorated window after an update and dispatches an explicit rebuild effect when the tree advances. That forced trigger matters because CodeMirror's own parser can stop on its chunk budget: mapping alone would leave a placeholder on screen indefinitely. Viewport growth is a second, independent rebuild trigger. Reading mode reserves a fixed-height placeholder at the parse frontier; when the tree grows, the rebuild replaces it with the real widget instead of exposing raw markdown, and unchanged widget instances keep their DOM.

## Consequences

- ADR-0120's synchronous lookahead no longer runs on ordinary keystrokes. The live collector reads the incremental tree; a forced parse is reserved for export and explicit fixtures, and editing-time completion happens in a measure phase. ADR-0120's visible-range iteration, composition/pointer-hold mapping, bounded widget rows and fixed-height placeholders are retained.
- Parse completion is not a keystroke concern. A tree that advances without a document edit is an explicit invalidation, so a rebuild resolves placeholders instead of relying on a per-keystroke forced parse, and a measure-phase trigger keeps that catch-up from stalling.
- No second cache owner: the `StateField` and the inline `ViewPlugin` read one mapped pair of sets. There is no mirror store and no idle scheduler in the edit path.
- Cost claims are still validated only by the 25k benchmark harness over repeated runs; unit tests assert decoration ranges, DOM, widget reuse and placeholder presence, never timing or cache wiring.
