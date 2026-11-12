import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { type EditorState } from "@codemirror/state";

/**
 * Fresh-task detector — the Obsidian Tasks "type `- [ ]`, get the picker"
 * trigger. The composer reads `freshTaskLineAt` on every update; a fresh line
 * opens the task-metadata cascade once per entry.
 *
 * "Fresh" = the caret line is an empty todo checkbox (`- [ ]`, `* [ ]`,
 * `1. [ ]`, indented, blockquote) with only whitespace after the marker —
 * i.e. a brand-new task that has not been given a description yet.
 */
const FRESH_TASK_RE = /^\s*(?:[-*]|\d+\.) \[ \]\s*$/;

export function freshTaskLineAt(state: EditorState): number | null {
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  if (line.length === 0 || !FRESH_TASK_RE.test(line.text)) return null;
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
