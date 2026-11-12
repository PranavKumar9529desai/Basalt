import type { EditorState } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";

/**
 * Closing runs an auto-pair leaves after the caret: `==` (highlight), `**` /
 * `__` / `*` / `_` (bold/italic), backticks, `]]` (wikilink), and the native
 * closeBrackets pairs. Enter with the caret in front of one must end the line
 * after it: splitting there strands the pair on the next line, and a stranded
 * `==` is a setext underline that turns the paragraph above into a heading.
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

/** End of the line when it holds nothing but a closing run after `head`. */
function closingRunEnd(state: EditorState, head: number): number | null {
  const line = state.doc.lineAt(head);
  const rest = state.sliceDoc(head, line.to).replace(/[ \t]+$/, "");
  return Object.prototype.hasOwnProperty.call(CLOSING_RUNS, rest)
    ? line.to
    : null;
}

export const closingDelimiterEnterKeymap: KeyBinding[] = [
  {
    key: "Enter",
    run(view) {
      const { state } = view;
      if (state.readOnly || view.composing) return false;
      if (state.selection.ranges.length !== 1) return false;
      const range = state.selection.main;
      if (!range.empty) return false;
      const at = closingRunEnd(state, range.head);
      if (at === null) return false;

      // Continue lists and blockquotes from the line end, exactly as Enter
      // does there. The command declines outside a markdown block (code,
      // HTML), where a plain newline is the whole job. Its transaction starts
      // from the shifted state, so rebuild it against the live one.
      const shifted = state.update({ selection: { anchor: at } }).state;
      let moved = false;
      insertNewlineContinueMarkup({
        state: shifted,
        dispatch: (tr) => {
          moved = true;
          view.dispatch({
            changes: tr.changes,
            selection: tr.newSelection,
            scrollIntoView: true,
            userEvent: "input",
          });
        },
      });
      if (moved) return true;
      view.dispatch({
        changes: { from: at, insert: state.lineBreak },
        selection: { anchor: at + state.lineBreak.length },
        scrollIntoView: true,
        userEvent: "input",
      });
      return true;
    },
  },
];
