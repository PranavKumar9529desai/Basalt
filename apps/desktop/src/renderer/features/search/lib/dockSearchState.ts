import type { SearchController, SearchStore } from "./searchController";
import type {
  FileMatch,
  SearchOptions,
  SearchSortOrder,
} from "../types";

export interface DockSearchViewState {
  dockSearchQuery: string;
  dockSearchResults: FileMatch[];
  dockSearchTotalHits: number;
  isDockSearchLoading: boolean;
  dockSearchError: string | null;
  dockSortOrder: SearchSortOrder;
  dockCollapseAll: boolean;
  dockShowMoreContext: boolean;
  searchOptions: SearchOptions;
}

const EMPTY_MATCHES: FileMatch[] = Object.freeze([]) as unknown as FileMatch[];
const EMPTY_OPTIONS: SearchOptions = Object.freeze({});
export const INITIAL_DOCK_SEARCH_STATE: DockSearchViewState = Object.freeze({
  dockSearchQuery: "",
  dockSearchResults: EMPTY_MATCHES,
  dockSearchTotalHits: 0,
  isDockSearchLoading: false,
  dockSearchError: null,
  dockSortOrder: "relevance",
  dockCollapseAll: false,
  dockShowMoreContext: false,
  searchOptions: EMPTY_OPTIONS,
});

export function readDockSearchState(
  search: SearchController | undefined,
): DockSearchViewState {
  if (!search) return INITIAL_DOCK_SEARCH_STATE;
  const state: SearchStore = search.getState();
  return {
    dockSearchQuery: state.dockSearchQuery ?? "",
    dockSearchResults: state.dockSearchResults ?? EMPTY_MATCHES,
    dockSearchTotalHits: state.dockSearchTotalHits ?? 0,
    isDockSearchLoading: Boolean(state.isDockSearchLoading),
    dockSearchError: state.dockSearchError ?? null,
    dockSortOrder: state.dockSortOrder ?? "relevance",
    dockCollapseAll: Boolean(state.dockCollapseAll),
    dockShowMoreContext: Boolean(state.dockShowMoreContext),
    searchOptions: state.searchOptions ?? EMPTY_OPTIONS,
  };
}

export function sortDockResults(
  results: readonly FileMatch[],
  order: SearchSortOrder,
): FileMatch[] {
  const list = [...results];
  switch (order) {
    case "name-asc":
      return list.sort((a, b) => a.title.localeCompare(b.title));
    case "name-desc":
      return list.sort((a, b) => b.title.localeCompare(a.title));
    case "matches-desc":
      return list.sort((a, b) => b.matches.length - a.matches.length);
    case "matches-asc":
      return list.sort((a, b) => a.matches.length - b.matches.length);
    case "relevance":
    default:
      return list.sort((a, b) => b.score - a.score);
  }
}
