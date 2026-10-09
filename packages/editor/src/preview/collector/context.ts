/**
 * Live Preview — walk context construction (ADR-012).
 */
import type { EditorState } from "@codemirror/state";
import type { DecorationContext } from "../types";

/**
 * Build the shared `DecorationContext` for one decoration walk. The active
 * line is derived from the current selection; `fullyRendered` (reading mode)
 * forces it to null so mark-hiding, heading-7, and other reveal logic always
 * render the rich presentation (see render-mode.ts).
 */
export function makeDecorationContext(
  state: EditorState,
  hasFocus: boolean,
  headPos: number,
  fullyRendered: boolean,
): DecorationContext {
  const doc = state.doc;
  return {
    // A stale focus flag must not hide syntax at the current caret position.
    // During typing, the empty selection is the authoritative active-line
    // signal; hiding a heading marker before the next input breaks DOM-to-doc
    // mapping and can insert the next character before `#`.
    activeLine:
      !fullyRendered && (hasFocus || state.selection.main.empty)
        ? (() => {
            const l = doc.lineAt(headPos);
            return { from: l.from, to: l.to, number: l.number };
          })()
        : null,
    headPos,
    state,
    codeBlockRanges: [],
  };
}
