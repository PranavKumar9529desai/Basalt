import { StateField, type EditorState } from "@codemirror/state";

/** Single non-empty CodeMirror selection range, projected for embed lookup. */
export interface EmbedSelection {
  from: number;
  to: number;
}

function projectedSelection(state: EditorState): EmbedSelection | null {
  if (state.selection.ranges.length !== 1) return null;
  const main = state.selection.main;
  return main.empty ? null : { from: main.from, to: main.to };
}

/**
 * Read-only projection of the selected span for `embed-lookup` (ADR-0142).
 * The selection itself stays in `EditorState.selection`; nothing mutates this
 * field independently and no parallel embed-selection state exists.
 */
export const embedSelectionField = StateField.define<EmbedSelection | null>({
  create: (state) => projectedSelection(state),
  update: (_current, tr) => projectedSelection(tr.state),
});

/** True when `[from, to]` is exactly the single non-empty selection range. */
export function isEmbedSelected(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const selection = projectedSelection(state);
  return !!selection && selection.from === from && selection.to === to;
}
