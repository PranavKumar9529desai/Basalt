import { moveLineDown, moveLineUp } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { foldLess, foldMore, toggleFoldTargets } from "@workspace/editor";
import {
  getActiveView,
  registerEditorCommands,
  type EditorCommandDef,
} from "./editorCommandContext";

/** Join the cursor line (or every selected line) into one space-separated line. */
function joinSelectedLines(view: EditorView): boolean {
  const doc = view.state.doc;
  const first = doc.lineAt(view.state.selection.main.from);
  if (first.number >= doc.lines) return false;
  const { to } = view.state.selection.main;
  const last =
    to > first.from && doc.lineAt(to).number > first.number
      ? doc.lineAt(to)
      : doc.line(first.number + 1);
  const joined = doc
    .sliceString(first.from, last.to)
    .split("\n")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" ");
  view.dispatch({
    changes: { from: first.from, to: last.to, insert: joined },
    selection: { anchor: first.from + joined.length },
  });
  return true;
}

const foldAndLineCommands: EditorCommandDef[] = [
  {
    id: "editor:toggle-fold",
    name: "Toggle fold",
    category: "Editor",
    allowPreview: true,
    callback: () => {
      const view = getActiveView();
      if (view) toggleFoldTargets(view);
    },
  },
  {
    id: "editor:fold-more",
    name: "Fold more",
    category: "Editor",
    allowPreview: true,
    callback: () => {
      const view = getActiveView();
      if (view) foldMore(view);
    },
  },
  {
    id: "editor:fold-less",
    name: "Fold less",
    category: "Editor",
    allowPreview: true,
    callback: () => {
      const view = getActiveView();
      if (view) foldLess(view);
    },
  },
  {
    id: "editor:move-line-up",
    name: "Move line up",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) moveLineUp(view);
    },
  },
  {
    id: "editor:move-line-down",
    name: "Move line down",
    category: "Editor",
    callback: () => {
      const view = getActiveView();
      if (view) moveLineDown(view);
    },
  },
  {
    id: "editor:join-lines",
    name: "Join lines",
    category: "Editor",
    available: () => {
      const view = getActiveView();
      return (
        view !== null &&
        view.state.doc.lineAt(view.state.selection.main.from).number <
          view.state.doc.lines
      );
    },
    callback: () => {
      const view = getActiveView();
      if (view) joinSelectedLines(view);
    },
  },
];

/** Registers the fold and line commands once, under the shared editor guard. */
export function registerEditorFoldLineCommands(): void {
  registerEditorCommands(foldAndLineCommands);
}
