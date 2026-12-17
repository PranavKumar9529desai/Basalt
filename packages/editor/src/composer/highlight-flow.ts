import type { EditorState } from "@codemirror/state";
import {
  colorMarkerBefore,
  findHighlightNode,
  highlightColorAt,
  highlightColorChange,
  highlightColorMarker,
  isHighlightBlockedAt,
} from "../input/formatting";
import { HIGHLIGHT_COLORS } from "../pure/highlight-colors";
import type { ComposerFlow } from "./flows";
import type { ComposerOption } from "./types";

/** Obsidian 1.14 parity: typing an opening `==` offers the highlight palette. */
export const HIGHLIGHT_COLOR_FLOW_ID = "highlight-color";

const HIGHLIGHT_OPTIONS: readonly ComposerOption[] = HIGHLIGHT_COLORS.map(
  (color) => ({
    id: color.id,
    label: color.label,
    swatch: color.id,
    insert: color.marker,
  }),
);

/** The caret is inside/at a highlight, or right after an opening `==` that
 *  has no closing mark yet. */
function highlightContextAt(state: EditorState, pos: number): boolean {
  if (findHighlightNode(state, pos)) return true;
  // Plain opening pair: the two characters before the caret.
  if (state.sliceDoc(Math.max(0, pos - 2), pos) === "==") return true;
  // A marker already applied to a still-open pair: `==🔴|`.
  return colorMarkerBefore(state, pos) !== null;
}

export const highlightColorFlow: ComposerFlow = {
  id: HIGHLIGHT_COLOR_FLOW_ID,
  policy: "eager",
  caretAnchored: true,
  closeOnPick: true,
  canStart(state, pos) {
    if (isHighlightBlockedAt(state, pos)) return false;
    return highlightContextAt(state, pos);
  },
  derive(state, pos) {
    return {
      step: {
        id: "color",
        title: "",
        surface: "swatches",
        options: HIGHLIGHT_OPTIONS,
        value: highlightColorAt(state, pos),
      },
      index: 1,
    };
  },
  pick(stepId, value) {
    if (stepId !== "color") return null;
    return HIGHLIGHT_OPTIONS.find((option) => option.id === value) ?? null;
  },
  write(state, pos, picks) {
    const option = picks[picks.length - 1];
    if (!option) return null;
    // Resolve the pick against the canonical table instead of casting the
    // string id back into the color union.
    const color = HIGHLIGHT_COLORS.find(
      (candidate) => candidate.id === option.id,
    )?.id;
    if (!color) return null;
    const node = findHighlightNode(state, pos);
    if (node) {
      const change = highlightColorChange(state, node, color);
      if (!change) return null;
      return {
        changes: [change],
        selection: "keep-caret",
        userEvent: "format.highlightColor",
      };
    }
    // No closing `==` yet: the marker belongs right after the opening pair.
    const existing = colorMarkerBefore(state, pos)?.length ?? 0;
    return {
      changes: [
        { from: pos - existing, to: pos, insert: highlightColorMarker(color) },
      ],
      selection: "keep-caret",
      userEvent: "format.highlightColor",
    };
  },
};
