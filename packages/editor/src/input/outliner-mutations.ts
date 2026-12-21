// Outliner list mutations — pure per-line prefix planning for the outliner
// keymap. The keymap turns each line-local edit into a document change, so
// CodeMirror maps selections through the edit instead of the command
// rebuilding a whole block of text.
import { parseListLine } from "./block-markers";

/**
 * Replace `[from, to)` of one line with `insert`. Offsets are line-local and
 * already relative to the line start, not to the document.
 */
export interface LineEdit {
  from: number;
  to: number;
  insert: string;
}

/** Character width one dedent step removes when the indent is spaces. */
function dedentWidth(indentUnit: string, tabSize: number): number {
  if (indentUnit === "\t") return Math.max(1, tabSize);
  return Math.max(1, indentUnit.length);
}

/**
 * Insert the configured indent unit after the blockquote chain of one line.
 * Blank and quote-only lines keep their position so a subtree keeps its shape.
 */
export function planIndentLine(
  text: string,
  indentUnit: string,
  tabSize: number,
): LineEdit | null {
  const parsed = parseListLine(text, tabSize);
  if (text.slice(parsed.quotePrefix.length).trim() === "") return null;
  const at = parsed.quotePrefix.length;
  return { from: at, to: at, insert: indentUnit };
}

/**
 * Remove one indent level from the whitespace after the blockquote chain.
 * The quote markers themselves stay put: `> - a` dedents to itself, not to
 * `- a`.
 */
export function planDedentLine(
  text: string,
  indentUnit: string,
  tabSize: number,
): LineEdit | null {
  const parsed = parseListLine(text, tabSize);
  const { indent } = parsed;
  if (indent.length === 0) return null;
  if (text.slice(parsed.quotePrefix.length + indent.length).trim() === "") {
    return null;
  }
  const from = parsed.quotePrefix.length;
  if (indent.startsWith("\t")) return { from, to: from + 1, insert: "" };
  if (indent.endsWith("\t")) {
    const tabFrom = from + indent.length - 1;
    return { from: tabFrom, to: tabFrom + 1, insert: "" };
  }
  const spaces = /^ */.exec(indent)?.[0].length ?? 0;
  if (spaces === 0) return null;
  const width = Math.min(spaces, dedentWidth(indentUnit, tabSize));
  return { from, to: from + width, insert: "" };
}

/** Minimal line shape `subtreeEndLine` needs; CodeMirror's `Text` satisfies it. */
export interface LineSource {
  readonly lines: number;
  line(n: number): { readonly text: string };
}

/**
 * Last line (1-based) of the subtree rooted at `startLine`: following lines
 * with the same blockquote depth and a strictly deeper indent. Blank lines and
 * quote-only lines (`>`, `> `) join only when a deeper line follows, so one
 * forward pass decides the range instead of rescanning the rest of the
 * document per blank line.
 */
export function subtreeEndLine(
  doc: LineSource,
  startLine: number,
  tabSize: number,
): number {
  const root = parseListLine(doc.line(startLine).text, tabSize);
  let end = startLine;
  for (let n = startLine + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (text.trim() === "") continue;
    const parsed = parseListLine(text, tabSize);
    if (
      parsed.quoteDepth === root.quoteDepth &&
      !parsed.isList &&
      parsed.isEmptyContent
    ) {
      continue;
    }
    if (
      parsed.quoteDepth !== root.quoteDepth ||
      parsed.indentColumns <= root.indentColumns
    ) {
      break;
    }
    end = n;
  }
  return end;
}
