import { StateEffect, StateField, type EditorState } from "@codemirror/state";

/** Span of the embed the keyboard layer currently has selected. */
export interface EmbedSelection {
  from: number;
  to: number;
}

/** State effect to select an embed, or clear the selection (`null`). */
export const setEmbedSelection = StateEffect.define<EmbedSelection | null>();

/**
 * StateField tracking the keyboard-selected embed (Obsidian's
 * `selectedImageRange`). The caret never moves into the span; the field only
 * marks it, and every action resolves the live widget from the decoration set
 * before touching the document.
 *
 * Reconciliation mirrors Obsidian: an explicit effect wins, positions map
 * through changes, and any selection that is not a single collapsed caret on
 * one of the span's edges drops the state — so typing, clicking into text or
 * revealing a field all leave the selected state behind.
 */
export const embedSelectionField = StateField.define<EmbedSelection | null>({
  create: () => null,

  update(current, tr) {
    let next = current;
    for (const effect of tr.effects) {
      if (effect.is(setEmbedSelection)) next = effect.value;
    }

    if (!next) return null;

    if (tr.docChanged) {
      const from = tr.changes.mapPos(next.from, -1);
      const to = tr.changes.mapPos(next.to, 1);
      if (from >= to) return null;
      next = { from, to };
    }

    if (tr.selection) {
      const selection = tr.selection;
      const main = selection.main;
      if (
        selection.ranges.length !== 1 ||
        !main.empty ||
        (main.head !== next.from && main.head !== next.to)
      ) {
        return null;
      }
    }

    return next;
  },
});

/** Check if the embed spanning exactly [from, to] is the selected one. */
export function isEmbedSelected(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const selection = state.field(embedSelectionField, false);
  return !!selection && selection.from === from && selection.to === to;
}
