import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { isSyntaxHiddenMark, syntaxHiddenMarks } from "../syntax/registry";
import { COLOR_EMOJIS, isCloserAloneOnLine, isMultilineHighlight } from "../input/formatting";
import type { DecorationCollector, DecorationContext } from "./types";

/** Zero-size widget that replaces `"\n" + "=="` where a multi-line highlight's
 *  closer sits alone on its line. A replace supplied by a `StateField` may cross
 *  a line break, and covering the break makes CM render the two source lines as
 *  one — the highlight then reads as a single block instead of gaining a
 *  highlighted blank line (ADR-103). */
class HighlightCollapseWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-live-highlight-collapse";
    return span;
  }
  eq(): boolean {
    return true;
  }
}
const highlightCollapseWidget = new HighlightCollapseWidget();

/**
 * True when the marker's line holds nothing but the marker itself (`###`).
 *
 * A marker-only heading line stays readable instead of being concealed: hiding
 * the marker on an otherwise empty heading leaves a blank line the user cannot
 * see or click into.
 */
function isMarkerOnlyLine(node: SyntaxNodeRef, state: EditorState): boolean {
  const line = state.doc.lineAt(node.from);
  const mark = state.sliceDoc(node.from, node.to).trim();
  return mark.length > 0 && line.text.trim() === mark;
}

/** Count trailing spaces after a position on the same line (no sliceString calls). */
function skipTrailingSpaces(pos: number, state: EditorState): number {
  const line = state.doc.lineAt(pos);
  const rest = line.text.slice(pos - line.from);
  const spaces = rest.match(/^ +/);
  return pos + (spaces ? spaces[0].length : 0);
}

/** Base-package mark names whose syntax markers should be hidden on
 * non-active lines (from the CommonMark grammar and its standard Markdown
 * configs). Basalt syntaxes contribute their delimiters via the syntax
 * registry (ADR-026) — e.g. "WikiLinkMark", "EmbedMark". */
const BUILTIN_HIDE_MARKS = new Set([
  "HeaderMark",
  "QuoteMark",
  "LinkMark",
  "EmphasisMark",
  "CodeMark",
  "HighlightMark",
  "StrikethroughMark",
]);

/** Lezer node types whose syntax markers should be hidden on non-active lines */
export const HIDE_MARKS = new Set([
  ...BUILTIN_HIDE_MARKS,
  ...syntaxHiddenMarks(),
]);

export const MARK_HIDING_THEME = EditorView.baseTheme({
  ".cm-live-hide": {
    display: "none",
  },
  // Zero-size widget replacing the collapsed closer line. The rule keeps it
  // out of layout entirely; the class stays as the stable probe/test handle.
  ".cm-live-highlight-collapse": {
    display: "none",
  },
  ".cm-live-block-mark": {
    color: "var(--sat-editor-delimiter, var(--sat-text-muted))",
  },
  ".cm-live-inline-mark": {
    color: "var(--sat-editor-delimiter, var(--sat-text-muted))",
  },
});

/**
 * Handles WYSIWYM mark hiding — hides syntax markers (like #, >, **, etc.)
 * when the cursor is NOT on that line. Shows them when the cursor IS on the line.
 *
 * Special handling for HeaderMark and QuoteMark: also hides the trailing space
 * after the marker character.
 *
 * Returns true if the node was handled.
 */
/** True when the node sits entirely on the line the cursor is on. */
function isNodeOnActiveLine(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
): boolean {
  return ctx.activeLine
    ? node.from >= ctx.activeLine.from && node.to <= ctx.activeLine.to
    : false;
}

/** True when any selection range touches `[from, to]`. */
export function selectionTouchesSpan(
  state: EditorState | undefined,
  from: number,
  to: number,
): boolean {
  const ranges = state?.selection?.ranges;
  if (!ranges || ranges.length === 0) return false;
  for (const range of ranges) {
    const touches = range.empty
      ? range.head >= from && range.head <= to
      : Math.max(from, range.from) <= Math.min(to, range.to);
    if (touches) return true;
  }
  return false;
}

export function isSelectionTouchingSpan(
  from: number,
  to: number,
  ctx: DecorationContext,
): boolean {
  if (!ctx.state) return false;
  const ranges = ctx.state.selection?.ranges;
  if (!ranges || ranges.length === 0) {
    return ctx.headPos >= from && ctx.headPos <= to;
  }
  return selectionTouchesSpan(ctx.state, from, to);
}

/**
 * Backslash escapes (`\*`, `\_`, `\#`).
 *
 * The backslash is concealed and the escaped character stays visible. Line
 * granularity: the backslash reappears while the cursor is on its line. The
 * Lezer node spans `backslash + escaped char`, so only the first character is
 * concealed.
 */
export function handleEscapeNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (!isNodeOnActiveLine(node, ctx)) {
    const end = Math.min(node.from + 1, node.to);
    if (end > node.from) collector.addMark(node.from, end, "cm-live-hide");
  }
  return true;
}

export function handleMarkHidingNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  const name = node.type.name;
  // HIDE_MARKS is the module-load snapshot (base syntaxes); plugin manifests
  // register after load, so consult the live registry too.
  if (!HIDE_MARKS.has(name) && !isSyntaxHiddenMark(name)) return false;

  const onActiveLine = isNodeOnActiveLine(node, ctx);

  const isBlockMark = name === "HeaderMark" || name === "QuoteMark";

  if (isBlockMark) {
    // A heading marker alone on its line stays raw text — no decoration —
    // wherever the cursor is.
    if (name === "HeaderMark" && isMarkerOnlyLine(node, ctx.state)) return true;
    if (onActiveLine) {
      const markTo = skipTrailingSpaces(node.to, ctx.state);
      collector.addMark(node.from, markTo, "cm-live-block-mark");
      return true;
    }
    const hideTo = skipTrailingSpaces(node.to, ctx.state);
    collector.addMark(node.from, hideTo, "cm-live-hide");
    return true;
  }

  // Closing delimiter of a *multi-line* highlight that sits alone on its line:
  // that line exists only in source. Reveal it while the caret is on it, and
  // collapse the line break together with the whole line everywhere else so
  // the highlight reads as one block instead of gaining a highlighted blank
  // line (ADR-103). Line-granular on purpose — a span-granular reveal would
  // re-lay out the block on every keystroke typed inside the highlight. The
  // reveal also rides `activeLine`, which ADR-061 clears during a selection,
  // so dragging or Shift-selecting never reflows the block.
  if (name === "HighlightMark") {
    const markParent = node.node?.parent;
    if (
      markParent &&
      node.from > markParent.from &&
      isMultilineHighlight(ctx.state, markParent) &&
      isCloserAloneOnLine(ctx.state, node)
    ) {
      if (onActiveLine) {
        collector.addMark(node.from, node.to, "cm-live-inline-mark");
      } else {
        const line = ctx.state.doc.lineAt(node.from);
        // The whole line, prefix included: a blockquote marker or indentation
        // belongs to the collapsed line, and trailing spaces must not survive.
        collector.addReplace(
          line.from - 1,
          line.to,
          highlightCollapseWidget,
        );
      }
      return true;
    }
  }

  // Inline mark: token-level scoping.
  // Delimiters only reveal when cursor/selection intersects the formatted span.
  const parent = node.node?.parent;
  const spanFrom = parent ? parent.from : node.from;
  const spanTo = parent ? parent.to : node.to;
  // A multi-line highlight's `==` marks reveal only from their own line: a
  // span-granular reveal would re-render another line on every keystroke
  // anywhere in the block.
  const multilineMark =
    name === "HighlightMark" &&
    parent != null &&
    isMultilineHighlight(ctx.state, parent);
  const isTouching = multilineMark
    ? onActiveLine
    : isSelectionTouchingSpan(spanFrom, spanTo, ctx);

  if (isTouching) {
    collector.addMark(node.from, node.to, "cm-live-inline-mark");
  } else {
    let hideTo = node.to;
    // Hide color emoji alongside opening delimiter so raw emoji circle never renders in text
    if (name === "HighlightMark" && node.from === spanFrom && ctx.state) {
      const after = ctx.state.sliceDoc(node.to, node.to + 4);
      for (const emoji of COLOR_EMOJIS) {
        if (after.startsWith(emoji)) {
          hideTo += emoji.length;
          break;
        }
      }
    }
    collector.addMark(node.from, hideTo, "cm-live-hide");
  }

  return true;
}
