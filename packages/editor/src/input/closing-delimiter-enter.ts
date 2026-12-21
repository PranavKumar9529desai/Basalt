import type { EditorState, StateCommand } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { listContinueEnterSpec } from "./list-editing";

/**
 * Closing runs an auto-pair leaves after the caret: `==` (highlight), `**` /
 * `__` / `*` / `_` (bold/italic), backticks, `]]` (wikilink), and the native
 * closeBrackets pairs. Enter with the caret in front of one must end the line
 * after it: splitting there strands the pair on the next line, and a stranded
 * `==` is a setext underline that turns the paragraph above into a heading.
 *
 * The list is deliberately its own table: the auto-pair sources
 * (`input/delimiter-engine.ts`, `input/markdown-pair-deletion.ts`) describe
 * editing pairs, not "what may follow a caret at end of line".
 */
const CLOSING_RUNS: Record<string, true> = {
  "==": true,
  "**": true,
  "__": true,
  "~~": true,
  "$$": true,
  "%%": true,
  "]]": true,
  "*": true,
  "_": true,
  "`": true,
  "]": true,
  ")": true,
  "}": true,
  '"': true,
  "'": true,
};

/** A caret inside a table row belongs to table cell navigation. */
function insideTable(state: EditorState, head: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(head, -1);
  while (node) {
    if (node.name === "Table") return true;
    node = node.parent;
  }
  return false;
}

/** End of the line when it holds nothing but a closing run after `head`. */
function closingRunEnd(state: EditorState, head: number): number | null {
  const line = state.doc.lineAt(head);
  const rest = state.sliceDoc(head, line.to).replace(/[ \t]+$/, "");
  return Object.prototype.hasOwnProperty.call(CLOSING_RUNS, rest)
    ? line.to
    : null;
}

/**
 * Run `command` as if the caret sat at `at` (the line end), then apply its
 * change to the live state. The command builds its transaction from the
 * shifted state, so that transaction cannot be dispatched as-is.
 */
function runFromLineEnd(
  view: EditorView,
  at: number,
  command: StateCommand,
): boolean {
  const shifted = view.state.update({ selection: { anchor: at } }).state;
  let ran = false;
  command({
    state: shifted,
    dispatch: (tr) => {
      ran = true;
      view.dispatch({
        changes: tr.changes,
        selection: tr.newSelection,
        scrollIntoView: true,
        userEvent: "input",
      });
    },
  });
  return ran;
}

export const closingDelimiterEnterKeymap: KeyBinding[] = [
  {
    key: "Enter",
    run(view) {
      const { state } = view;
      if (state.readOnly || view.composing) return false;
      if (completionStatus(state) === "active") return false;
      if (state.selection.ranges.length !== 1) return false;
      const range = state.selection.main;
      if (!range.empty) return false;
      if (insideTable(state, range.head)) return false;
      const at = closingRunEnd(state, range.head);
      if (at === null) return false;

      // Continue lists and blockquotes from the line end with Basalt's own
      // logic, exactly as Enter does there (custom tasks, ordered tasks and
      // quote prefixes included). The spec is computed against the shifted
      // state and dispatched once, so a plain paragraph emits no stray
      // selection transaction and a list item undoes in one step. It declines
      // inside code/HTML, and the default newline command (indentation, brace
      // handling) takes over.
      const shifted = state.update({ selection: { anchor: at } }).state;
      const listSpec = listContinueEnterSpec(shifted);
      if (listSpec) {
        view.dispatch({
          ...listSpec,
          userEvent: "input.type",
          scrollIntoView: true,
        });
        return true;
      }
      return runFromLineEnd(view, at, insertNewlineAndIndent);
    },
  },
];
