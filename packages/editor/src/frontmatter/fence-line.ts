import type { Text } from "@codemirror/state";
import { strictFenceLine } from "@workspace/editor/pure";

/**
 * Bridge from a parsed line's text to the strict frontmatter fence grammar.
 * Lezer's `Line.text` keeps a trailing `\r`; CodeMirror's `Line.text` drops
 * it. Both spellings are classified by the one shared helper.
 */
export function strictFenceLineText(lineText: string): boolean {
  return strictFenceLine(
    lineText.endsWith("\r") ? lineText.slice(0, -1) : lineText,
  );
}

/** Classify `doc.line(lineNumber).text` with the shared helper. */
export function strictFenceLineAt(doc: Text, lineNumber: number): boolean {
  return strictFenceLineText(doc.line(lineNumber).text);
}
