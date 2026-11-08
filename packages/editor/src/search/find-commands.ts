/**
 * Find entry points. Cmd+F / the palette open find-only; Cmd+H opens with the
 * replace row revealed. Both route through here so the panel and the command
 * layer share one behaviour: an active editor selection pre-fills the query on
 * every open (Chrome/Obsidian convention), otherwise the previous query stays.
 */
import {
  getSearchQuery,
  openSearchPanel,
  SearchQuery,
  searchPanelOpen,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { setFindMode, type FindMode } from "./find-state";

const MAX_PREFILL_LENGTH = 100;

export function openFind(view: EditorView, mode: FindMode = "find"): boolean {
  const previous = getSearchQuery(view.state);
  const selection = view.state.selection.main;
  const selectedText =
    selection.empty || selection.to - selection.from > MAX_PREFILL_LENGTH
      ? ""
      : view.state.sliceDoc(selection.from, selection.to);

  const query = new SearchQuery({
    search: selectedText ? (previous.literal ? selectedText : selectedText.replace(/\n/g, "\\n")) : previous.search,
    caseSensitive: previous.caseSensitive,
    literal: previous.literal,
    regexp: previous.regexp,
    wholeWord: previous.wholeWord,
    replace: previous.replace,
  });

  const alreadyOpen = searchPanelOpen(view.state);
  view.dispatch({
    effects: [
      setFindMode.of(mode),
      ...(query.eq(previous) ? [] : [setSearchQuery.of(query)]),
    ],
  });

  // Re-opening a live panel is handled by the panel's mode effect. Calling
  // `openSearchPanel` here would re-seed the query from the selection and
  // steal focus back from the replace field.
  return alreadyOpen ? true : openSearchPanel(view);
}
