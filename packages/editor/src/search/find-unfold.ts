/**
 * Navigating to a match must reveal it. CM's fold extension does not unfold
 * when a selection lands inside a folded range, so a find jump into a collapsed
 * heading would silently do nothing. Only `select.search` transactions are
 * affected — ordinary clicks/edits keep their existing fold behaviour.
 */
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import { EditorState, type StateEffect } from "@codemirror/state";

export const unfoldOnSearchSelection = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || !tr.isUserEvent("select.search")) return tr;

  const effects: StateEffect<unknown>[] = [];
  const folded = foldedRanges(tr.startState);
  for (const range of tr.selection.ranges) {
    folded.between(range.from, range.to, (from, to) => {
      effects.push(unfoldEffect.of({ from, to }));
    });
  }

  return effects.length > 0 ? [tr, { effects }] : tr;
});
