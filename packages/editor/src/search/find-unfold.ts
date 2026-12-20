/**
 * State-level find helpers shared by the search UI and the preview collector.
 *
 * `unfoldOnSearchSelection`: navigating to a match must reveal it. CM's fold
 * extension does not unfold when a selection lands inside a folded range, so a
 * find jump into a collapsed heading would silently do nothing. Only
 * `select.search` transactions are affected — ordinary clicks/edits keep their
 * existing fold behaviour.
 *
 * `searchHighlightRanges`: the active find/search matches inside a window, fed
 * to `RevealContext` so a search hit overlapping concealed syntax reveals it.
 */
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import { getSearchQuery, searchPanelOpen } from "@codemirror/search";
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

export interface SearchMatchRange {
  from: number;
  to: number;
}

/**
 * Slack around a walk window for search matches: the find highlighter paints
 * per visible range with this margin, so a match straddling the window edge
 * still counts as active.
 */
export const SEARCH_HIGHLIGHT_MARGIN = 250;

/**
 * Every match of the active find/search query that starts inside `window`
 * (default: the whole document), in document order.
 *
 * Mirrors what CM's own search highlighter paints: matches are only active
 * while the search panel is open, and the query's own cursor applies its case,
 * whole-word, regexp and literal semantics. The window keeps the cost bounded
 * to the visible slice the preview walk already covers; `margin` widens it for
 * callers that need to still see a match straddling the window edge.
 */
export function searchHighlightRanges(
  state: EditorState,
  window: { from: number; to: number } = { from: 0, to: state.doc.length },
  margin = 0,
): SearchMatchRange[] {
  if (!searchPanelOpen(state)) return [];

  const query = getSearchQuery(state);
  if (!query.valid || query.search.length === 0) return [];

  const from = Math.max(0, Math.min(window.from - margin, state.doc.length));
  const to = Math.max(from, Math.min(window.to + margin, state.doc.length));
  if (from === to) return [];

  const ranges: SearchMatchRange[] = [];
  const cursor = query.getCursor(state, from, to);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    ranges.push({ from: next.value.from, to: next.value.to });
  }
  return ranges;
}
