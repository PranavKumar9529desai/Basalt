/**
 * UI probes: `context_menu_open`.
 *
 * The editor context menu is React state driven by the editor's own
 * `contextmenu` handler, so there is nothing to read back from a store — the
 * probe opens it through that same handler, which is the only way to see the
 * menu the user sees (icons, rows, enablement) without a pointer.
 */
import type { EditorView } from "@codemirror/view";
import { requireView } from "./preview";

export interface ContextMenuOpenPayload {
  path: string;
  /** Selection the menu was opened with — what its `when` rows gate on. */
  selection: { from: number; to: number; text: string };
  /** True when the editor's handler ran (it cancels the DOM event). */
  handled: boolean;
  /** Viewport point the menu anchors to. */
  point: { x: number; y: number };
}

/** Select the word under the caret, the state a double-click leaves behind. */
function selectWordAt(view: EditorView): void {
  const pos = view.state.selection.main.head;
  const word = view.state.wordAt(pos);
  if (!word) return;
  view.dispatch({ selection: { anchor: word.from, head: word.to } });
}

export function contextMenuOpen(args: {
  path?: string;
  line?: number;
  column?: number;
  selectWord?: boolean;
}): ContextMenuOpenPayload {
  const { path, view } = requireView("context_menu_open", args.path);
  const doc = view.state.doc;

  if (args.line !== undefined) {
    const lineNumber = Math.trunc(args.line);
    if (!Number.isFinite(lineNumber) || lineNumber < 1 || lineNumber > doc.lines) {
      throw new Error(
        `context_menu_open: line ${args.line} is outside 1..${doc.lines} in ${path}`,
      );
    }
    const line = doc.line(lineNumber);
    const column = Math.max(1, Math.trunc(args.column ?? 1));
    const head = Math.min(line.to, line.from + column - 1);
    view.dispatch({ selection: { anchor: head }, scrollIntoView: true });
  }
  if (args.selectWord) selectWordAt(view);

  const selection = view.state.selection.main;
  const coords = view.coordsAtPos(selection.head);
  const point = {
    x: Math.round(coords ? coords.left + 2 : 0),
    y: Math.round(coords ? (coords.top + coords.bottom) / 2 : 0),
  };

  // The editor's own handler cancels the event and publishes the menu state —
  // dispatching here exercises that path instead of duplicating it.
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: point.x,
    clientY: point.y,
    button: 2,
    buttons: 2,
  });
  const handled = view.contentDOM.dispatchEvent(event) === false;

  return {
    path,
    selection: {
      from: selection.from,
      to: selection.to,
      text: doc.sliceString(selection.from, selection.to),
    },
    handled,
    point,
  };
}
