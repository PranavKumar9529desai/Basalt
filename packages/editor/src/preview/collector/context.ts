/**
 * Live Preview — walk context construction (ADR-012).
 */
import type { EditorState } from "@codemirror/state";
import { searchHighlightRanges } from "../../search/find-unfold";
import { deriveRevealContext } from "../reveal-policy";
import type { DecorationContext } from "../types";

/**
 * Build the shared `DecorationContext` for one decoration walk. The active
 * line is derived from the current selection; `fullyRendered` (reading mode)
 * forces it to null so mark-hiding, heading-7, and other reveal logic always
 * render the rich presentation (see render-mode.ts).
 *
 * Focus is part of the gate: a blurred pane keeps the rendered presentation
 * (Obsidian reads `hasFocus ? selection.ranges : []`), which is the same
 * contract the block-widget caret reveal already enforces in
 * `block-widgets/probe.ts`. Without it, a background split would reveal raw
 * markdown whenever a selection happens to sit under it.
 *
 * `reveal` is the unified snapshot for the same walk: it adds active
 * find/search matches (already scoped to `window`) on top of focus and the
 * live selection, so a search hit can reveal concealed syntax through
 * `isRevealed` without a separate unfold pass.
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
    // ADR-061: Active line requires focus, a collapsed selection, and no
    // active pointer hold. Selecting a multi-character or multi-line range
    // leaves all lines in rendered preview presentation, eliminating geometry
    // churn during drag selection.
    activeLine:
      hasFocus && !fullyRendered && state.selection.main.empty && !pointerHold
        ? (() => {
            const l = doc.lineAt(headPos);
            return { from: l.from, to: l.to, number: l.number };
          })()
        : null,
    headPos,
    state,
    codeBlockRanges: [],
    reveal: deriveRevealContext(state, {
      hasFocus,
      searchHighlightRanges: searchHighlightRanges(state, window),
    }),
  };
}
