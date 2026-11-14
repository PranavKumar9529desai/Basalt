import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { renderModeFacet } from "./render-mode";
import {
  isBasaltFencedBlockNode,
  isBasaltFenceTag,
} from "../syntax/fenced-blocks";
import {
  containerPrefixAt,
  projectLine,
  projectText,
  strippedLength,
} from "./container-prefix";

export class CodeFlairWidget extends WidgetType {
  constructor(
    private readonly lang: string,
    private readonly codeFrom: number,
    private readonly codeTo: number,
    /** Container prefix of the block (`"> "` inside a callout). */
    private readonly prefix: string,
  ) {
    super();
  }

  eq(other: CodeFlairWidget) {
    return (
      other.lang === this.lang &&
      other.codeTo === this.codeTo &&
      other.prefix === this.prefix
    );
  }

  toDOM(view: EditorView) {
    // A span pinned to the fence line's corner: it floats, so it contributes
    // no height and cannot change the block's size between caret states.
    const flair = document.createElement("span");
    flair.className = "cm-code-flair";
    flair.contentEditable = "false";
    flair.title = "Copy";

    const icon = document.createElement("span");
    icon.className = "cm-code-flair-icon";
    const copyIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
    icon.innerHTML = copyIcon;
    flair.appendChild(icon);

    if (this.lang) {
      const label = document.createElement("span");
      label.className = "cm-code-flair-lang";
      label.textContent = this.lang;
      flair.appendChild(label);
    }

    flair.addEventListener("mousedown", (event) => event.preventDefault());
    flair.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      let fullText = "";
      try {
        const pos = view.posAtDOM(flair);
        const tree = syntaxTree(view.state);
        let node: SyntaxNode | null = tree.resolveInner(pos, 1);
        while (node && node.name !== "FencedCode" && node.parent) {
          node = node.parent;
        }
        if (node && node.name === "FencedCode") {
          fullText = view.state.doc.sliceString(node.from, node.to);
        }
      } catch {
        // Detached or mock environment: fall back to the recorded range.
      }
      if (!fullText) {
        fullText = view.state.doc.sliceString(this.codeFrom, this.codeTo);
      }

      const lines = projectText(this.prefix, fullText).split("\n");
      const body = lines.length >= 2 ? lines.slice(1, -1).join("\n") : fullText;
      const restore = () => {
        flair.classList.remove("is-copied", "is-failed");
        icon.innerHTML = copyIcon;
      };
      navigator.clipboard
        .writeText(body)
        .then(() => {
          flair.classList.add("is-copied");
          setTimeout(restore, 1500);
        })
        .catch(() => {
          flair.classList.add("is-failed");
          setTimeout(restore, 1500);
        });
    });

    return flair;
  }

  ignoreEvent() {
    return false;
  }
}

export const CODE_BLOCKS_THEME = EditorView.baseTheme({
  // The block is painted per line; only the outer corners are rounded. No rule
  // here reserves height, so the block is the same size whether the fence text
  // is concealed or shown.
  ".cm-line.cm-live-code": {
    fontFamily:
      "var(--sat-font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)",
    fontSize: "0.875em",
    lineHeight: "1.5",
    paddingInlineStart: "16px",
    paddingInlineEnd: "0",
    direction: "ltr",
    tabSize: 4,
    // A fence line whose text is concealed has no content left; without a
    // floor the line collapses and the block loses exactly one line.
    minHeight: "1.5em",
  },
  // The card is the fence's own only outside a container: inside a callout the
  // line keeps the callout background and the card is a nested, inset inset
  // (see CALLOUTS_THEME).
  ".cm-line.cm-live-code:not(.cm-callout)": {
    backgroundColor: "var(--sat-editor-code-bg, var(--sat-surface-2))",
  },
  ".cm-line.cm-live-code-begin": {
    position: "relative",
    borderTopLeftRadius: "var(--sat-radius-sm, 4px)",
    borderTopRightRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-line.cm-live-code-end": {
    borderBottomLeftRadius: "var(--sat-radius-sm, 4px)",
    borderBottomRightRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-line.cm-live-code-begin.cm-line.cm-live-code-end": {
    borderRadius: "var(--sat-radius-sm, 4px)",
  },
  // Copy flair: a floating span on the opening fence line. Absolute positioning
  // keeps it out of layout, so it can neither change the block's height nor be
  // pushed against the block's edge.
  ".cm-code-flair": {
    position: "absolute",
    top: "4px",
    right: "8px",
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "3px 8px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    fontFamily: "var(--sat-font-sans)",
    fontSize: "0.75em",
    lineHeight: "1",
    color: "var(--sat-editor-code-muted, var(--sat-text-muted))",
    cursor: "pointer",
    userSelect: "none",
    transition: "background-color 120ms ease, color 120ms ease",
  },
  ".cm-code-flair:hover": {
    backgroundColor: "var(--sat-editor-code-hover-bg, var(--sat-surface-3))",
    color: "var(--sat-editor-code-hover-text, var(--sat-text-primary))",
  },
  ".cm-code-flair.is-copied": {
    color: "var(--sat-state-success)",
  },
  ".cm-code-flair.is-failed": {
    color: "var(--sat-state-danger)",
  },
  ".cm-code-flair-icon": {
    display: "inline-flex",
    alignItems: "center",
  },
  ".cm-code-flair-lang": {
    letterSpacing: "0.04em",
    textTransform: "lowercase",
  },
});

/**
 * Paint the code-block background across a line range using Obsidian-style
 * begin/mid/end line classes. Every line carries the base `cm-live-code` (so
 * syntax highlighting keeps matching); the first/last rendered lines additionally
 * carry `cm-live-code-begin` / `cm-live-code-end` (fixed strip + rounded corners).
 * These classes are present in BOTH caret states, so the block's height is
 * invariant to reveal.
 */
function addCodeLineClasses(
  startLineNumber: number,
  endLineNumber: number,
  doc: EditorState["doc"],
  collector: DecorationCollector,
  prefix: string,
  blockFirstLine: number,
): void {
  let line = doc.line(startLineNumber);
  while (line.number <= endLineNumber) {
    const isFirst = line.number === startLineNumber;
    const isLast = line.number === endLineNumber;
    // Every line keeps the base `cm-live-code` class so syntax-highlighting
    // selectors (`.cm-line.cm-live-code …`) and the shared background keep
    // matching. The first/last lines additionally carry the begin/end modifier
    // whose more-specific, later-declared rules apply the fixed strip + corners.
    const className =
      isFirst && isLast
        ? "cm-live-code cm-live-code-begin cm-live-code-end"
        : isFirst
          ? "cm-live-code cm-live-code-begin"
          : isLast
            ? "cm-live-code cm-live-code-end"
            : "cm-live-code";
    collector.addLineClass(line.from, className);
    // Inside a blockquote, continuation lines carry `> ` before the code. It
    // is container structure, not code: conceal it here on every line but the
    // block's own first one, whose prefix sits before the node and belongs to
    // its marker node (the QuoteMark conceals a quoted line's `> `). Two
    // owners, so the two replace ranges never overlap.
    if (prefix && line.number > blockFirstLine) {
      const hidden = strippedLength(prefix, line.text);
      if (hidden > 0) {
        collector.addHide(line.from, line.from + hidden);
      }
    }
    if (line.number >= endLineNumber || line.to >= doc.length) break;
    line = doc.lineAt(line.to + 1);
  }
}

/**
 * Handles FencedCode and CodeBlock nodes:
 * - Records code block ranges in context (for other handlers to check)
 * - Adds cm-live-code line classes for background styling
 * - Adds header/footer widget decorations when cursor is outside the block
 *
 * Returns true if the node was a code block (caller should NOT descend).
 */
export function handleCodeBlockNode(
  node: SyntaxNodeRef,
  rangeFrom: number,
  rangeTo: number,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  const name = node.type.name;
  const isFenced = name === "FencedCode";
  const isBasaltNode = isBasaltFencedBlockNode(name);
  if (!isFenced && !isBasaltNode && name !== "CodeBlock") return false;

  const doc = ctx.state.doc;
  const startLine = doc.lineAt(node.from);
  const endLine = doc.lineAt(node.to);
  const prefix = containerPrefixAt(doc, node.from).text;

  const startRenderLine = Math.max(
    startLine.number,
    doc.lineAt(rangeFrom).number,
  );
  const endRenderLine = Math.min(endLine.number, doc.lineAt(rangeTo).number);
  const blockFirstLine = startLine.number;

  // Basalt block languages (```` ```tasks ```` / ```` ```dql ```` / ```` ```mermaid ````) keep
  // the code-block background line classes when the widget declines (caret
  // reveal / raw mode); the live-preview walk tries the widget claim first.
  const lang = isFenced
    ? (projectLine(prefix, startLine.text).match(/^```([^\s]*)/)?.[1] ?? "")
        .toLowerCase()
    : "";
  if (isBasaltNode || isBasaltFenceTag(lang)) {
    addCodeLineClasses(
      startRenderLine,
      endRenderLine,
      doc,
      collector,
      prefix,
      blockFirstLine,
    );
    return false;
  }

  // Record this range so other handlers can skip nodes inside code blocks
  ctx.codeBlockRanges.push({ from: node.from, to: node.to });

  // Reading mode always renders the header/footer chrome — the caret must not
  // collapse the block to raw source (see render-mode.ts). A background pane
  // keeps the same presentation: focus is part of the reveal gate.
  const hasCursor =
    ctx.hasFocus &&
    ctx.state.facet(renderModeFacet) === "live" &&
    ctx.headPos >= node.from &&
    ctx.headPos <= node.to;

  // Add line classes for code block background
  addCodeLineClasses(
    startRenderLine,
    endRenderLine,
    doc,
    collector,
    prefix,
    blockFirstLine,
  );

  if (name === "FencedCode") {
    // Caret outside the block: conceal the fence text only. The fence lines
    // stay in place, so the block measures the same with the caret inside it as
    // with the caret outside — no reveal jump to maintain. The container prefix
    // (`> `) is not fence text: its marker node owns it on the opening line and
    // `addCodeLineClasses` on the closing one, so concealment starts after it
    // and no two hide ranges overlap (an indentation-only prefix has no marker
    // node and stays as blank leading space).
    if (!hasCursor) {
      collector.addHide(
        startLine.from + strippedLength(prefix, startLine.text),
        startLine.to,
      );
      if (endLine.number > startLine.number) {
        collector.addHide(
          endLine.from + strippedLength(prefix, endLine.text),
          endLine.to,
        );
      }
      collector.addPoint?.(
        startLine.to,
        new CodeFlairWidget(
          projectLine(prefix, startLine.text).match(/^```([^\s]*)/)?.[1] ?? "",
          node.from,
          node.to,
          prefix,
        ),
      );
    }
  }

  return true; // Don't descend into code blocks
}
