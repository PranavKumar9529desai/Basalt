import type { EditorState } from "@codemirror/state";

/** Single non-empty CodeMirror selection range, projected for embed lookup. */
export interface EmbedSelection {
  from: number;
  to: number;
}

/**
 * Read-only projection of a single non-empty CodeMirror selection span
 * (ADR-0142). The selection itself stays in `EditorState.selection`; no
 * parallel embed-selection state exists.
 */
export function projectedEmbedSelection(
  state: EditorState,
): EmbedSelection | null {
  if (state.selection.ranges.length !== 1) return null;
  const main = state.selection.main;
  return main.empty ? null : { from: main.from, to: main.to };
}

/** True when `[from, to]` is exactly the single non-empty selection range. */
export function isEmbedSelected(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const selection = projectedEmbedSelection(state);
  return !!selection && selection.from === from && selection.to === to;
}
