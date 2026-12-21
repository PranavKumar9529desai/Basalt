import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { revealContextFor } from "./callouts";
import { isRevealed, type RevealRule } from "./reveal-policy";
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

    // Obsidian's live-preview flair is the language name when the fence has
    // one, and the copy icon only for an untagged fence (entry.js:183426).
    if (this.lang) {
      const label = document.createElement("span");
      label.className = "cm-code-flair-lang";
      label.textContent = this.lang;
      flair.appendChild(label);
    } else {
      const icon = document.createElement("span");
      icon.className = "cm-code-flair-icon";
      const copy = createIconSvg("copy", { size: 12, stroke: 2 });
      if (copy) icon.appendChild(copy);
      flair.appendChild(icon);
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

/**
 * Obsidian's code-block token names are the compatibility seam: a vault theme
 * that sets `--code-background` / `--code-normal` / `--code-radius` /
 * `--code-border-*` restyles the block, and the SAT code tokens are the
 * fallback when no Obsidian theme is loaded.
 */
const CODE_BACKGROUND =
  "var(--code-background, var(--sat-editor-code-bg, var(--sat-surface-2)))";
const CODE_FOREGROUND =
  "var(--code-normal, var(--sat-editor-code-fg, var(--sat-text-primary)))";
const CODE_RADIUS =
  "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))";
const CODE_BORDER_WIDTH =
  "var(--code-border-width, var(--sat-editor-code-border-width, 0px))";
const CODE_BORDER_COLOR =
  "var(--code-border-color, var(--sat-editor-code-border-color, transparent))";

export const CODE_BLOCKS_THEME = EditorView.baseTheme({
  // The block is painted per line; only the outer corners are rounded. No rule
  // here reserves height, so the block is the same size whether the fence text
  // is concealed or shown.
  ".cm-line.cm-live-code": {
    fontFamily:
      "var(--sat-font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)",
    fontSize: "var(--code-size, var(--sat-editor-code-font-size, 0.875em))",
    lineHeight: "var(--sat-editor-code-line-height, 1.5)",
    color: CODE_FOREGROUND,
    paddingInlineStart: "var(--sat-editor-code-padding-inline, 16px)",
    paddingInlineEnd: "0",
    // Obsidian's line box: side borders on every code line, the closing
    // top/bottom border on the fence's end lines (`--code-border-width` is 0
    // by default, so this is invisible until a theme opts in).
    borderStyle: "solid",
    borderWidth: `0 ${CODE_BORDER_WIDTH}`,
    borderColor: CODE_BORDER_COLOR,
    boxSizing: "border-box",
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
    backgroundColor: CODE_BACKGROUND,
  },
  ".cm-line.cm-live-code-begin": {
    position: "relative",
    borderTopWidth: CODE_BORDER_WIDTH,
    borderTopLeftRadius: CODE_RADIUS,
    borderTopRightRadius: CODE_RADIUS,
  },
  ".cm-line.cm-live-code-end": {
    borderBottomWidth: CODE_BORDER_WIDTH,
    borderBottomLeftRadius: CODE_RADIUS,
    borderBottomRightRadius: CODE_RADIUS,
  },
  ".cm-line.cm-live-code-begin.cm-line.cm-live-code-end": {
    borderRadius: CODE_RADIUS,
  },
  // Copy flair: a floating span on the opening fence line. Absolute positioning
  // keeps it out of layout, so it can neither change the block's height nor be
  // pushed against the block's edge. Geometry is Obsidian's `.code-block-flair`
  // (`right/top: 6px`, 4/8 padding, 12px interface type).
  ".cm-code-flair": {
    position: "absolute",
    top: "var(--sat-editor-code-flair-inset, 6px)",
    right: "var(--sat-editor-code-flair-inset, 6px)",
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding:
      "var(--sat-editor-code-flair-padding-block, 4px) var(--sat-editor-code-flair-padding-inline, 8px)",
    borderRadius: CODE_RADIUS,
    fontFamily: "var(--font-interface, var(--sat-font-sans))",
    fontSize:
      "var(--font-ui-smaller, var(--sat-editor-code-flair-font-size, 12px))",
    lineHeight: "1",
    color:
      "var(--text-muted, var(--sat-editor-code-muted, var(--sat-text-muted)))",
    cursor: "pointer",
    userSelect: "none",
    transition: "background-color 120ms ease, color 120ms ease",
  },
  ".cm-code-flair:hover": {
    backgroundColor:
      "var(--background-modifier-hover, var(--sat-editor-code-hover-bg, var(--sat-surface-3)))",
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
    lineHeight: "1",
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
 * Fence chrome reveal: a collapsed caret inside the block edits its source.
 * A non-empty selection keeps the rendered card (ADR-0142), and find matches
 * reveal so a hit does not stay hidden behind a concealed fence.
 */
const FENCE_REVEAL_RULE: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};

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
  const hasCursor = isRevealed(
    revealContextFor(ctx),
    { from: node.from, to: node.to },
    FENCE_REVEAL_RULE,
  );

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
