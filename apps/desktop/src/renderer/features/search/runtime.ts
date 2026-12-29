/**
 * Boot-safe runtime entry (ADR-0150): pure search controller + activation.
 * React components, preview editor islands, and zustand presentation stay in
 * the lazy `index.ts` entry.
 */
import {
  createSearchController,
  SEARCH_FRESHNESS_DEBOUNCE_MS,
  type SearchController,
  type SearchControllerDeps,
  type SearchStateSetter,
  type SearchStateUpdate,
  type SearchStore,
} from "./lib/searchController";

export { createSearchController, SEARCH_FRESHNESS_DEBOUNCE_MS };
export { searchCommandDeclarations as createSearchCommandDeclarations } from "./lib/commands";
export type {
  SearchController,
  SearchControllerDeps,
  SearchStateSetter,
  SearchStateUpdate,
  SearchStore,
};

export interface SearchRuntimeActivation {
  readonly id: "search";
  readonly name: "search";
  readonly controller: SearchController;
  reset(): void;
  dispose(): void;
}

export interface SearchRuntimeDescriptor {
  readonly id: "search";
  readonly name: "search";
  activate(deps?: SearchControllerDeps): SearchRuntimeActivation;
}

export function activateSearchRuntime(
  deps?: SearchControllerDeps,
): SearchRuntimeActivation {
  const controller = createSearchController(deps);
  return {
    id: "search",
    name: "search",
    controller,
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const searchRuntimeDescriptor: SearchRuntimeDescriptor = Object.freeze({
  id: "search",
  name: "search",
  activate: activateSearchRuntime,
});
