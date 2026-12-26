import { moveLineDown, moveLineUp } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { foldLess, foldMore, toggleFoldTargets } from "@workspace/editor";
import type { CommandDeclaration } from "@workspace/commands/pure";
import {
  getActiveView,
  onActiveView,
  editorCommandDeclarations,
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

const foldAndLineCommands: readonly EditorCommandDef[] = Object.freeze([
  {
    id: "editor:toggle-fold",
    name: "Toggle fold",
    category: "Editor",
    allowPreview: true,
    callback: onActiveView(toggleFoldTargets),
  },
  {
    id: "editor:fold-more",
    name: "Fold more",
    category: "Editor",
    allowPreview: true,
    callback: onActiveView(foldMore),
  },
  {
    id: "editor:fold-less",
    name: "Fold less",
    category: "Editor",
    allowPreview: true,
    callback: onActiveView(foldLess),
  },
  {
    id: "editor:move-line-up",
    name: "Move line up",
    category: "Editor",
    callback: onActiveView(moveLineUp),
  },
  {
    id: "editor:move-line-down",
    name: "Move line down",
    category: "Editor",
    callback: onActiveView(moveLineDown),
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
    callback: onActiveView(joinSelectedLines),
  },
]);

export function editorFoldLineCommandDeclarations(): CommandDeclaration[] {
  return editorCommandDeclarations(foldAndLineCommands);
}
