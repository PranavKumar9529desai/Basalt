import type { EditorState } from "@codemirror/state";
import type { WidgetType } from "@codemirror/view";
import type { RevealContext } from "./reveal-policy";

/**
 * A source span whose widget/raw presentation flips with the selection.
 *
 * Recorded for every reveal-eligible replace even when the replace itself was
 * omitted (the source is revealed): the block cache evaluates these on
 * selection changes, so leaving a revealed widget rebuilds it back in.
 */
export interface RevealSpan {
  from: number;
  to: number;
  /** Mirrors the rule that governs the span: a collapsed caret touching it
   *  (`caret`), a collapsed caret strictly inside it (`inside`), or a collapsed
   *  caret on any line it covers (`line`). */
  reveal: "caret" | "inside" | "line";
}

/**
 * Shared context passed to all decoration handlers during the single tree walk.
 * Created once per decoration build cycle and shared across all handlers.
 */
export interface DecorationContext {
  /** The window this walk was scoped to (viewport + overscan + selection). */
  window: { from: number; to: number };
  /** Cursor head position */
  headPos: number;
  /** Fixture-only compatibility slot: production derives every reveal from
   *  `reveal`; the shared mock context under `tests/_helpers` still fills it. */
  activeLine?: { from: number; to: number; number: number } | null;
  /** The editor state (doc, selection, facets) — never a view: builders must
   *  be callable from StateField updates, where no view is available. */
  state: EditorState;
  /** DOM focus at build time. Every caret reveal — block source, inline
   *  delimiters, list marks, fence chrome — applies only to a focused editor,
   *  so a background pane keeps its rendered presentation. */
  hasFocus: boolean;
  /** Accumulated code block ranges (populated by code-blocks handler during the walk) */
  codeBlockRanges: { from: number; to: number }[];
  /** Unified reveal snapshot for this walk (focus, selection, active search
   *  matches, pointer hold, composition, render mode, raw overrides). */
  reveal?: RevealContext;
}

/** Collected decoration ranges from all handlers, sorted later via Decoration.set(..., true) */
export interface DecorationCollector {
  /** Replace a range that may extend past the parsed frontier (the reading-mode
   *  unparsed placeholder). Skipped by the frontier clamp. */
  addReplaceUnclamped?(
    from: number,
    to: number,
    widget: WidgetType,
    block?: boolean,
    atomic?: boolean,
  ): void;
  addLineClass(pos: number, className: string): void;
  addMark(
    from: number,
    to: number,
    className: string,
    attributes?: Record<string, string>,
  ): void;
  /** Conceal `[from, to)` with a widget-less replace: the text leaves the DOM
   *  and CodeMirror treats the positions as gone (a mark + `display: none`
   *  leaves them unmeasurable). Hide ranges are atomic, so cursor motion skips
   *  concealed syntax in one step. */
  addHide(from: number, to: number): void;
  addReplace(
    from: number,
    to: number,
    widget: WidgetType,
    block?: boolean,
    atomic?: boolean,
  ): void;
  /** Add a widget at `pos`. `block` renders it on its own line, so `pos` must
   *  be a line boundary (the beside-source preview below a revealed block). */
  addPoint?(pos: number, widget: WidgetType, block?: boolean): void;
  /** Record a reveal-eligible source span even when the replace it governs was
   *  omitted because the source is revealed. Selection-driven invalidation of
   *  the block tier reads these; optional so plain recording collectors stay
   *  valid. */
  addRevealSpan?(from: number, to: number, reveal: RevealSpan["reveal"]): void;
  /** True for the inline tier. Its collector drops widget-bearing ranges (the
   *  block tier owns them), so handlers skip constructing widgets that would
   *  be discarded; marks, concealments and reveal spans still emit. */
  readonly inlineOnly?: boolean;
}

/**
 * Check if a position falls inside any known code block range.
 *
 * Assumes ranges are sorted by `from` (ascending). Use `sortCodeBlockRanges`
 * to ensure ordering if the array was built out of document-order.
 */
export function isInCodeBlock(
  pos: number,
  ranges: { from: number; to: number }[],
): boolean {
  if (ranges.length === 0) return false;

  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    if (pos < r.from) {
      hi = mid;
    } else if (pos > r.to) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

/** Cursor used for amortized O(1) monotonic code-block range resolution (ADR-012). */
export interface CodeBlockCursor {
  index: number;
}

/**
 * Check if a position falls inside any known code block range using a forward-advancing
 * monotonic cursor (ADR-012).
 *
 * When traversing in document order, `pos` is monotonically non-decreasing. The cursor
 * advances forward without backtracking, reducing containment checks from O(log N) to
 * amortized O(1).
 */
export function isInCodeBlockMonotonic(
  pos: number,
  ranges: { from: number; to: number }[],
  cursor: CodeBlockCursor,
): boolean {
  const len = ranges.length;
  if (len === 0) return false;

  let idx = cursor.index;
  // If pos went backwards due to non-sequential traversal, reset cursor
  if (idx > 0 && (idx >= len || pos < ranges[idx - 1].to)) {
    cursor.index = 0;
    idx = 0;
  }

  while (idx < len && ranges[idx].to < pos) {
    idx++;
  }
  cursor.index = idx;

  if (idx < len) {
    const r = ranges[idx];
    return pos >= r.from && pos <= r.to;
  }
  return false;
}

/** Sort an array of `{ from, to }` ranges in-place by `from` (ascending). */
export function sortCodeBlockRanges(
  ranges: { from: number; to: number }[],
): void {
  ranges.sort((a, b) => a.from - b.from);
}
