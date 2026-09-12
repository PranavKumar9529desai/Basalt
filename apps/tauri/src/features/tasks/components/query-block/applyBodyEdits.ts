/**
 * Apply toolbar instruction edits to a ```tasks block body. The widget hands
 * the host the block's fence offsets (from = start of ```tasks line, to = end
 * of closing ``` line); the body spans the range between them. A normalized
 * `view.dispatch` is a history entry, so toolbar changes are undoable like any
 * text edit.
 */
import type { EditorView } from "@codemirror/view";
import {
  rewriteTaskQueryBody,
  type TaskQueryBodyEdits,
} from "@workspace/editor";

export function applyTaskQueryBodyEdits(
  view: EditorView,
  from: number,
  to: number,
  edits: TaskQueryBodyEdits,
): void {
  const start = view.state.doc.lineAt(from).to + 1;
  const end = view.state.doc.lineAt(to).from;
  if (start > end) return;
  const body = view.state.doc.sliceString(start, end);
  const next = rewriteTaskQueryBody(body, edits);
  if (next === body) return;
  view.dispatch({ changes: { from: start, to: end, insert: next } });
}