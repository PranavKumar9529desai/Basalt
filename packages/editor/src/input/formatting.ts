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
export const HIGHLIGHT_COLOR_BY_EMOJI: Record<string, string> = {
  "🔴": "red",
  "🟥": "red",
  "🟠": "orange",
  "🟧": "orange",
  "🟡": "yellow",
  "🟨": "yellow",
  "🟢": "green",
  "🟩": "green",
  "🔵": "blue",
  "🟦": "blue",
  "🟣": "purple",
  "🟪": "purple",
};

export const COLOR_EMOJIS = [
  "🔴",
  "🟥",
  "🟠",
  "🟧",
  "🟡",
  "🟨",
  "🟢",
  "🟩",
  "🔵",
  "🟦",
  "🟣",
  "🟪",
];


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
      const afterMark = state.sliceDoc(openingTo, openingTo + 4);
      for (const emoji of COLOR_EMOJIS) {
        if (afterMark.startsWith(emoji)) {
          openingTo += emoji.length;
          break;
        }
      }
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

export function formatHighlight(
  view: EditorView,
  colorMarker?: string,
): boolean {
  if (colorMarker) {
    const sel = view.state.selection.main;
    const trimmed = trimSelectionBounds(view.state.doc, sel.from, sel.to);
    const enclosing = findEnclosingFormatNode(
      view.state,
      trimmed.from,
      trimmed.to,
      INLINE_FORMATS.highlight,
    );
    if (enclosing) {
      // Node already highlighted: swap the color emoji or insert it
      const sliceAfterDelim = view.state.sliceDoc(enclosing.from + 2, enclosing.from + 5);
      let existingEmojiLen = 0;
      for (const emoji of COLOR_EMOJIS) {
        if (sliceAfterDelim.startsWith(emoji)) {
          existingEmojiLen = emoji.length;
          break;
        }
      }
      view.dispatch({
        changes: {
          from: enclosing.from + 2,
          to: enclosing.from + 2 + existingEmojiLen,
          insert: colorMarker,
        },
        userEvent: "format.highlightColor",
      });
      view.focus();
      return true;
    }
    return toggleInlineFormat(view, "highlight", `==${colorMarker}`, "==");
  }
  return toggleInlineFormat(view, "highlight");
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
