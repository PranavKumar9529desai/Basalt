import type { Text } from "@codemirror/state";
import type { FrontmatterBounds } from "@workspace/editor/pure";
import { strictFenceLineText } from "./fence-line";

const BOM = "\uFEFF";

/**
 * Whether `doc` starts with a strict opener followed by a line break. Mirrors
 * `hasFrontmatterOpener` without materializing the document string.
 */
export function hasTextFrontmatterOpener(doc: Text): boolean {
  if (doc.lines < 2) return false;
  const head = doc.line(1).text;
  const text = head.startsWith(BOM) ? head.slice(1) : head;
  return text === "---" || text === "---\r";
}

/**
 * Strict frontmatter bounds over CodeMirror `Text`, or `null` when no block is
 * well-formed. Matches `frontmatterBounds` line by line without converting
 * the document to a string; `maxLine` bounds how far the closer scan walks.
 */
export function textFrontmatterBounds(
  doc: Text,
  maxLine = doc.lines,
): FrontmatterBounds | null {
  if (!hasTextFrontmatterOpener(doc)) return null;
  const openEnd = doc.line(1).to + 1;
  const lastLine = Math.min(doc.lines - 1, maxLine);
  for (let lineNumber = 2; lineNumber <= lastLine; lineNumber++) {
    const line = doc.line(lineNumber);
    if (strictFenceLineText(line.text)) {
      return { openEnd, closeStart: line.from, bodyStart: line.to + 1 };
    }
  }
  return null;
}

/**
 * First position a note's content owns: after a closed frontmatter block and
 * the blank lines that follow it, else 0. The frontmatter widget replaces the
 * block (`reveal: "never"`), so any caret inside it is invisible — typing
 * there inserts into the YAML and breaks the block.
 *
 * Bounds come from the strict shared scanner: BOM and `...` accepted, padded
 * fences and four dashes rejected, a closer on the final line rejected. The
 * blank-line skip is caret UX; Rust `body_start` stops at the fence and
 * deliberately differs here.
 */
export function bodyStart(doc: Text): number {
  const bounds = textFrontmatterBounds(doc);
  if (!bounds) return 0;
  let pos = bounds.bodyStart;
  while (pos < doc.length) {
    const line = doc.lineAt(pos);
    if (line.text.trim() !== "") break;
    pos = Math.min(line.to + 1, doc.length);
  }
  return pos;
}
