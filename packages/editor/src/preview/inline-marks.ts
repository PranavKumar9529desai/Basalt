import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector } from "./types";
import { isInCodeBlock } from "./types";
import { LINK_REVEAL } from "./link-reveal";
import {
  deriveRevealContext,
  isRevealed,
  type RevealContext,
} from "./reveal-policy";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import { linkTargetKindFacet } from "../facets";
import { blockHostFacet } from "../block-widgets/contract";
import { HIGHLIGHT_COLOR_BY_EMOJI, isCloserAloneOnLine, isMultilineHighlight } from "../input/formatting";

/** Module-scoped regex; `matchAll` uses an internal copy so the `g` flag's
 * `lastIndex` is not shared across calls (no state leakage between lines). */
const TAG_RE = /#([a-zA-Z][a-zA-Z0-9/_-]*)/g;

export const INLINE_MARKS_THEME = EditorView.baseTheme({
  ".cm-live-inline-code": {
    fontFamily: "var(--sat-font-mono)",
    // One step below body size, the same box the fenced block uses, and a
    // padding that scales with the glyphs rather than the root font.
    fontSize: "0.875em",
    backgroundColor: "var(--sat-editor-code-bg, var(--sat-surface-2))",
    borderRadius: "var(--sat-radius-sm, 4px)",
    padding: "0.15em 0.3em",
  },
  ".cm-live-wikilink": {
    color: "var(--sat-editor-accent, var(--sat-accent-primary))",
    cursor: "pointer",
    textDecoration: "underline",
    textDecorationColor: "transparent",
    transition: "text-decoration-color 0.2s ease",
  },
  ".cm-live-wikilink:hover": {
    textDecorationColor: "var(--sat-editor-accent, var(--sat-accent-primary))",
  },
  // Folder links (`[[docs/]]`) are a Basalt extension — Obsidian has no
  // folder target, so there is no parity style to match. A leading folder
  // glyph plus a de-emphasized hue separates them from note links for
  // color-blind readers (the glyph carries the meaning, not the color).
  ".cm-live-wikilink-folder": {
    color: "var(--sat-editor-folder-link, var(--sat-text-secondary))",
  },
  ".cm-live-wikilink-folder::before": {
    content: '""',
    display: "inline-block",
    width: "0.8em",
    height: "0.8em",
    marginRight: "0.25em",
    verticalAlign: "-0.05em",
    backgroundColor: "currentColor",
    opacity: "0.8",
    maskImage:
      "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='black' d='M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z'/></svg>\")",
    WebkitMaskImage:
      "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='black' d='M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z'/></svg>\")",
    maskSize: "contain",
    WebkitMaskSize: "contain",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
  },
  ".cm-live-wikilink-folder:hover": {
    textDecorationColor:
      "var(--sat-editor-folder-link, var(--sat-text-secondary))",
  },
  ".cm-live-highlight": {
    backgroundColor: "var(--sat-highlight-bg, rgba(234, 179, 8, 0.25))",
    color: "var(--sat-highlight-color, inherit)",
    borderRadius: "var(--sat-radius-sm, 3px)",
    padding: "0.08rem 0.25rem",
    boxDecorationBreak: "clone",
    WebkitBoxDecorationBreak: "clone",
  },
  // A highlight that spans lines renders one fragment per line. The cloned
  // box-decoration padding would then indent every continuation line by
  // 0.25rem and break the text's left edge; a cloned radius would draw a pill
  // per line. The multi-line form is a continuous band, and the first/last
  // line classes restore the outer padding and caps (ADR-103).
  ".cm-live-highlight-multiline": {
    paddingInline: "0",
    borderRadius: "0",
  },
  ".cm-line.cm-live-highlight-start .cm-live-highlight-multiline": {
    paddingLeft: "0.25rem",
    borderTopLeftRadius: "var(--sat-radius-sm, 3px)",
    borderBottomLeftRadius: "var(--sat-radius-sm, 3px)",
  },
  ".cm-line.cm-live-highlight-end .cm-live-highlight-multiline": {
    paddingRight: "0.25rem",
    borderTopRightRadius: "var(--sat-radius-sm, 3px)",
    borderBottomRightRadius: "var(--sat-radius-sm, 3px)",
  },
  ".cm-live-highlight-red": {
    backgroundColor: "var(--sat-highlight-red, rgba(239, 68, 68, 0.28))",
  },
  ".cm-live-highlight-orange": {
    backgroundColor: "var(--sat-highlight-orange, rgba(249, 115, 22, 0.28))",
  },
  ".cm-live-highlight-yellow": {
    backgroundColor: "var(--sat-highlight-yellow, rgba(234, 179, 8, 0.28))",
  },
  ".cm-live-highlight-green": {
    backgroundColor: "var(--sat-highlight-green, rgba(34, 197, 94, 0.28))",
  },
  ".cm-live-highlight-blue": {
    backgroundColor: "var(--sat-highlight-blue, rgba(59, 130, 246, 0.28))",
  },
  ".cm-live-highlight-purple": {
    backgroundColor: "var(--sat-highlight-purple, rgba(168, 85, 247, 0.28))",
  },
  ".cm-live-strikethrough": {
    textDecoration: "line-through",
    opacity: "0.6",
  },
  ".cm-live-tag": {
    display: "inline-block",
    backgroundColor:
      "var(--sat-tag-bg, color-mix(in oklch, var(--sat-accent-fill) 12%, transparent))",
    color: "var(--sat-tag-color, var(--sat-accent-primary))",
    borderRadius: "9999px",
    padding: "0.15rem 0.65rem",
    fontSize: "0.8em",
    fontWeight: "500",
    lineHeight: "1.4",
  },
  ".cm-live-tag:hover": {
    cursor: "pointer",
    backgroundColor:
      "var(--sat-tag-hover-bg, color-mix(in oklch, var(--sat-accent-fill) 20%, transparent))",
  },
  ".cm-live-strong": {
    fontWeight: "700",
  },
  ".cm-live-em": {
    fontStyle: "italic",
  },
  ".cm-footnote-ref": {
    color: "var(--sat-editor-accent, var(--sat-accent-primary))",
    fontSize: "0.75em",
    verticalAlign: "super",
    lineHeight: "0",
    cursor: "pointer",
  },
  ".cm-footnote-def": {
    color: "var(--sat-text-secondary, var(--sat-text-primary))",
  },
  ".cm-block-id": {
    color: "var(--sat-text-muted)",
    fontSize: "0.85em",
  },
  ".cm-live-html-tag": {
    color: "var(--sat-editor-accent, var(--sat-accent-primary))",
    opacity: "0.85",
  },
});

/**
 * Handles InlineCode and WikiLink nodes — adds mark decorations for styling.
 * Returns true if the node was handled.
 *
 * `hasFocus` (default true) gates the caret reveal: a background pane keeps
 * the rendered presentation, so the concealed alias target of a wikilink does
 * not reappear just because a selection happens to sit inside it.
 *
 * `reveal` lets a caller pass the walk's shared `RevealContext`; without it one
 * is derived from `state` + `hasFocus` (the same snapshot `RevealPolicy` uses
 * everywhere else).
 */
export function handleInlineNode(
  node: SyntaxNodeRef,
  collector: DecorationCollector,
  state?: EditorState,
  hasFocus = true,
  reveal?: RevealContext,
): boolean {
  const doc = state?.doc;
  const name = node.type.name;

  if (name === "FootnoteRef") {
    collector.addMark(node.from, node.to, "cm-footnote-ref");
    return false; // descend so FootnoteMark brackets get hidden
  }

  if (name === "BlockId") {
    collector.addMark(node.from, node.to, "cm-block-id");
    return true;
  }

  if (name === "InlineCode") {
    collector.addMark(node.from, node.to, "cm-live-inline-code");
    return true;
  }

  if (name === "WikiLink") {
    let targetAttr: Record<string, string> | undefined;
    let isFolderLink = false;
    const hasInner = Boolean(doc) && node.from + 2 < node.to - 2;
    const raw = hasInner ? doc!.sliceString(node.from + 2, node.to - 2) : "";
    if (hasInner) {
      const target = parseWikiLinkTarget(raw);
      if (target && (target.path || target.subpath)) {
        // Folder links are a Basalt extension: the host's link-identity table
        // classifies the target (never a trailing-slash/extension guess here),
        // scoped to the note this surface renders when it knows one.
        const kind = target.path
          ? state
              ?.facet(linkTargetKindFacet)
              ?.(
                target.path,
                state.facet(blockHostFacet)?.sourcePath?.() ?? undefined,
              )
          : undefined;
        isFolderLink = kind === "folder";
        targetAttr = {
          "data-link-target": target.path,
          ...(target.subpath ? { "data-link-subpath": target.subpath } : {}),
          ...(kind && kind !== "unresolved" ? { "data-link-type": kind } : {}),
        };
      }
    }
    collector.addMark(
      node.from,
      node.to,
      isFolderLink
        ? "cm-live-wikilink cm-live-wikilink-folder"
        : "cm-live-wikilink",
      targetAttr,
    );
    // `[[target|alias]]` shows only the alias: the target and its pipe are
    // noise the reader does not need. The full source returns while the cursor
    // is inside the link, and stays concealed during a range selection so
    // dragging never reflows the line (ADR-061). An empty alias keeps the
    // source visible: hiding the target would leave nothing to render.
    const pipe = raw.indexOf("|");
    const alias = pipe > 0 ? raw.slice(pipe + 1) : "";
    const revealCtx =
      reveal ?? (state ? deriveRevealContext(state, { hasFocus }) : undefined);
    const editing =
      revealCtx !== undefined &&
      isRevealed(revealCtx, { from: node.from, to: node.to }, LINK_REVEAL);
    if (alias.trim().length > 0 && !editing) {
      collector.addHide(node.from + 2, node.from + 2 + pipe + 1);
    }
    return true;
  }

  if (name === "Highlight") {
    let highlightClass = "cm-live-highlight";
    if (doc && node.from + 4 <= node.to) {
      const leadingSlice = doc.sliceString(node.from + 2, node.from + 5);
      for (const [emoji, color] of Object.entries(HIGHLIGHT_COLOR_BY_EMOJI)) {
        if (leadingSlice.startsWith(emoji)) {
          highlightClass += ` cm-live-highlight-${color}`;
          break;
        }
      }
    }
    // A highlight spanning soft line breaks renders one fragment per source
    // line. The extra class drops the cloned inline padding and radius so the
    // fragments read as one band; the start/end line classes put the padding
    // and rounded caps back on the first and last visible fragments only
    // (ADR-103).
    if (state && isMultilineHighlight(state, node)) {
      highlightClass += " cm-live-highlight-multiline";
      const firstLine = state.doc.lineAt(node.from);
      const lastLine = state.doc.lineAt(Math.max(node.from, node.to - 1));
      // A `Highlight` always ends with its two-character closing mark. When
      // that closer sits alone on its line it is collapsed into the line
      // above, so that line carries the closing cap.
      const closerAlone =
        node.to - 2 >= node.from &&
        isCloserAloneOnLine(state, { from: node.to - 2, to: node.to });
      const endLine =
        closerAlone && lastLine.number > firstLine.number
          ? state.doc.line(lastLine.number - 1)
          : lastLine;
      collector.addLineClass(firstLine.from, "cm-live-highlight-start");
      collector.addLineClass(endLine.from, "cm-live-highlight-end");
    }
    collector.addMark(node.from, node.to, highlightClass);
    return true;
  }

  if (name === "Strikethrough") {
    collector.addMark(node.from, node.to, "cm-live-strikethrough");
    return true;
  }

  // Inline HTML tags stay as visible, editable raw source (container-tag
  // render-reveal is deferred). A subtle mark makes them distinct without
  // touching the document text.
  if (name === "HTMLTag") {
    collector.addMark(node.from, node.to, "cm-live-html-tag");
    return true;
  }

  if (name === "StrongEmphasis") {
    collector.addMark(node.from, node.to, "cm-live-strong");
    return false; // descend so EmphasisMark children get hidden
  }

  if (name === "Emphasis") {
    collector.addMark(node.from, node.to, "cm-live-em");
    return false; // descend so EmphasisMark children get hidden
  }

  return false;
}

const MAX_TAG_ITERATIONS = 1000;

export interface LineTagRange {
  from: number;
  to: number;
  tag: string;
}

/** Find `#tag` ranges on a single line (shared by live-preview & spellcheck). */
export function findTagRangesInLine(
  lineFrom: number,
  lineText: string,
): LineTagRange[] {
  if (!lineText.includes("#")) return [];

  const ranges: LineTagRange[] = [];
  const matches = lineText.matchAll(TAG_RE);
  let iterations = 0;

  for (const match of matches) {
    if (++iterations > MAX_TAG_ITERATIONS) {
      console.warn(
        `[WATCHDOG] findTagRangesInLine exceeded ${MAX_TAG_ITERATIONS} iterations on line: "${lineText.slice(0, 80)}"`,
      );
      break;
    }

    // Must be preceded by whitespace or start of line
    if (match.index > 0 && !/\s/.test(lineText[match.index - 1])) continue;

    const from = lineFrom + match.index;
    const to = from + match[0].length;
    ranges.push({ from, to, tag: match[0].slice(1).toLowerCase() });
  }

  return ranges;
}

/**
 * Scans a single line for #tags and adds cm-live-tag marks.
 * Skips matches inside code blocks. Call from the ViewPlugin pass.
 */
export function handleTagsInLine(
  lineFrom: number,
  lineText: string,
  codeBlockRanges: { from: number; to: number }[],
  collector: DecorationCollector,
): void {
  for (const range of findTagRangesInLine(lineFrom, lineText)) {
    // Use binary-search-based isInCodeBlock (assumes ranges are sorted)
    if (isInCodeBlock(range.from, codeBlockRanges)) continue;

    collector.addMark(range.from, range.to, "cm-live-tag", {
      "data-tag-key": range.tag,
    });
  }
}
