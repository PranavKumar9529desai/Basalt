import type { Text } from "@codemirror/state";

/** End offset of a closed frontmatter block at byte 0, else 0. Bounded scan. */
function frontmatterEnd(doc: Text): number {
  if (doc.lines < 2 || doc.line(1).text.trim() !== "---") return 0;
  const last = Math.min(doc.lines, 200);
  for (let lineNumber = 2; lineNumber <= last; lineNumber += 1) {
    const text = doc.line(lineNumber).text.trim();
    if (text === "---" || text === "...") return doc.line(lineNumber).to;
  }
  return 0;
}

/**
 * First position a note's content owns: after a closed frontmatter block and
 * the blank lines that follow it, else 0. The frontmatter widget replaces the
 * block (`reveal: "never"`), so any caret inside it is invisible — typing
 * there inserts into the YAML and breaks the block.
 */
export function bodyStart(doc: Text): number {
  const end = frontmatterEnd(doc);
  if (end === 0) return 0;
  let pos = Math.min(end + 1, doc.length);
  while (pos < doc.length) {
    const line = doc.lineAt(pos);
    if (line.text.trim() !== "") break;
    pos = Math.min(line.to + 1, doc.length);
  }
  return pos;
}
