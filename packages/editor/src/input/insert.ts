import type { EditorView } from "@codemirror/view";

/**
 * Block insertion for the context menu's Insert submenu. Each helper writes one
 * markdown block at the caret and leaves the caret where typing continues.
 */

const TABLE = "|  |  |\n| --- | --- |\n|  |  |";
const CALLOUT = "> [!note]\n> ";
const CODE_BLOCK = "```\n\n```";
const MATH_BLOCK = "$$\n\n$$";

/** Inserts at the end of the caret's line, separated by a blank line when the
 *  line already has content. */
function insertBlock(view: EditorView, block: string, caretOffset: number): boolean {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const gap = line.text.trim() ? "\n\n" : "";
  view.dispatch({
    changes: { from: line.to, insert: gap + block },
    selection: { anchor: line.to + gap.length + caretOffset },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function insertTable(view: EditorView): boolean {
  return insertBlock(view, TABLE, 2);
}

export function insertCallout(view: EditorView): boolean {
  return insertBlock(view, CALLOUT, CALLOUT.length);
}

/** Reference at the caret, definition appended at the end of the note. */
export function insertFootnote(view: EditorView): boolean {
  const { state } = view;
  const used = state.doc.toString().match(/\[\^(\d+)\]/g) ?? [];
  const next =
    used.reduce((max, ref) => Math.max(max, Number(ref.slice(2, -1))), 0) + 1;
  const reference = `[^${next}]`;
  const definition = `\n\n[^${next}]: `;
  const { head } = state.selection.main;
  const end = state.doc.length;
  view.dispatch({
    changes: [
      { from: head, insert: reference },
      { from: end, insert: definition },
    ],
    selection: { anchor: end + reference.length + definition.length },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function insertHorizontalRule(view: EditorView): boolean {
  const rule = "---";
  return insertBlock(view, rule, rule.length);
}

export function insertCodeBlock(view: EditorView): boolean {
  return insertBlock(view, CODE_BLOCK, 4);
}

export function insertMathBlock(view: EditorView): boolean {
  return insertBlock(view, MATH_BLOCK, 3);
}
