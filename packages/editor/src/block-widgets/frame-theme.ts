import { EditorView } from "@codemirror/view";

/**
 * The one element the block-widget kernel measures.
 *
 * CodeMirror builds its HeightMap from the border box of the element a block
 * widget returns. The kernel therefore returns this frame, not the spec's
 * own root, so a content root's vertical margin stays inside a measured box
 * instead of collapsing through it. `flow-root` establishes the block
 * formatting context that contains those margins.
 *
 * Geometry-neutral by design: no padding, position or containment, because
 * each would change a widget's rhythm or the containing block for its
 * absolutely positioned chrome. Container chrome (the callout shell) may add
 * padding and a background to this same element; the frame only decides
 * layout.
 */
export const BLOCK_WIDGET_FRAME_CLASS = "cm-block-frame";

export const BLOCK_WIDGET_FRAME_THEME = EditorView.baseTheme({
  ".cm-block-frame": {
    display: "flow-root",
    boxSizing: "border-box",
    margin: "0",
  },
  ".cm-block-frame.cm-block-frame-inline": {
    display: "inline-flex",
    verticalAlign: "middle",
    maxWidth: "100%",
    width: "fit-content",
  },
});