import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { isSyntaxHiddenMark, syntaxHiddenMarks } from "../syntax/registry";
import { COLOR_EMOJIS } from "../input/formatting";
import type { DecorationCollector, DecorationContext } from "./types";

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
  for (const range of ranges) {
    if (range.empty) {
      if (range.head >= from && range.head <= to) {
        return true;
      }
    } else {
      if (Math.max(from, range.from) <= Math.min(to, range.to)) {
        return true;
      }
    }
  }
  return false;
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

  const onActiveLine = ctx.activeLine
    ? node.from >= ctx.activeLine.from && node.to <= ctx.activeLine.to
    : false;

  const isBlockMark = name === "HeaderMark" || name === "QuoteMark";

  if (isBlockMark) {
    if (onActiveLine) {
      const markTo = skipTrailingSpaces(node.to, ctx.state);
      collector.addMark(node.from, markTo, "cm-live-block-mark");
      return true;
    }
    const hideTo = skipTrailingSpaces(node.to, ctx.state);
    collector.addMark(node.from, hideTo, "cm-live-hide");
    return true;
  }

  // Inline mark: token-level scoping (Obsidian parity).
  // Delimiters only reveal when cursor/selection intersects the formatted span.
  const parent = node.node?.parent;
  const spanFrom = parent ? parent.from : node.from;
  const spanTo = parent ? parent.to : node.to;
  const isTouching = isSelectionTouchingSpan(spanFrom, spanTo, ctx);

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
