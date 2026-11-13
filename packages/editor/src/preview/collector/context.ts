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
  pointerHold = false,
  window: { from: number; to: number } = { from: 0, to: state.doc.length },
): DecorationContext {
  const doc = state.doc;
  return {
    window,
    hasFocus,
    // ADR-061: Active line requires collapsed selection and no active pointer hold.
    // Selecting a multi-character or multi-line range leaves all lines in rendered
    // preview presentation, eliminating geometry churn during drag selection.
    activeLine:
      !fullyRendered && state.selection.main.empty && !pointerHold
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
