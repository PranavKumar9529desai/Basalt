# Marquee and widget selection: one CodeMirror-backed selection model

- Status: proposed (2026-12-20; extends ADR-0061 to block and inline widgets)

In Live Preview, native browser `::selection` paints plain text lines, while `contenteditable="false"` block widgets (`embed`s, tables, DQL/task queries, Mermaid, math, drawings, code cards, HTML and plugin blocks) paint no selection highlight and ignore pointer events when `events: "own"`. Dragging across a widget stalls or leaves the widget visually unselected, and widgets with `reveal: "caret"` unfold into raw Markdown mid-selection, causing layout jumps.

This decision extends ADR-0061's collapsed-caret stability model to all body widgets and introduces Notion-style `marquee selection` backed directly by CodeMirror's raw Markdown selection range, rather than maintaining a parallel block-ID selection state.

## Decision

- **Single source of truth.** Every selected block and inline widget is represented by CodeMirror's contiguous raw Markdown selection range `[from, to]`. Because the raw range is genuinely selected in CodeMirror, `Backspace`/`Delete`, `Cmd/Ctrl+C`, `Cmd/Ctrl+X`, typing to replace, `Escape`/click-outside and `Cmd/Ctrl+Z` undo work uniformly without parallel clipboard or deletion pipelines.
- **Universal `widget selection overlay`.** Any block or inline widget whose raw Markdown span is covered by a non-empty CodeMirror selection (from marquee drag, text-origin drag, `Shift+Arrow`, `Cmd/Ctrl+A`, or single-click) renders the same translucent `--sat-*` tint overlay and subtle border ring. Native `user-select` inside widget chrome is suppressed while dragging or selected. Single-widget selection unifies with this model (replacing the media-only outline in `embedSelectionField`), while keeping media-specific resize shortcuts (`+`/`-`/`0`) scoped to single-media selection.
- **No mid-selection unfolding.** Block widgets with `reveal: "caret"` or `"inside"` stay rendered whenever a non-empty selection covers them, unfolding into raw Markdown only on a collapsed caret or explicit edit toggle. Inline widgets likewise stay rendered and highlighted under non-empty range selections.
- **Hybrid text drag + empty-space `marquee selection`.**
  - *Empty-space marquee*: dragging past a ~4 px threshold from outer `.cm-scroller` margins/padding, the empty canvas below the last line, empty space beside a narrower widget, empty space past the end of a short text line, or a non-interactive widget surface (excluding buttons and resize handles) draws a translucent marquee rectangle. Once the rectangle horizontally enters the editor's content column, it selects the contiguous vertical band of all intersecting body blocks. Callouts and fenced code blocks are selected atomically under marquee; Frontmatter / Properties is excluded.
  - *Hybrid text drag*: dragging from inside text characters keeps character-level selection on text and, when the pointer moves over any block widget (including `events: "own"` widgets), seamlessly extends CodeMirror's selection across the widget's full raw span. Interactive widget internals (table cells, DQL/task controls, code text, resize handles) remain owned by the widget when the drag starts inside them.
- **Exact span deletion and virtualized scrolling.** `Backspace`/`Delete` removes the exact `[from, to]` Markdown span (matching `Cut` and typing-to-replace). Marquee drags support smooth edge auto-scroll near the top/bottom of `.cm-scroller` and anchor in scroll-space coordinates + document positions (`anchorPos..headPos`) so virtualized off-screen blocks remain accurately selected.
- **Scope.** v1 applies to `live` render mode only (`source` stays plain text; `reading` copy-marquee is deferred). Floating block toolbars and multi-block drag-reorder are out of scope for v1.

## Rejected — do not reintroduce

- **A parallel Notion-style block-ID selection model** separate from CodeMirror's document selection (duplicates copy/cut/delete/undo logic and desyncs mixed text + widget selections).
- **Installing CM6's `drawSelection()`** solely to paint widgets (replaces Basalt's native primary-selection/caret path established in ADR-0120; CSS overlays on widgets preserve native text selection).
- **Snapping text-origin drags to whole-block selection** when crossing a block boundary (breaks mid-sentence Markdown slice selection).
- **Unfolding `reveal: "caret"` widgets on non-empty selections** (explodes rendered blocks into raw Markdown and shifts layout height mid-drag).
- **Selecting blocks before the marquee enters the content column** or skipping narrow embeds sandwiched inside a contiguous vertical drag.
