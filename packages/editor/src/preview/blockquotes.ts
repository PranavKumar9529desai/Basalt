import { EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";

export const BLOCKQUOTES_THEME = EditorView.baseTheme({
  ".cm-line.cm-live-blockquote": {
    color: "var(--sat-editor-blockquote-text, var(--sat-text-muted))",
  },
  // A quoted line keeps its own accent bar and indent only outside a
  // container. Inside a callout the card owns the edge: a 2px bar over the
  // 4px callout border leaves a stepped notch (the two edges fight).
  ".cm-line.cm-live-blockquote:not(.cm-callout)": {
    borderLeft:
      "2px solid var(--sat-editor-blockquote-border, var(--sat-text-muted))",
    paddingLeft: "1em",
  },
});


/**
 * Handles BlockQuote nodes — adds line-level blockquote classes.
 * Returns true if the node was handled.
 */
export function handleBlockquoteNode(
  node: SyntaxNodeRef,
  rangeFrom: number,
  rangeTo: number,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "Blockquote") return false;

  const doc = ctx.state.doc;
  const startLine = doc.lineAt(Math.max(node.from, rangeFrom));
  const endLine = doc.lineAt(Math.min(node.to, rangeTo));

  for (
    let lineNumber = startLine.number;
    lineNumber <= endLine.number;
    lineNumber += 1
  ) {
    const line = doc.line(lineNumber);
    collector.addLineClass(line.from, "cm-live-blockquote");
  }

  return true;
}
