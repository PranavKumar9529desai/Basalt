// ---------------------------------------------------------------------------
// Outliner list mutations — pure text operations for the outliner keymap
// (outliner-keymap.ts). Operate on the raw source lines of a list item's
// subtree: string in, string out, null when nothing changed. No CM6
// dependency.
//
// Indent unit is 4 spaces: a nested item must sit at or past its parent's
// content column ("- " = 2, "1. " = 3, "10. " = 4) to nest under the
// CommonMark parser, so 4 is the smallest unit that nests under every
// marker the editor recognizes.
// ---------------------------------------------------------------------------

/** One indent level — see module comment. */
const INDENT_UNIT = "    ";

/** Blockquote markers ("> ", "> > ", indented up to 3) — indent goes after
 * the prefix, never before it (4+ leading spaces would turn the line into
 * an indented code block). */
const QUOTE_PREFIX_RE = /^([ \t]*(?:>[ \t]?)+)/;

function indentLine(line: string): string {
  const prefix = QUOTE_PREFIX_RE.exec(line)?.[0] ?? "";
  const rest = line.slice(prefix.length);
  if (rest.trim() === "") return line; // blank / quote-only lines stay put
  return `${prefix}${INDENT_UNIT}${rest}`;
}

function dedentLine(line: string): string {
  const prefix = QUOTE_PREFIX_RE.exec(line)?.[0] ?? "";
  return prefix + line.slice(prefix.length).replace(/^(?:\t| {1,4})/, "");
}

/** Prepend one indent level to every non-blank line of a subtree block. */
export function indentSubtree(text: string): string | null {
  const out = text
    .split("\n")
    .map(indentLine)
    .join("\n");
  return out === text ? null : out;
}

/** Remove one indent level (up to 4 spaces or one tab) from every line. */
export function dedentSubtree(text: string): string | null {
  const out = text
    .split("\n")
    .map(dedentLine)
    .join("\n");
  return out === text ? null : out;
}
