import { create } from "zustand";
import {
  createSearchStoreState,
  type SearchStore,
} from "./lib/searchController";

export { SEARCH_FRESHNESS_DEBOUNCE_MS } from "./lib/searchController";
export type { SearchStore };

/** Zustand adapter over the pure search controller state machine. */
export const useSearchStore = create<SearchStore>((set, get) =>
  createSearchStoreState((update) => set(update), get),
);
