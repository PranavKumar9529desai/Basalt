import type { KeyBinding } from "@codemirror/view";
import { EditorSelection } from "@codemirror/state";

const MULTI_CHAR_PAIRS: Array<{ open: string; close: string }> = [
  { open: "```", close: "```" },
  { open: "**", close: "**" },
  { open: "~~", close: "~~" },
  { open: "==", close: "==" },
  { open: "$$", close: "$$" },
  { open: "%%", close: "%%" },
  { open: "[[", close: "]]" },
  { open: "*", close: "*" },
  { open: "_", close: "_" },
  { open: "`", close: "`" },
];

/**
 * Custom Backspace keybinding for multi-character markdown delimiter pairs.
 * Deletes both delimiters atomically if the cursor is positioned between them.
 * Sits in the keymap stack right before `closeBracketsKeymap`.
 */
export const markdownPairDeletionKeymap: KeyBinding[] = [
  {
    key: "Backspace",
    run: (view) => {
      const { state } = view;
      if (state.readOnly) return false;

      // Only delete empty pairs when there is no active non-empty selection
      if (state.selection.ranges.some((r) => !r.empty)) return false;

      let matched = false;
      const tr = state.changeByRange((range) => {
        const pos = range.from;
        const doc = state.doc;

        for (const pair of MULTI_CHAR_PAIRS) {
          const openLen = pair.open.length;
          const closeLen = pair.close.length;
          if (pos < openLen || pos + closeLen > doc.length) continue;

          const before = doc.sliceString(pos - openLen, pos);
          const after = doc.sliceString(pos, pos + closeLen);

          if (before === pair.open && after === pair.close) {
            matched = true;
            return {
              changes: { from: pos - openLen, to: pos + closeLen },
              range: EditorSelection.cursor(pos - openLen),
            };
          }
        }
        return { range };
      });

      if (matched) {
        view.dispatch(tr, {
          userEvent: "delete.backward",
          scrollIntoView: true,
        });
        return true;
      }
      return false;
    },
  },
];
