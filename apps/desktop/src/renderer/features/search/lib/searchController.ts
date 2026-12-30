import type { DirectTransport } from "@workspace/platform";
import {
  openFileForPreview,
  searchContent,
  searchFiles,
} from "./searchApi";
import {
  createFreshnessCoalescer,
  evictChangedPaths,
  type FreshnessFlush,
} from "./freshness";
import { countMatchRows } from "./resultRows";
import { createPreviewLoader } from "./previewLoader";
import {
  createResultChannel,
  type StateSetter,
  type StateUpdate,
} from "./searchResultChannel";
import type {
  FileMatch,
  FileResult,
  SearchChangeBatch,
  SearchOptions,
  SearchSortOrder,
} from "../types";

export interface SearchStore {
  isSearchOpen: boolean;
  searchQuery: string;
  searchResults: FileMatch[];
  searchTotalHits: number;
  isSearchLoading: boolean;
  searchError: string | null;
  searchSelectedIndex: number;
  previewPath: string | null;
  previewText: string | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  previewCache: Record<string, string>;
  searchOptions: SearchOptions;

  openSearch: () => void;
  /** Open search with a pre-filled query (tag clicks, link suggestions). */
  openSearchWithQuery: (query: string) => Promise<void>;
  closeSearch: () => void;
  setSearchQuery: (query: string) => void;
  runSearch: (query: string) => Promise<void>;
  searchSelectNext: () => void;
  searchSelectPrev: () => void;
  loadPreview: (path: string) => Promise<void>;
  /** Typed-batch freshness (ADR-0140 §57): debounced preview eviction + active-query re-run. */
  applyVaultBatch: (batch: SearchChangeBatch) => void;

  dockSearchQuery: string;
  dockSearchResults: FileMatch[];
  dockSearchTotalHits: number;
  isDockSearchLoading: boolean;
  dockSearchError: string | null;
  dockSortOrder: SearchSortOrder;
  dockCollapseAll: boolean;
  dockShowMoreContext: boolean;

  setDockSearchQuery: (query: string) => void;
  runDockSearch: (query: string) => Promise<void>;
  setDockSortOrder: (order: SearchSortOrder) => void;
  toggleSearchOption: (key: keyof SearchOptions) => void;
  toggleDockCollapseAll: () => void;
  toggleDockShowMoreContext: () => void;
  clearDockSearch: () => void;

  isSwitcherOpen: boolean;
  switcherQuery: string;
  switcherResults: FileResult[];
  isSwitcherLoading: boolean;
  switcherError: string | null;

  openSwitcher: () => void;
  closeSwitcher: () => void;
  setSwitcherQuery: (query: string) => void;
  runSwitcher: (query: string) => Promise<void>;

  /** Clear vault-scoped search state and invalidate in-flight channels. */
  reset: () => void;
}

export type SearchStateUpdate = StateUpdate<SearchStore>;

export type SearchStateSetter = StateSetter<SearchStore>;

export interface SearchControllerDeps {
  getTransport?: () => DirectTransport;
  searchContent?: typeof searchContent;
  searchFiles?: typeof searchFiles;
  openFileForPreview?: typeof openFileForPreview;
}

/** Trailing debounce for batch-driven search/preview refresh. */
export const SEARCH_FRESHNESS_DEBOUNCE_MS = 250;

/** The modal's open state: both open paths reset the same fields, one keeps
 * the caller's query instead of clearing it. */
function resetModalState(query: string): Partial<SearchStore> {
  return {
    isSearchOpen: true,
    searchQuery: query,
    searchResults: [],
    searchSelectedIndex: 0,
    isSearchLoading: false,
    searchError: null,
    previewPath: null,
    previewText: null,
    isPreviewLoading: false,
    previewError: null,
    previewCache: {},
  };
}

/**
 * Pure search-store state/action factory. `store.ts` binds it to zustand;
 * `createSearchController` binds it to a plain memory port for the boot-safe
 * runtime activation.
 */
export function createSearchStoreState(
  set: SearchStateSetter,
  get: () => SearchStore,
  deps: SearchControllerDeps = {},
): SearchStore {
  const transport = deps.getTransport ?? (() => {
    throw new Error("SearchController requires an injected transport.");
  });
  const searchContentFn = deps.searchContent ?? searchContent;
  const searchFilesFn = deps.searchFiles ?? searchFiles;
  const openPreviewFn = deps.openFileForPreview ?? openFileForPreview;

  // Three result channels, each with its own seq guard inside.
  const searchChannel = createResultChannel<
    SearchStore,
    { files: FileMatch[]; totalHits: number }
  >(set, get, {
    guarded: false,
    fetch: (q) =>
      searchContentFn(q, 20, get().searchOptions, transport(), "overlay"),
    selection: {
      field: "searchSelectedIndex",
      count: (s) => countMatchRows(s.searchResults),
    },
    onSkip: () => ({
      searchResults: [],
      searchTotalHits: 0,
      isSearchLoading: false,
      searchError: null,
    }),
    onStart: () => ({ isSearchLoading: true }),
    onSuccess: (res) => ({
      searchResults: res.files,
      searchTotalHits: res.totalHits,
      isSearchLoading: false,
      searchError: null,
    }),
    onError: (superseded) => ({
      isSearchLoading: false,
      searchError: superseded ? null : "Search failed. Try again.",
    }),
    label: "[search] search_content error",
  });

  const dockChannel = createResultChannel<
    SearchStore,
    { files: FileMatch[]; totalHits: number }
  >(set, get, {
    guarded: false,
    fetch: (q) =>
      searchContentFn(
        q,
        100,
        get().searchOptions,
        transport(),
        "dock",
        get().dockShowMoreContext ? 4 : undefined,
      ),
    // No selection for dock search.
    onSkip: () => ({
      dockSearchResults: [],
      dockSearchTotalHits: 0,
      isDockSearchLoading: false,
      dockSearchError: null,
    }),
    onStart: () => ({ isDockSearchLoading: true, dockSearchError: null }),
    onSuccess: (res) => ({
      dockSearchResults: res.files,
      dockSearchTotalHits: res.totalHits,
      isDockSearchLoading: false,
      dockSearchError: null,
    }),
    onError: (superseded) => ({
      isDockSearchLoading: false,
      dockSearchError: superseded ? null : "Search failed. Try again.",
    }),
    label: "[search] dock search_content error",
  });

  const switcherChannel = createResultChannel<SearchStore, FileResult[]>(set, get, {
    fetch: (q) => searchFilesFn(q, 20, transport()),
    // Zero: the empty query is a real fetch (the open-time list), so open
    // and clear-to-empty run the same pipeline.
    minQueryLength: 0,
    onSkip: () => ({
      switcherResults: [],
      isSwitcherLoading: false,
      switcherError: null,
    }),
    onStart: () => ({ isSwitcherLoading: true, switcherError: null }),
    onSuccess: (results) => ({
      switcherResults: results,
      isSwitcherLoading: false,
    }),
    onError: (superseded) => ({
      isSwitcherLoading: false,
      switcherError: superseded ? null : "File search failed.",
    }),
    label: "[search] search_files error",
  });

  // Preview channel: its own seq guard and settle/retry bookkeeping.
  const preview = createPreviewLoader(get, set, (path) =>
    openPreviewFn(path, transport()),
  );

  // Freshness flush (coalescing in lib/freshness): evict, reload preview,
  // re-run active channels. Body-only edits set no flags — active = relevant.
  const flushFreshness = ({ paths, truncated }: FreshnessFlush): void => {
    const { previewPath, previewCache } = get();
    const nextCache = evictChangedPaths(previewCache, paths, truncated);
    if (nextCache !== previewCache) set({ previewCache: nextCache });
    const state = get();
    if (state.isSearchOpen && state.searchQuery.trim())
      void state.runSearch(state.searchQuery);
    if (state.dockSearchQuery.trim().length >= 2)
      void state.runDockSearch(state.dockSearchQuery);
    if (state.isSwitcherOpen) void state.runSwitcher(state.switcherQuery);
    if (previewPath !== null && (truncated || paths.has(previewPath)))
      void get().loadPreview(previewPath);
  };

  const freshness = createFreshnessCoalescer(
    flushFreshness,
    SEARCH_FRESHNESS_DEBOUNCE_MS,
  );

  return {
    isSearchOpen: false,
    searchQuery: "",
    searchTotalHits: 0,
    searchResults: [],
    isSearchLoading: false,
    searchError: null,
    searchSelectedIndex: 0,
    previewPath: null,
    previewText: null,
    isPreviewLoading: false,
    previewError: null,
    previewCache: {},
    searchOptions: {},

    openSearch: () => {
      searchChannel.invalidate();
      preview.invalidate();
      set(resetModalState(""));
    },
    closeSearch: () => {
      searchChannel.invalidate();
      preview.invalidate();
      set({ isSearchOpen: false, isPreviewLoading: false });
    },
    openSearchWithQuery: async (query) => {
      searchChannel.invalidate();
      preview.invalidate();
      // Same reset openSearch performs, but keeping the caller's query instead
      // of clearing it — tag-click prefills survive the open.
      set(resetModalState(query));
      await get().runSearch(query);
    },

    setSearchQuery: (query) =>
      set({ searchQuery: query, searchSelectedIndex: 0 }),

    runSearch: (query) => searchChannel.run(query),

    searchSelectNext: () => searchChannel.selectNext?.(),
    searchSelectPrev: () => searchChannel.selectPrev?.(),

    loadPreview: (path) => preview.load(path),

    applyVaultBatch: (batch) => freshness.apply(batch),

    dockSearchQuery: "",
    dockSearchResults: [],
    dockSearchTotalHits: 0,
    isDockSearchLoading: false,
    dockSearchError: null,
    dockSortOrder: "relevance",
    dockCollapseAll: false,
    dockShowMoreContext: false,

    setDockSearchQuery: (query) => set({ dockSearchQuery: query }),

    runDockSearch: (query) => dockChannel.run(query),

    setDockSortOrder: (order) => set({ dockSortOrder: order }),
    toggleSearchOption: (key) => {
      set((s) => ({
        searchOptions: { ...s.searchOptions, [key]: !s.searchOptions[key] },
      }));
      // Re-run active searches so the toggles take effect immediately.
      const { searchQuery, dockSearchQuery } = get();
      if (searchQuery.trim()) void get().runSearch(searchQuery);
      if (dockSearchQuery.trim()) void get().runDockSearch(dockSearchQuery);
    },
    toggleDockCollapseAll: () =>
      set((s) => ({ dockCollapseAll: !s.dockCollapseAll })),
    toggleDockShowMoreContext: () => {
      set((s) => ({ dockShowMoreContext: !s.dockShowMoreContext }));
      const { dockSearchQuery } = get();
      if (dockSearchQuery.trim().length >= 2) {
        void get().runDockSearch(dockSearchQuery);
      }
    },
    clearDockSearch: () => {
      dockChannel.invalidate();
      set({
        dockSearchQuery: "",
        dockSearchResults: [],
        dockSearchTotalHits: 0,
        isDockSearchLoading: false,
        dockSearchError: null,
      });
    },

    isSwitcherOpen: false,
    switcherQuery: "",
    switcherResults: [],
    isSwitcherLoading: false,
    switcherError: null,

    openSwitcher: () => {
      set({
        isSwitcherOpen: true,
        switcherQuery: "",
        switcherResults: [],
      });
      // Pre-load through the channel so the switcher isn't empty on open.
      void get().runSwitcher("");
    },
    closeSwitcher: () => {
      switcherChannel.invalidate();
      set({ isSwitcherOpen: false, isSwitcherLoading: false });
    },

    setSwitcherQuery: (query) => set({ switcherQuery: query }),

    runSwitcher: (query) => switcherChannel.run(query),

    reset: () => {
      searchChannel.invalidate();
      dockChannel.invalidate();
      switcherChannel.invalidate();
      preview.invalidate();
      freshness.cancel();
      set({
        isSearchOpen: false,
        searchQuery: "",
        searchResults: [],
        searchTotalHits: 0,
        isSearchLoading: false,
        searchError: null,
        searchSelectedIndex: 0,
        previewPath: null,
        previewText: null,
        isPreviewLoading: false,
        previewError: null,
        previewCache: {},
        dockSearchQuery: "",
        dockSearchResults: [],
        dockSearchTotalHits: 0,
        isDockSearchLoading: false,
        dockSearchError: null,
        isSwitcherOpen: false,
        switcherQuery: "",
        switcherResults: [],
        isSwitcherLoading: false,
        switcherError: null,
      });
    },
  };
}

export interface SearchController {
  getState(): SearchStore;
  setState(update: SearchStateUpdate): void;
  subscribe(listener: () => void): () => void;
  reset(): void;
  dispose(): void;
}

/** Imperative controller over a plain memory state port for runtime activation. */
export function createSearchController(
  deps: SearchControllerDeps = {},
): SearchController {
  let state: SearchStore;
  let disposed = false;
  const listeners = new Set<() => void>();
  const set: SearchStateSetter = (update) => {
    if (disposed) return;
    const patch = typeof update === "function" ? update(state) : update;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  state = createSearchStoreState(set, () => state, deps);

  return {
    getState: () => state,
    setState: (update) => set(update),
    subscribe: (listener) => {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => {
      if (disposed) return;
      state.reset();
    },
    dispose: () => {
      if (disposed) return;
      listeners.clear();
      state.reset();
      disposed = true;
    },
  };
}
