/**
 * Enter-based code-fence completion (Obsidian-style).
 *
 * When the caret is at the end of an unclosed opening fence line (` ``` ` or
 * ` ```python `) and Enter is pressed, the block is sealed: a blank content
 * line is inserted and the closing fence is written right below it, leaving
 * the caret on the blank content line.
 *
 * The seal fires on *Enter*, not on the third backtick. Intercepting the third
 * backtick used to jump the caret into the content area before a language tag
 * could be typed on the fence line (` ```python `), which produced the
 * "language ends up below the fence / blank-line gap" artifact.
 */
import type { EditorState } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";

/** 3+ backticks, optional language tag (` ```python ` or ` ``` python `). */
const FENCE_LINE = /^[ \t]{0,3}(`{3,})[^`\n]*$/;

/** Backtick count of a fence-delimiter line, or null when it isn't one. */
function fenceTickCount(text: string): number | null {
  const m = FENCE_LINE.exec(text);
  return m ? m[1].length : null;
}

/** Any fence line after `fromLine` that would close `openCount` backticks. */
function hasClosingFenceBelow(
  doc: EditorState["doc"],
  fromLine: number,
  openCount: number,
): boolean {
  for (let n = fromLine + 1; n <= doc.lines; n++) {
    const run = /^[ \t]{0,3}(`{3,})/.exec(doc.line(n).text);
    // A closing fence has no info string after the backtick run.
    if (
      run &&
      run[1].length >= openCount &&
      /^[ \t]*$/.test(doc.line(n).text.slice(run[0].length))
    ) {
      return true;
    }
  }
  return false;
}

/** An unclosed opener above this line makes the current line a *closing* fence. */
function hasOpenFenceAbove(doc: EditorState["doc"], lineNo: number): boolean {
  let delimiters = 0;
  for (let n = 1; n < lineNo; n++) {
    if (fenceTickCount(doc.line(n).text) !== null) delimiters++;
  }
  return delimiters % 2 === 1;
}

export const fencesKeymap: KeyBinding[] = [
  {
    key: "Enter",
    run: (view) => {
      const { state } = view;
      const main = state.selection.main;
      if (!main.empty) return false;

      const pos = main.head;
      const line = state.doc.lineAt(pos);
      // Only seal from the very end of the typed fence line.
      const lineEnd = line.to - (line.to - line.from > line.length ? 1 : 0);
      if (pos !== lineEnd) return false;

      if (!FENCE_LINE.test(line.text)) return false;
      const openCount = fenceTickCount(line.text) as number;
      if (hasClosingFenceBelow(state.doc, line.number, openCount)) return false;
      if (hasOpenFenceAbove(state.doc, line.number)) return false;

      // Replace the fence line's terminator with: newline + blank content line
      // + closing fence. Caret lands at the start of the blank content line.
      const hasBreak = line.to !== lineEnd;
      view.dispatch({
        changes: {
          from: lineEnd,
          to: hasBreak ? line.to : lineEnd,
          insert: "\n\n```" + (hasBreak ? "\n" : ""),
        },
        selection: { anchor: lineEnd + 1 },
      });
      return true;
    },
  },
];
