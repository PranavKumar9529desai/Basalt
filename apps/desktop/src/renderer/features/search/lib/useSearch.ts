import { useSyncExternalStore } from "react";
import type { SearchController, SearchStore } from "./searchController";

/**
 * React binding for a vault-scoped `SearchController` (e.g. `app.search`).
 * Uses `useSyncExternalStore` to subscribe to the controller instance.
 */
export function useSearch<T>(
  search: SearchController | null | undefined,
  selector: (state: SearchStore) => T,
  fallback: T,
): T {
  const subscribe = (listener: () => void) =>
    search ? search.subscribe(listener) : () => {};
  const getSnapshot = () =>
    search ? selector(search.getState()) : fallback;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
