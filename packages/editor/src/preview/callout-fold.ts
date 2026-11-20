import { StateEffect, StateField, type EditorState } from "@codemirror/state";

/**
 * Callout fold state is *view* state, as in Obsidian.
 *
 * The `[!type]+`/`-` marker says how a callout starts; a chevron click changes
 * only this state, and the note keeps its bytes. One entry per callout, keyed
 * by its header line start, mapped through document changes so an edit above
 * the callout keeps its fold. Marker and entry disagree only after the user
 * clicks: the entry wins for the session, as Obsidian's `is-collapsed` class
 * does.
 */

export interface CalloutFold {
  /** Header line start of the callout. */
  pos: number;
  collapsed: boolean;
}

export const setCalloutFold = StateEffect.define<CalloutFold>();

export const calloutFoldField = StateField.define<readonly CalloutFold[]>({
  create: () => [],
  update(folds, tr) {
    let next = folds
      .map((fold) => ({
        pos: tr.changes.mapPos(fold.pos, 1),
        collapsed: fold.collapsed,
      }))
      .filter((fold) => fold.pos <= tr.state.doc.length);
    for (const effect of tr.effects) {
      if (!effect.is(setCalloutFold)) continue;
      next = next.filter((fold) => fold.pos !== effect.value.pos);
      next.push(effect.value);
    }
    return next;
  },
});

/** The user's fold choice for the callout at `headerFrom`, or null. */
export function calloutFoldOverride(
  state: EditorState,
  headerFrom: number,
): boolean | null {
  const folds = state.field(calloutFoldField, false);
  if (!folds) return null;
  for (const fold of folds) if (fold.pos === headerFrom) return fold.collapsed;
  return null;
}
