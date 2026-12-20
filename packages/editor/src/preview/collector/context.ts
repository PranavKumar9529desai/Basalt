/**
 * Live Preview — walk context construction (ADR-012).
 */
import type { EditorState } from "@codemirror/state";
import {
  SEARCH_HIGHLIGHT_MARGIN,
  searchHighlightRanges,
} from "../../search/find-unfold";
import { deriveRevealContext } from "../reveal-policy";
import type { DecorationContext } from "../types";

/**
 * Build the shared `DecorationContext` for one decoration walk.
 *
 * Focus is part of the gate: a blurred pane keeps the rendered presentation
 * (Obsidian reads `hasFocus ? selection.ranges : []`), which is the same
 * contract the block-widget caret reveal already enforces in
 * `block-widgets/probe.ts`. Without it, a background split would reveal raw
 * markdown whenever a selection happens to sit under it.
 *
 * `reveal` is the unified snapshot for the same walk: it adds active
 * find/search matches (scoped to `window` plus the highlighter's margin) on top
 * of focus and the live selection, so a search hit can reveal concealed syntax
 * through `isRevealed` without a separate unfold pass.
 */
export function makeDecorationContext(
  state: EditorState,
  hasFocus: boolean,
  window: { from: number; to: number } = { from: 0, to: state.doc.length },
): DecorationContext {
  return {
    window,
    hasFocus,
    headPos: state.selection.main.head,
    state,
    codeBlockRanges: [],
    reveal: deriveRevealContext(state, {
      hasFocus,
      searchHighlightRanges: searchHighlightRanges(
        state,
        window,
        SEARCH_HIGHLIGHT_MARGIN,
      ),
    }),
  };
}
