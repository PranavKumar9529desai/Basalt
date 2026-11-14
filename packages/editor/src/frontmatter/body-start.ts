import type { Text } from "@codemirror/state";

/**
 * First position a note's content owns: after a closed frontmatter block and
 * the blank lines that follow it, else 0. The frontmatter widget replaces the
 * block (`reveal: "never"`), so any caret inside it is invisible — typing
 * there inserts into the YAML and breaks the block.
 *
 * Fence matching mirrors `syntax/frontmatter.ts`: exact `---` at byte 0,
 * closed by an exact `---` or `...` line, with no line cap.
 */
export function bodyStart(doc: Text): number {
  if (doc.lines < 2 || doc.line(1).text !== "---") return 0;
  let end = 0;
  for (let lineNumber = 2; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    if (line.text === "---" || line.text === "...") {
      end = line.to;
      break;
    }
  }
  if (end === 0) return 0;
  let pos = Math.min(end + 1, doc.length);
  while (pos < doc.length) {
    const line = doc.lineAt(pos);
    if (line.text.trim() !== "") break;
    pos = Math.min(line.to + 1, doc.length);
  }
  return pos;
}
