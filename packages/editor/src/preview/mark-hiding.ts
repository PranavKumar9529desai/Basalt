import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { isSyntaxHiddenMark, syntaxHiddenMarks } from "../syntax/registry";
import { COLOR_EMOJIS, isCloserAloneOnLine, isMultilineHighlight } from "../input/formatting";
import {
  SEARCH_HIGHLIGHT_MARGIN,
  searchHighlightRanges,
} from "../search/find-unfold";
import type { DecorationCollector, DecorationContext } from "./types";
import {
  deriveRevealContext,
  isEmptyWikilink,
  isMarkerOnlyLine,
  isRevealed,
  type RevealContext,
  type RevealRule,
} from "./reveal-policy";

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
 * Line-granular reveal for block markers, escapes, and multi-line highlight
 * delimiter lines. A non-empty selection keeps the rendered presentation
 * (ADR-061); every selection range participates, so multi-cursor reveals on
 * any touched line.
 */
export const LINE_REVEAL: RevealRule = {
  granularity: "line",
  selectionMode: "caret-only",
};

/**
 * Span-granular reveal with inclusive boundaries for inline delimiters. A
 * caret or selection touching either boundary reveals.
 */
export const INLINE_REVEAL: RevealRule = {
  granularity: "span",
  selectionMode: "caret-or-range",
};

/**
 * Inline math reveal, shared by the `$` delimiter marks and the inline math
 * widget so both agree: a collapsed caret touching the math span shows the
 * raw source (delimiters included), anything else keeps the widget.
 */
export const INLINE_MATH_REVEAL: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};

/**
 * Wikilink target/alias concealment: a range selection keeps the alias
 * rendered (ADR-061), so only a collapsed caret reveals the source.
 */
export const LINK_REVEAL: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
};

const revealCache = new WeakMap<DecorationContext, RevealContext>();

/**
 * The reveal snapshot for one walk, backed by the `RevealContext` the walk
 * already derived into `DecorationContext.reveal`. Handlers reuse it per node
 * instead of re-deriving: one snapshot serves the whole build, so a find
 * highlight, focus gate or pointer hold applies identically everywhere. Bare
 * contexts built by fixtures without `reveal` fall back to a derivation
 * cached per context (the context is an immutable per-build snapshot, so the
 * cache cannot go stale).
 */
export function revealContextFor(ctx: DecorationContext): RevealContext {
  const carried = ctx.reveal;
  if (carried) return carried;
  let reveal = revealCache.get(ctx);
  if (!reveal) {
    reveal = deriveRevealContext(ctx.state, {
      hasFocus: ctx.hasFocus,
      // Direct handler calls (unit fixtures) have no walk-built snapshot; keep
      // the find-match input so their search-reveal behaviour matches it.
      searchHighlightRanges: searchHighlightRanges(
        ctx.state,
        ctx.window,
        SEARCH_HIGHLIGHT_MARGIN,
      ),
    });
    revealCache.set(ctx, reveal);
  }
  return reveal;
}

/** Inline containers whose delimiters reveal as one nested unit. */
const INLINE_SPAN_PARENTS = new Set([
  "Emphasis",
  "StrongEmphasis",
  "Strikethrough",
  "Highlight",
  "InlineCode",
  "Link",
  "WikiLink",
  "InlineMath",
  "BlockMath",
]);

/**
 * The enclosing inline formatting span of a delimiter mark: walk up contiguous
 * inline containers so touching the outer or inner construct of
 * `***bold italic***` / `**bold [[link]]**` reveals the whole run coherently.
 */
function enclosingInlineSpan(node: SyntaxNodeRef): {
  from: number;
  to: number;
} {
  let from = node.from;
  let to = node.to;
  let parent = node.node?.parent ?? null;
  while (parent && INLINE_SPAN_PARENTS.has(parent.name)) {
    from = Math.min(from, parent.from);
    to = Math.max(to, parent.to);
    parent = parent.parent;
  }
  return { from, to };
}

/**
 * Backslash escapes (`\*`, `\_`, `\#`).
 *
 * The backslash is concealed and the escaped character stays visible. Line
 * granularity: the backslash reappears while the caret is on its line. The
 * Lezer node spans `backslash + escaped char`, so only the first character is
 * concealed.
 */
export function handleEscapeNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  const revealed = isRevealed(
    revealContextFor(ctx),
    { from: node.from, to: node.to },
    LINE_REVEAL,
  );
  if (!revealed) {
    const end = Math.min(node.from + 1, node.to);
    if (end > node.from) collector.addHide(node.from, end);
  }
  return true;
}

/**
 * Handles WYSIWYM mark hiding through the shared reveal policy: a marker is
 * muted as raw source while the policy reveals its line or span, and concealed
 * otherwise. HeaderMark and QuoteMark also absorb the trailing space after the
 * marker.
 *
 * Returns true if the node was handled.
 */
export function handleMarkHidingNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  const name = node.type.name;
  // HIDE_MARKS is the module-load snapshot (base syntaxes); plugin manifests
  // register after load, so consult the live registry too.
  if (!HIDE_MARKS.has(name) && !isSyntaxHiddenMark(name)) return false;

  const reveal = revealContextFor(ctx);
  const isBlockMark = name === "HeaderMark" || name === "QuoteMark";

  if (isBlockMark) {
    // A heading marker alone on its line stays raw text — no decoration —
    // wherever the caret is.
    if (
      name === "HeaderMark" &&
      isMarkerOnlyLine(ctx.state.doc, node.from, node.to)
    ) {
      return true;
    }
    const markTo = skipTrailingSpaces(node.to, ctx.state);
    if (isRevealed(reveal, { from: node.from, to: markTo }, LINE_REVEAL)) {
      collector.addMark(node.from, markTo, "cm-live-block-mark");
    } else {
      collector.addHide(node.from, markTo);
    }
    return true;
  }

  // An empty wikilink (`[[]]`) keeps both bracket pairs visible: concealing
  // them would swallow the link syntax into nothing.
  const parent = node.node?.parent;
  if (
    name === "WikiLinkMark" &&
    parent?.name === "WikiLink" &&
    isEmptyWikilink(ctx.state.doc, parent.from, parent.to)
  ) {
    return true;
  }

  // Closing delimiter of a *multi-line* highlight that sits alone on its line:
  // that line exists only in source. Reveal it while the caret is on it, and
  // collapse the line break together with the whole line everywhere else so
  // the highlight reads as one block instead of gaining a highlighted blank
  // line (ADR-103). Line-granular on purpose — a span-granular reveal would
  // re-lay out the block on every keystroke typed inside the highlight. The
  // reveal also rides the line rule, which a non-empty selection does not
  // satisfy, so dragging or Shift-selecting keeps the block stable.
  const isMultilineMark =
    name === "HighlightMark" &&
    parent != null &&
    isMultilineHighlight(ctx.state, parent);

  if (
    isMultilineMark &&
    parent &&
    node.from > parent.from &&
    isCloserAloneOnLine(ctx.state, node)
  ) {
    const revealed = isRevealed(
      reveal,
      { from: node.from, to: node.to },
      LINE_REVEAL,
    );
    if (revealed) {
      collector.addMark(node.from, node.to, "cm-live-inline-mark");
    } else {
      const line = ctx.state.doc.lineAt(node.from);
      // The whole line, prefix included: a blockquote marker or indentation
      // belongs to the collapsed line, and trailing spaces must not survive.
      collector.addReplace(line.from - 1, line.to, highlightCollapseWidget);
    }
    return true;
  }

  // Inline mark: token-level scoping over the enclosing formatting run. A
  // multi-line highlight's non-closer marks stay line-granular so typing
  // inside the block never re-renders another line. Math delimiters share the
  // widget's caret-only rule, and a wikilink's brackets keep the rendered
  // alias during a drag selection (ADR-0142) instead of half-revealing it.
  let span = enclosingInlineSpan(node);
  // `EmbedMark` is a sibling of its `WikiLink` node, so its own span is only
  // the single `!`; reveal it together with the adjacent link (and under the
  // link's caret-only rule) so `![[...]]` raw source appears/recedes as one.
  let linkReveal = name === "WikiLinkMark";
  if (name === "EmbedMark") {
    const wiki = node.node?.nextSibling;
    if (wiki?.name === "WikiLink") {
      span = {
        from: Math.min(span.from, wiki.from),
        to: Math.max(span.to, wiki.to),
      };
      linkReveal = true;
    }
  }
  const revealed = isMultilineMark
    ? isRevealed(reveal, { from: node.from, to: node.to }, LINE_REVEAL)
    : isRevealed(
        reveal,
        span,
        name === "InlineMathMark"
          ? INLINE_MATH_REVEAL
          : linkReveal
            ? LINK_REVEAL
            : INLINE_REVEAL,
      );

  if (revealed) {
    collector.addMark(node.from, node.to, "cm-live-inline-mark");
  } else {
    let hideTo = node.to;
    // Hide color emoji alongside opening delimiter so raw emoji circle never renders in text
    if (
      name === "HighlightMark" &&
      parent &&
      node.from === parent.from &&
      ctx.state
    ) {
      const after = ctx.state.sliceDoc(node.to, node.to + 4);
      for (const emoji of COLOR_EMOJIS) {
        if (after.startsWith(emoji)) {
          hideTo += emoji.length;
          break;
        }
      }
    }
    collector.addHide(node.from, hideTo);
  }

  return true;
}
