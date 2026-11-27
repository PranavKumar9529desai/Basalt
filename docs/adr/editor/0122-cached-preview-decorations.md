# Cached preview decorations

- Status: accepted (amends [ADR-0120](./0120-two-tier-live-preview-and-fold-floor.md))

ADR-0120 put every decoration through one window-scoped walk per transaction and used a synchronous 20 ms `ensureSyntaxTree` lookahead on that path. On a 1 MB note the forced parse usually exhausts its budget and the walk rebuilds 1,470–2,583 ranges per keystroke, spending 23–47 ms in dispatch before a frame is painted. The lookahead and the per-keystroke rebuild were one decision; this ADR separates them.

One preview-decoration module now owns both cached `DecorationSet`s, the tree and facet identity they came from, and the visible coverage they decorate. An ordinary document change maps the sets through `tr.changes` and walks no tree. Rebuilds follow CodeMirror's `TreeHighlighter` conditions: a real tree or style change, a viewport that moves outside the decorated coverage, or a mapped window that no longer covers what the user sees. A caret crossing a revealable widget or a line with different caret-sensitive marks also rebuilds; plain-prose caret motion does not. Edits touching a widget span rebuild so the widget displays fresh content, and background parse growth rebuilds so placeholders resolve and atomic ranges extend with the tree.

The two-tier split is unchanged: inline marks, concealments and line classes stay in a `ViewPlugin` over `visibleRanges`; block widgets stay in the `StateField`. Composition and pointer hold still map rather than mutate DOM under the caret. Reading-mode placeholders keep their fixed height, query widgets keep their bounded row window, and `document` mode stays unwindowed for export; source mode emits no preview decorations. Widget `eq` remains the DOM-reuse contract and encodes the tree-derived content a widget renders, so a mapped widget can never display stale text under a fresh instance.

## Consequences

- ADR-0120's synchronous lookahead no longer runs on ordinary keystrokes. It belongs to a rebuild caused by a real invalidation; ADR-0120's visible-range iteration, composition/pointer-hold mapping, bounded widget rows and fixed-height placeholders are retained.
- Parse completion is not a keystroke concern. A tree that advances without a document edit is an explicit invalidation, so a rebuild resolves placeholders instead of relying on a per-keystroke forced parse.
- No second cache owner: the `StateField` and the inline `ViewPlugin` read one mapped pair of sets. There is no mirror store and no idle scheduler in the edit path.
- Cost claims are still validated only by the 25k benchmark harness over repeated runs; unit tests assert decoration ranges, DOM, widget reuse and placeholder presence, never timing or cache wiring.
