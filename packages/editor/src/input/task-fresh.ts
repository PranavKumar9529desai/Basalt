import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { type EditorState } from "@codemirror/state";
import { TASK_CHECKBOX_TOKEN } from "./task-signifiers";

/**
 * Fresh-task detector — the Obsidian Tasks "type `- [ ]`, get the picker"
 * trigger. The composer reads `freshTaskLineAt` on every update; a fresh line
 * opens the task-metadata cascade once per entry.
 *
 * "Fresh" = the caret line is an empty todo checkbox (`- [ ]`, `* [ ]`,
 * `1. [ ]`, indented) with only whitespace after the marker, and the caret is
 * **outside** the checkbox — in the description position. The
 * Obsidian Tasks suggestor uses the same rule (`cursorIsInTaskLineDescription`:
 * the cursor must be at or after the space that follows the closing `]`);
 * opening a picker while the caret sits inside `[ ]` traps the keystrokes
 * meant for the task text.
 */
const FRESH_TASK_RE = /^\s*(?:[-*]|\d+\.) \[ \]\s*$/;

const LIST_PREFIX = /^\s*(?:[-*]|\d+\.) /;

/** Index of the checkbox's closing `]` on the line, or null when the line has
 *  no task checkbox. */
function checkboxCloseIndex(lineText: string): number | null {
  const prefix = LIST_PREFIX.exec(lineText);
  if (!prefix) return null;
  const checkbox = lineText.slice(prefix[0].length).match(TASK_CHECKBOX_TOKEN);
  if (!checkbox || checkbox.index !== 0) return null;
  return prefix[0].length + checkbox[0].length - 1;
}

/** The caret sits after the checkbox, in the description position. */
export function caretOutsideCheckbox(
  state: EditorState,
  pos: number,
): boolean {
  const line = state.doc.lineAt(pos);
  const close = checkboxCloseIndex(line.text);
  if (close === null) return false;
  return pos - line.from > close;
}

export function freshTaskLineAt(state: EditorState): number | null {
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  if (line.length === 0 || !FRESH_TASK_RE.test(line.text)) return null;
  if (!caretOutsideCheckbox(state, pos)) return null;
  if (isInsideCodeBlock(state, pos)) return null;
  return line.number;
}

/** Is `pos` inside a fenced/indented code block? (Checkboxes and task
 *  signifiers there are code, not tasks — a ```tasks fence included, whose
 *  rows belong to another file.) */
export function isInsideCodeBlock(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
  while (node) {
    if (node.name.includes("Code")) return true;
    node = node.parent;
  }
  return false;
}
