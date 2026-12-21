import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import type { EditorState } from "@codemirror/state";
import { parseListLine } from "./block-markers";
import { TASK_CHECKBOX_TOKEN } from "./task-signifiers";

/**
 * Task-line detector — the Obsidian Tasks parity trigger. The composer reads
 * `taskLineAt` on every update; the first typed stroke in a task line's
 * description opens the task-metadata cascade, once per line visit.
 *
 * The line does not have to stay empty: the deferred open must survive the
 * user typing the description first. The caret only has to sit outside the
 * checkbox (`[ ]`), in the description position — the same rule the Obsidian
 * Tasks suggestor uses (`cursorIsInTaskLineDescription`). Opening a picker
 * while the caret is inside `[ ]` traps the keystrokes meant for the task text.
 */

/** Index of the checkbox's closing `]` on the line, or null when the line has
 *  no task checkbox. */
function checkboxCloseIndex(lineText: string): number | null {
  const parsed = parseListLine(lineText);
  if (!parsed.isList) return null;
  const checkboxStart = parsed.markerFrom + parsed.markerText.length;
  const checkbox = TASK_CHECKBOX_TOKEN.exec(lineText.slice(checkboxStart));
  if (!checkbox || checkbox.index !== 0) return null;
  return checkboxStart + checkbox[0].length - 1;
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

/** The caret's line when it is a task line and the caret is outside the
 *  checkbox, outside code. */
export function taskLineAt(state: EditorState): number | null {
  const pos = state.selection.main.head;
  if (!caretOutsideCheckbox(state, pos)) return null;
  if (isInsideCodeBlock(state, pos)) return null;
  return state.doc.lineAt(pos).number;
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
