# Widget selection and hybrid drag: one CodeMirror-backed selection model

- Status: accepted (2026-12-21; amended by ADR-0146: single-image `object focus` decoupled from range selection and `edit session` interior selections stay revealed; empty-space marquee selection removed)

In Live Preview, native browser `::selection` paints plain text lines, while `contenteditable="false"` block widgets (`embed`s, tables, DQL/task queries, Mermaid, math, drawings, code cards, HTML and plugin blocks) paint no selection highlight and ignore pointer events when `events: "own"`. Dragging across a widget stalls or leaves the widget visually unselected, and widgets with `reveal: "caret"` unfold into raw Markdown mid-selection, causing layout jumps.

This decision extends ADR-0061's collapsed-caret stability model to all body widgets, backed directly by CodeMirror's raw Markdown selection range rather than maintaining a parallel block-ID selection state. Empty-space Notion-style marquee selection was originally proposed alongside this model and subsequently removed (see *Rejected* below).

## Decision

- **Single source of truth.** Every selected block and inline widget is represented by CodeMirror's contiguous raw Markdown selection range `[from, to]`. Because the raw range is genuinely selected in CodeMirror, `Backspace`/`Delete`, `Cmd/Ctrl+C`, `Cmd/Ctrl+X`, typing to replace, `Escape`/click-outside and `Cmd/Ctrl+Z` undo work uniformly without parallel clipboard or deletion pipelines.
- **Universal `widget selection overlay`.** Any block or inline widget whose raw Markdown span is covered by a non-empty CodeMirror range selection (from text-origin drag, `Shift+Arrow`, or `Cmd/Ctrl+A`) renders the translucent `--sat-editor-selection` tint while focused (dimmed to `--sat-editor-selection-blur` on blur) without a border ring. Native `user-select` inside widget chrome is suppressed while dragging or selected. Single-image `object focus` is distinct and uses a tight inset border ring without a fill tint (ADR-0146).
- **No mid-selection unfolding (outside an active `edit session`).** Block widgets with `caret reveal` stay rendered whenever an external non-empty selection covers them, unfolding into raw Markdown only on a collapsed caret, search match, or active `edit session` (ADR-0146 allows non-empty interior selections inside an explicitly opened `edit session` without collapsing). Inline widgets likewise stay rendered and highlighted under non-empty range selections.
- **Hybrid text-origin drag.** Dragging from inside text characters keeps character-level selection on text and, when the pointer moves over any block widget (including `events: "own"` widgets), seamlessly extends CodeMirror's selection across the widget's full raw span. Interactive widget internals (table cells, DQL/task controls, code text, resize handles) remain owned by the widget when the drag starts inside them.
- **Exact span deletion.** `Backspace`/`Delete` removes the exact `[from, to]` Markdown span (matching `Cut` and typing-to-replace).
- **Scope.** v1 applies to `live` render mode only (`source` stays plain text). Floating block toolbars and multi-block drag-reorder are out of scope.

## Rejected — do not reintroduce

- **Empty-space Notion-style marquee selection** (removed 2026-12-21): intercepting `.cm-scroller` pointer events before CodeMirror conflicts with linear Markdown editing, repeatedly broke widget clicks/checkboxes/`pointerHold` lifecycle, and forced synthetic margin clicks that landed carets on embed boundaries and revealed raw Markdown for image and note embeds.
- **A parallel Notion-style block-ID selection model** separate from CodeMirror's document selection (duplicates copy/cut/delete/undo logic and desyncs mixed text + widget selections).
- **Installing CM6's `drawSelection()`** solely to paint widgets (replaces Basalt's native primary-selection/caret path established in ADR-0120; CSS overlays on widgets preserve native text selection).
- **Snapping text-origin drags to whole-block selection** when crossing a block boundary (breaks mid-sentence Markdown slice selection).
- **Unfolding `reveal: "caret"` widgets on non-empty selections** (explodes rendered blocks into raw Markdown and shifts layout height mid-drag).
