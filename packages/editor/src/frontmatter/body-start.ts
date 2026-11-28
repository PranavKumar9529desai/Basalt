import type { Text } from "@codemirror/state";
import { frontmatterBounds } from "@workspace/editor/pure";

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
  const bounds = frontmatterBounds(doc.toString());
  if (!bounds) return 0;
  let pos = bounds.bodyStart;
  while (pos < doc.length) {
    const line = doc.lineAt(pos);
    if (line.text.trim() !== "") break;
    pos = Math.min(line.to + 1, doc.length);
  }
  return pos;
}
