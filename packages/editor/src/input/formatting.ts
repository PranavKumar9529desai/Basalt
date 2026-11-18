import { EditorSelection, type EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

/**
 * AST-aware CM6 Markdown formatting operations.
 *
 * Uses the Lezer syntax tree as the single source of truth for inline node
 * boundaries (Emphasis vs StrongEmphasis, Highlight, InlineCode, etc.)
 * eliminating delimiter collisions and respecting CommonMark flanking rules.
 */

export type InlineFormatType =
  | "bold"
  | "italic"
  | "strikethrough"
  | "highlight"
  | "code"
  | "math";

export interface FormatDefinition {
  nodeName: string;
  markName: string;
  delimiter: string;
  altDelimiter?: string;
}

export const INLINE_FORMATS: Record<InlineFormatType, FormatDefinition> = {
  bold: {
    nodeName: "StrongEmphasis",
    markName: "EmphasisMark",
    delimiter: "**",
    altDelimiter: "__",
  },
  italic: {
    nodeName: "Emphasis",
    markName: "EmphasisMark",
    delimiter: "*",
    altDelimiter: "_",
  },
  strikethrough: {
    nodeName: "Strikethrough",
    markName: "StrikethroughMark",
    delimiter: "~~",
  },
  highlight: {
    nodeName: "Highlight",
    markName: "HighlightMark",
    delimiter: "==",
  },
  code: {
    nodeName: "InlineCode",
    markName: "CodeMark",
    delimiter: "`",
  },
  math: {
    nodeName: "InlineMath",
    markName: "MathMark",
    delimiter: "$",
  },
};
/**
 * The one highlight-color list. Obsidian stores the color as an emoji at the
 * start of the highlight (`==🔴text==`), so the palette, the toolbar, the
 * command menu and the composer all read this table — a color added here is
 * picked up everywhere and cannot drift into three half-copies.
 */
export interface HighlightColor {
  readonly id: HighlightColorId;
  readonly label: string;
  /** Emoji written after the opening `==`; `""` = the theme's default color. */
  readonly marker: string;
  /** Solid dot for pickers; `""` renders a hollow dot. */
  readonly swatch: string;
}

export type HighlightColorId =
  | "default"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple";

export const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
  { id: "default", label: "Default", marker: "", swatch: "" },
  // Solid accent dots. The `--sat-highlight-*` mixes are 30% transparent by
  // design (they are text backgrounds) and read as dull grey-brown dots on a
  // popover; a swatch must be the color itself.
  { id: "red", label: "Red", marker: "🔴", swatch: "var(--sat-accent-red)" },
  { id: "orange", label: "Orange", marker: "🟠", swatch: "var(--sat-accent-orange)" },
  { id: "yellow", label: "Yellow", marker: "🟡", swatch: "var(--sat-accent-yellow)" },
  { id: "green", label: "Green", marker: "🟢", swatch: "var(--sat-accent-green)" },
  { id: "blue", label: "Blue", marker: "🔵", swatch: "var(--sat-accent-blue)" },
  { id: "purple", label: "Purple", marker: "🟣", swatch: "var(--sat-accent-purple)" },
];

const HIGHLIGHT_COLOR_BY_ID = new Map(
  HIGHLIGHT_COLORS.map((color) => [color.id, color]),
);

export function highlightColorMarker(color: HighlightColorId): string {
  return HIGHLIGHT_COLOR_BY_ID.get(color)?.marker ?? "";
}

/** Emoji → color id. Squares are accepted for notes written by other tools;
 *  Basalt always writes the circles from `HIGHLIGHT_COLORS`. */
export const HIGHLIGHT_COLOR_BY_EMOJI: Record<string, string> = {
  ...Object.fromEntries(
    HIGHLIGHT_COLORS.filter((color) => color.marker).map((color) => [
      color.marker,
      color.id,
    ]),
  ),
  "🟥": "red",
  "🟧": "orange",
  "🟨": "yellow",
  "🟩": "green",
  "🟦": "blue",
  "🟪": "purple",
};

export const COLOR_EMOJIS = Object.keys(HIGHLIGHT_COLOR_BY_EMOJI);

/** Nearest `Highlight` node containing or ending at `pos` — a caret right
 *  after the closing `==` still belongs to the highlight. */
export function findHighlightNode(
  state: EditorState,
  pos: number,
): SyntaxNode | null {
  const tree = syntaxTree(state);
  for (const assoc of [1, -1] as const) {
    let node: SyntaxNode | null = tree.resolveInner(pos, assoc);
    while (node) {
      if (node.name === "Highlight" && node.from <= pos && node.to >= pos) {
        return node;
      }
      node = node.parent;
    }
  }
  return null;
}

/** True when the highlight spans more than one source line. */
export function isMultilineHighlight(
  state: EditorState,
  node: { from: number; to: number },
): boolean {
  return (
    state.doc.lineAt(node.from).number !==
    state.doc.lineAt(Math.max(node.from, node.to - 1)).number
  );
}

/** True when a highlight's closing `==` is the only content on its line,
 *  ignoring indentation and blockquote markers. Those prefixes disappear with
 *  the line when the closer is collapsed (ADR-103). */
export function isCloserAloneOnLine(
  state: EditorState,
  closer: { from: number; to: number },
): boolean {
  const line = state.doc.lineAt(closer.from);
  if (state.doc.sliceString(closer.to, line.to).trim().length > 0) return false;
  return /^\s*(?:>\s*)*$/.test(state.doc.sliceString(line.from, closer.from));
}

/** The color currently stored on the highlight at `pos`. */
interface ColorMarker {
  readonly emoji: string;
  readonly color: HighlightColorId;
  readonly length: number;
}

function markerFromSlice(slice: string): ColorMarker | null {
  for (const emoji of COLOR_EMOJIS) {
    if (!slice.startsWith(emoji)) continue;
    return {
      emoji,
      color: (HIGHLIGHT_COLOR_BY_EMOJI[emoji] as HighlightColorId) ?? "default",
      length: emoji.length,
    };
  }
  return null;
}

/** The color marker at `from` — the position right after a highlight's
 *  opening `==`. */
function markerAt(state: EditorState, from: number): ColorMarker | null {
  return markerFromSlice(state.sliceDoc(from, from + 4));
}

/** The marker immediately before `pos` when the caret follows an opening
 *  pair (`==🔴|`), for a highlight that has no closing `==` yet. */
export function colorMarkerBefore(
  state: EditorState,
  pos: number,
): ColorMarker | null {
  const before = state.sliceDoc(Math.max(0, pos - 4), pos);
  if (!before.startsWith("==")) return null;
  return markerFromSlice(before.slice(2));
}

export function highlightColorAt(
  state: EditorState,
  pos: number,
): HighlightColorId {
  const node = findHighlightNode(state, pos);
  if (node) return markerAt(state, node.from + 2)?.color ?? "default";
  return colorMarkerBefore(state, pos)?.color ?? "default";
}

/** Change that sets `color` on an existing highlight, or null when it already
 *  has that color. Removes any existing marker first, so switching never
 *  stacks emoji. */
export function highlightColorChange(
  state: EditorState,
  node: { from: number; to: number },
  color: HighlightColorId,
): { from: number; to: number; insert: string } | null {
  const from = node.from + 2;
  const existing = markerAt(state, from);
  const insert = highlightColorMarker(color);
  if (existing?.emoji === insert) return null;
  return { from, to: from + (existing?.length ?? 0), insert };
}

/** Inline containers whose content Lezer parses as inline markdown. */
const INLINE_BLOCK_NAME =
  /^(?:Paragraph|ATXHeading[1-7]|SetextHeading[12]|TableCell)$/;

/** Nodes whose content is not inline markdown: a `==` inside them is text.
 *  `Link` is deliberately absent — link text is inline markdown; only its
 *  `URL` target is opaque. */
const OPAQUE_INLINE_NAME =
  /(?:Code|Math|HTML|WikiLink|Embed|URL|Autolink|Escape|Dql|Tasks|Mermaid)/;

/** Number of `==` pairs in a raw text run. */
function countDelimiterPairs(text: string): number {
  let count = 0;
  for (let at = text.indexOf("=="); at >= 0; at = text.indexOf("==", at + 2)) {
    count++;
  }
  return count;
}

/** `==` delimiters between the start of the inline block and `pairStart`.
 *
 *  Counted in the text gaps between the block's inline children, so a pair
 *  inside code, math, a wikilink, a link target or an escape is literal text
 *  and contributes nothing. Resolving at the pair itself classified a `==`
 *  right after inline code as "inside" it. A closed `Highlight` subtree
 *  contributes exactly two delimiters, so it is skipped: parity is unchanged.
 *  Cost is one pass over the block's inline nodes, no per-pair tree resolve. */
function countDelimitersBefore(
  state: EditorState,
  block: SyntaxNode | null,
  pairStart: number,
): number {
  const doc = state.doc;
  let count = 0;
  const visit = (node: SyntaxNode): void => {
    if (OPAQUE_INLINE_NAME.test(node.name)) return;
    let pos = node.from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.from >= pairStart) break;
      if (child.from > pos) {
        count += countDelimiterPairs(doc.sliceString(pos, child.from));
      }
      if (!(child.name === "Highlight" && child.to <= pairStart)) {
        visit(child);
      }
      pos = Math.max(pos, child.to);
    }
    if (pos < pairStart) {
      count += countDelimiterPairs(
        doc.sliceString(pos, Math.min(pairStart, node.to)),
      );
    }
  };
  if (block) visit(block);
  else {
    count += countDelimiterPairs(
      doc.sliceString(doc.lineAt(pairStart).from, pairStart),
    );
  }
  return count;
}

/** Innermost inline container (paragraph, heading, table cell) around `pos`. */
function inlineBlockAt(state: EditorState, pos: number): SyntaxNode | null {
  let block: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  while (block && !INLINE_BLOCK_NAME.test(block.name)) block = block.parent;
  return block;
}

/** True when a `==` pair starting at `pairStart` opens a highlight: an even
 *  number of `==` delimiters precede it in the containing inline block. At an
 *  odd position the pair closes an existing highlight, so it must neither
 *  auto-pair nor offer the color palette.
 *
 *  Paragraph-scoped, not line-scoped: a closer is routinely the first `==` on
 *  its own line. Scoped to the *containing* block, not the block above it: a
 *  pair that starts a new paragraph after a heading or a fence has nothing
 *  before it (ADR-103). */
export function isOpeningHighlightDelimiter(
  state: EditorState,
  pairStart: number,
): boolean {
  const block = inlineBlockAt(state, pairStart);
  return countDelimitersBefore(state, block, pairStart) % 2 === 0;
}

/** True when a position cannot host a highlight delimiter: inline/fenced/
 *  indented code, inline and block math, HTML, wikilinks and embeds, link and
 *  image targets, escapes, and the typed fences (DQL, tasks, mermaid).
 *
 *  Only a position *strictly inside* such a node is blocked: typing at its
 *  edge inserts before or after it, so both boundaries stay available. */
export function isHighlightBlockedAt(
  state: EditorState,
  pos: number,
): boolean {
  const tree = syntaxTree(state);
  const atDocEnd = pos === state.doc.length;
  for (const assoc of [-1, 1] as const) {
    let node: SyntaxNode | null = tree.resolveInner(pos, assoc);
    while (node) {
      if (OPAQUE_INLINE_NAME.test(node.name)) {
        // Strict containment keeps both edges of an inline span open. A
        // top-level block ending at the document end (an unclosed fence) has
        // no "after", so its end still counts as inside.
        const inside =
          node.from < pos &&
          (node.to > pos ||
            (atDocEnd && node.to === pos && node.parent?.name === "Document"));
        if (inside) return true;
      }
      node = node.parent;
    }
  }
  return false;
}


/** Trim whitespace within selection bounds to ensure CommonMark flanking compliance. */
export function trimSelectionBounds(
  doc: { sliceString: (from: number, to: number) => string },
  from: number,
  to: number,
): { from: number; to: number } {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(doc.sliceString(start, start + 1))) {
    start++;
  }
  while (end > start && /\s/.test(doc.sliceString(end - 1, end))) {
    end--;
  }
  return { from: start, to: end };
}

/** Find the enclosing AST node matching format definition. */
export function findEnclosingFormatNode(
  state: EditorState,
  from: number,
  to: number,
  def: FormatDefinition,
): SyntaxNode | null {
  const tree = syntaxTree(state);
  // Resolve inner node at start position
  let node: SyntaxNode | null = tree.resolveInner(from, 1);
  while (node) {
    if (node.name === def.nodeName) {
      if (node.from <= from && node.to >= to) {
        return node;
      }
    }
    node = node.parent;
  }
  return null;
}

/** Check if format is currently active at selection. */
export function isFormatActive(
  state: EditorState,
  format: InlineFormatType,
): boolean {
  const def = INLINE_FORMATS[format];
  if (!def) return false;
  const { from, to } = state.selection.main;
  const trimmed = trimSelectionBounds(state.doc, from, to);
  return (
    findEnclosingFormatNode(state, trimmed.from, trimmed.to, def) !== null
  );
}

/**
 * Toggle inline markdown formatting on the active selection in `view`.
 * Uses AST recognition with fallback string matching.
 */
export function toggleInlineFormat(
  view: EditorView,
  format: InlineFormatType,
  customPrefix?: string,
  customSuffix?: string,
): boolean {
  const def = INLINE_FORMATS[format];
  if (!def) return false;

  const state = view.state;
  const doc = state.doc;
  const sel = state.selection.main;
  const prefix = customPrefix ?? def.delimiter;
  const suffix = customSuffix ?? prefix;

  // Handle collapsed caret
  if (sel.empty) {
    const enclosing = findEnclosingFormatNode(state, sel.from, sel.to, def);
    if (enclosing) {
      // Caret is inside already-formatted node -> unwrap this node
      return unwrapNode(view, enclosing, def);
    }

    // If cursor is on a word, expand selection to word bounds
    const word = state.wordAt(sel.from);
    if (word && word.from < word.to) {
      const wordEnclosing = findEnclosingFormatNode(
        state,
        word.from,
        word.to,
        def,
      );
      if (wordEnclosing) {
        return unwrapNode(view, wordEnclosing, def);
      }
      // Wrap word
      view.dispatch({
        changes: [
          { from: word.from, insert: prefix },
          { from: word.to, insert: suffix },
        ],
        selection: EditorSelection.single(
          word.from + prefix.length,
          word.to + prefix.length,
        ),
        userEvent: "format.wrap",
      });
      view.focus();
      return true;
    }

    // Otherwise insert empty pair and place cursor between
    view.dispatch({
      changes: { from: sel.from, insert: `${prefix}${suffix}` },
      selection: EditorSelection.cursor(sel.from + prefix.length),
      userEvent: "format.wrap",
    });
    view.focus();
    return true;
  }

  // Non-empty selection: trim surrounding spaces for CommonMark compliance
  const trimmed = trimSelectionBounds(doc, sel.from, sel.to);
  const targetFrom = trimmed.from;
  const targetTo = trimmed.to;

  // 1. Check AST for enclosing node
  const enclosing = findEnclosingFormatNode(state, targetFrom, targetTo, def);
  if (enclosing) {
    return unwrapNode(view, enclosing, def);
  }

  // 2. Check if selected text itself is wrapped internally
  const selectedText = doc.sliceString(targetFrom, targetTo);
  const matchesDelim = (p: string) => {
    if (
      !selectedText.startsWith(p) ||
      !selectedText.endsWith(p) ||
      selectedText.length < p.length * 2
    ) {
      return false;
    }
    // Prevent single-character delimiter ('*') from matching double delimiter ('**')
    if (p.length === 1) {
      const charAfterStart = selectedText[p.length];
      const charBeforeEnd = selectedText[selectedText.length - p.length - 1];
      if (charAfterStart === p || charBeforeEnd === p) {
        return false;
      }
    }
    return true;
  };

  if (
    matchesDelim(def.delimiter) ||
    (def.altDelimiter && matchesDelim(def.altDelimiter))
  ) {
    const activeDelim = selectedText.startsWith(def.delimiter)
      ? def.delimiter
      : def.altDelimiter!;
    const inner = selectedText.slice(activeDelim.length, -activeDelim.length);
    view.dispatch({
      changes: { from: targetFrom, to: targetTo, insert: inner },
      selection: EditorSelection.single(targetFrom, targetFrom + inner.length),
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  // 3. Check if text immediately outside selection is wrapped (avoiding asterisks collision)
  const outerBefore = targetFrom - prefix.length;
  const outerAfter = targetTo + suffix.length;
  if (
    outerBefore >= 0 &&
    outerAfter <= doc.length &&
    doc.sliceString(outerBefore, targetFrom) === prefix &&
    doc.sliceString(targetTo, outerAfter) === suffix
  ) {
    // Guard against collision with double delimiter (e.g. * matching inside **)
    const charBeforeOuter = outerBefore > 0 ? doc.sliceString(outerBefore - 1, outerBefore) : "";
    const charAfterOuter = outerAfter < doc.length ? doc.sliceString(outerAfter, outerAfter + 1) : "";
    const isPartOfLargerDelimiter =
      (prefix === "*" && (charBeforeOuter === "*" || charAfterOuter === "*")) ||
      (prefix === "_" && (charBeforeOuter === "_" || charAfterOuter === "_"));

    if (!isPartOfLargerDelimiter) {
      view.dispatch({
        changes: [
          { from: outerBefore, to: targetFrom, insert: "" },
          { from: targetTo, to: outerAfter, insert: "" },
        ],
        selection: EditorSelection.single(
          outerBefore,
          outerBefore + selectedText.length,
        ),
        userEvent: "format.unwrap",
      });
      view.focus();
      return true;
    }
  }

  // 4. Wrap the trimmed selection
  view.dispatch({
    changes: [
      { from: targetFrom, insert: prefix },
      { from: targetTo, insert: suffix },
    ],
    selection: EditorSelection.single(
      targetFrom + prefix.length,
      targetTo + prefix.length,
    ),
    userEvent: "format.wrap",
  });
  view.focus();
  return true;
}

/** Remove delimiters from an AST format node. */
function unwrapNode(
  view: EditorView,
  node: SyntaxNode,
  def: FormatDefinition,
): boolean {
  const state = view.state;
  const changes: { from: number; to: number; insert: string }[] = [];

  // Collect direct delimiter children of this node
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === def.markName) {
      let to = child.to;
      // If unwrapping a Highlight, also strip the leading color emoji if present
      if (def.nodeName === "Highlight" && child.from === node.from) {
        const afterMark = state.sliceDoc(to, to + 4);
        for (const emoji of COLOR_EMOJIS) {
          if (afterMark.startsWith(emoji)) {
            to += emoji.length;
            break;
          }
        }
      }
      changes.push({ from: child.from, to, insert: "" });
    }
  }

  // Fallback if Lezer did not emit child mark nodes
  if (changes.length < 2) {
    const text = state.sliceDoc(node.from, node.to);
    const delim = text.startsWith(def.delimiter)
      ? def.delimiter
      : def.altDelimiter ?? def.delimiter;
    let openingTo = node.from + delim.length;
    if (def.nodeName === "Highlight") {
      openingTo += markerAt(state, openingTo)?.length ?? 0;
    }
    changes.length = 0;
    changes.push({ from: node.from, to: openingTo, insert: "" });
    changes.push({ from: node.to - delim.length, to: node.to, insert: "" });
  }
  const changeSet = state.changes(changes);
  view.dispatch({
    changes,
    selection: state.selection.map(changeSet),
    userEvent: "format.unwrap",
  });
  view.focus();
  return true;
}

/** Wrap or unwrap selection (legacy-compatible API). */
export function wrapSelection(
  view: EditorView,
  prefix: string,
  suffix = prefix,
): boolean {
  if (prefix === "**") return toggleInlineFormat(view, "bold");
  if (prefix === "*") return toggleInlineFormat(view, "italic");
  if (prefix === "~~") return toggleInlineFormat(view, "strikethrough");
  if (prefix === "==") return toggleInlineFormat(view, "highlight");
  if (prefix === "`") return toggleInlineFormat(view, "code");
  if (prefix === "$") return toggleInlineFormat(view, "math");

  // Generic fallback for custom prefixes (e.g. [[, ]])
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const selectedText = doc.sliceString(from, to);

  if (
    selectedText.startsWith(prefix) &&
    selectedText.endsWith(suffix) &&
    selectedText.length >= prefix.length + suffix.length
  ) {
    const inner = selectedText.slice(prefix.length, -suffix.length);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: EditorSelection.single(from, from + inner.length),
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  view.dispatch({
    changes: { from, to, insert: `${prefix}${selectedText}${suffix}` },
    selection: EditorSelection.single(
      from + prefix.length,
      to + prefix.length,
    ),
    userEvent: "format.wrap",
  });
  view.focus();
  return true;
}

/** Toggle bold formatting (`**`). */
export function formatBold(view: EditorView): boolean {
  return toggleInlineFormat(view, "bold");
}

/** Toggle italic formatting (`*`). */
export function formatItalic(view: EditorView): boolean {
  return toggleInlineFormat(view, "italic");
}

/** Toggle strikethrough formatting (`~~`). */
export function formatStrikethrough(view: EditorView): boolean {
  return toggleInlineFormat(view, "strikethrough");
}

/** Toggle inline code formatting (`` ` ``). */
export function formatCode(view: EditorView): boolean {
  return toggleInlineFormat(view, "code");
}

/** A highlight cannot leave one inline block (ADR-103), and wrapping a range
 *  that only partly overlaps an existing highlight would nest its delimiters.
 *  Both are refused rather than written as source that does not parse. */
function canWrapHighlight(
  state: EditorState,
  range: { from: number; to: number },
): boolean {
  if (range.from >= range.to) return true;
  if (/(?:^|\n)[ \t]*\n/.test(state.sliceDoc(range.from, range.to))) {
    return false;
  }
  // The selection must stay inside one inline block: wrapping across a
  // heading, list item, or table cell would rewrite block structure.
  const start = inlineBlockAt(state, range.from);
  const end = inlineBlockAt(state, range.to - 1);
  if (!start || !end || start.from !== end.from || start.to !== end.to) {
    return false;
  }
  let intersects = false;
  syntaxTree(state).iterate({
    from: range.from,
    to: range.to,
    enter(node) {
      if (node.name !== "Highlight") return;
      intersects = true;
      return false;
    },
  });
  return !intersects;
}

export function formatHighlight(
  view: EditorView,
  color?: HighlightColorId,
): boolean {
  const state = view.state;
  const sel = state.selection.main;
  const trimmed = trimSelectionBounds(state.doc, sel.from, sel.to);
  const enclosing = findEnclosingFormatNode(
    state,
    trimmed.from,
    trimmed.to,
    INLINE_FORMATS.highlight,
  );

  if (!color) {
    // Toggle: an enclosing node is unwrapped; anything else is wrapped, and a
    // range that cannot host one highlight must not be written.
    if (!enclosing && !canWrapHighlight(state, trimmed)) return false;
    return toggleInlineFormat(view, "highlight");
  }

  // A caret right after a closer belongs to that highlight; a selection must
  // be fully inside one to recolor it, otherwise it is a wrap.
  const target =
    enclosing ?? (sel.empty ? findHighlightNode(state, sel.from) : null);

  if (target) {
    // Already highlighted: swap or remove the marker, keep the highlight.
    const change = highlightColorChange(state, target, color);
    if (change) {
      view.dispatch({ changes: change, userEvent: "format.highlightColor" });
    }
    view.focus();
    return true;
  }
  if (!canWrapHighlight(state, trimmed)) return false;
  // Nothing to color yet: `default` applies a plain highlight; a color wraps
  // the selection with its marker so the stored form matches the emoji layout.
  return toggleInlineFormat(
    view,
    "highlight",
    `==${highlightColorMarker(color)}`,
    "==",
  );
}

const FORMATTING_MARKS: Record<string, true> = {
  EmphasisMark: true,
  StrikethroughMark: true,
  HighlightMark: true,
  CodeMark: true,
};

export function clearFormatting(view: EditorView): boolean {
  const ranges = view.state.selection.ranges;
  const changes: { from: number; to: number; insert: string }[] = [];
  const tree = syntaxTree(view.state);

  for (const range of ranges) {
    if (range.empty) continue;
    tree.iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        if (FORMATTING_MARKS[node.name]) {
          let to = node.to;
          if (node.name === "HighlightMark") {
            const after = view.state.sliceDoc(to, to + 4);
            for (const emoji of COLOR_EMOJIS) {
              if (after.startsWith(emoji)) {
                to += emoji.length;
                break;
              }
            }
          }
          changes.push({ from: node.from, to, insert: "" });
        }
      },
    });
  }

  if (changes.length === 0) return false;

  const changeSet = view.state.changes(changes);
  view.dispatch({
    changes,
    selection: view.state.selection.map(changeSet),
    userEvent: "format.clear",
  });
  view.focus();
  return true;
}

/** Toggle markdown link formatting (`[text](url)`). */
export function formatLink(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);

  // Check if already in markdown link form [text](url)
  const linkMatch = /^\[(.*)\]\((.*)\)$/.exec(text);
  if (linkMatch) {
    const rawText = linkMatch[1];
    view.dispatch({
      changes: { from, to, insert: rawText },
      selection: EditorSelection.single(from, from + rawText.length),
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  // Check if wikilink form [[text]]
  if (text.startsWith("[[") && text.endsWith("]]") && text.length >= 4) {
    const inner = text.slice(2, -2);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: EditorSelection.single(from, from + inner.length),
      userEvent: "format.unwrap",
    });
    view.focus();
    return true;
  }

  return wrapSelection(view, "[", "](url)");
}

/**
 * Cycle heading levels (# -> ## -> ### -> plain line) for line at selection.
 */
export function formatHeading(view: EditorView): boolean {
  const { from } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const match = /^(#{1,6})\s+/.exec(line.text);

  if (!match) {
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: "# " },
      userEvent: "format.heading",
    });
    view.focus();
    return true;
  }

  const currentLevel = match[1].length;
  const matchLen = match[0].length;

  let newPrefix: string;
  if (currentLevel <= 2) {
    newPrefix = `${"#".repeat(currentLevel + 1)} `;
  } else if (currentLevel === 3) {
    newPrefix = "";
  } else {
    newPrefix = "# ";
  }

  view.dispatch({
    changes: { from: line.from, to: line.from + matchLen, insert: newPrefix },
    userEvent: "format.heading",
  });

  view.focus();
  return true;
}

/** Which block construct the caret's line is, for menu check marks. */
export type BlockType =
  | { kind: "paragraph" }
  | { kind: "heading"; level: number }
  | { kind: "quote" }
  | { kind: "bullet-list" }
  | { kind: "numbered-list" }
  | { kind: "task-list" };

const QUOTE_PREFIX = /^(\s*(?:>\s*)*)/;
const HEADING_MARKER = /^(#{1,6})\s+/;
const TASK_MARKER = /^[-*+]\s+\[[ xX]\]\s+/;
const BULLET_MARKER = /^[-*+]\s+/;
const NUMBERED_MARKER = /^\d{1,9}[.)]\s+/;

/** Splits a line into its blockquote chain and the body the block markers live on. */
function splitQuote(text: string): { quote: string; body: string } {
  const quote = QUOTE_PREFIX.exec(text)?.[1] ?? "";
  return { quote, body: text.slice(quote.length) };
}

/** Removes heading and list markers from a line body. */
function stripBlockMarkers(body: string): string {
  return body
    .replace(HEADING_MARKER, "")
    .replace(TASK_MARKER, "")
    .replace(BULLET_MARKER, "")
    .replace(NUMBERED_MARKER, "");
}

export function blockTypeOfLine(text: string): BlockType {
  const { quote, body } = splitQuote(text);
  if (quote.trim()) return { kind: "quote" };
  const heading = HEADING_MARKER.exec(body);
  if (heading) return { kind: "heading", level: heading[1].length };
  if (TASK_MARKER.test(body)) return { kind: "task-list" };
  if (BULLET_MARKER.test(body)) return { kind: "bullet-list" };
  if (NUMBERED_MARKER.test(body)) return { kind: "numbered-list" };
  return { kind: "paragraph" };
}

export function blockTypeAt(state: EditorState, pos: number): BlockType {
  return blockTypeOfLine(state.doc.lineAt(pos).text);
}

function selectedLines(state: EditorState): { from: number; to: number; text: string }[] {
  const seen = new Set<number>();
  const lines: { from: number; to: number; text: string }[] = [];
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number++) {
      if (seen.has(number)) continue;
      seen.add(number);
      lines.push(state.doc.line(number));
    }
  }
  return lines;
}

/** Rewrites every selected line; `index` is its offset inside the selection. */
function rewriteLines(
  view: EditorView,
  transform: (text: string, index: number) => string,
): boolean {
  const { state } = view;
  const changes: { from: number; to: number; insert: string }[] = [];
  selectedLines(state).forEach((line, index) => {
    const next = transform(line.text, index);
    if (next !== line.text) {
      changes.push({ from: line.from, to: line.to, insert: next });
    }
  });
  if (changes.length === 0) return false;
  view.dispatch({ changes, userEvent: "format.block" });
  view.focus();
  return true;
}

export function toggleInlineMath(view: EditorView): boolean {
  return toggleInlineFormat(view, "math");
}

/** Comments have no grammar node, so this wraps/unwraps `%%…%%` directly. */
export function formatComment(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const wrapping =
    state.sliceDoc(Math.max(0, from - 2), from) === "%%" &&
    state.sliceDoc(to, Math.min(state.doc.length, to + 2)) === "%%";
  if (!wrapping) return wrapSelection(view, "%%");
  view.dispatch({
    changes: [
      { from: from - 2, to: from, insert: "" },
      { from: to, to: to + 2, insert: "" },
    ],
    selection: EditorSelection.single(from - 2, to - 2),
    userEvent: "format.unwrap",
  });
  view.focus();
  return true;
}

export function setHeading(
  view: EditorView,
  level: 1 | 2 | 3 | 4 | 5 | 6,
): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    return `${quote}${"#".repeat(level)} ${stripBlockMarkers(body)}`;
  });
}

export function setBody(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    return `${quote}${stripBlockMarkers(body)}`;
  });
}

export function toggleBulletList(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    if (BULLET_MARKER.test(body) && !TASK_MARKER.test(body)) {
      return `${quote}${body.replace(BULLET_MARKER, "")}`;
    }
    return `${quote}- ${stripBlockMarkers(body)}`;
  });
}

export function toggleNumberedList(view: EditorView): boolean {
  return rewriteLines(view, (text, index) => {
    const { quote, body } = splitQuote(text);
    if (NUMBERED_MARKER.test(body)) {
      return `${quote}${body.replace(NUMBERED_MARKER, "")}`;
    }
    return `${quote}${index + 1}. ${stripBlockMarkers(body)}`;
  });
}

export function toggleTaskList(view: EditorView): boolean {
  return rewriteLines(view, (text) => {
    const { quote, body } = splitQuote(text);
    if (TASK_MARKER.test(body)) {
      return `${quote}${body.replace(TASK_MARKER, "- ")}`;
    }
    return `${quote}- [ ] ${stripBlockMarkers(body)}`;
  });
}

export function toggleQuote(view: EditorView): boolean {
  const allQuoted = selectedLines(view.state).every((line) =>
    /^\s*>/.test(line.text),
  );
  return rewriteLines(view, (text) =>
    allQuoted ? text.replace(/^(\s*)>\s?/, "$1") : `> ${text}`,
  );
}
