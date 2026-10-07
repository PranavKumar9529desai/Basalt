import { create } from "zustand";

import {
  canCreateSwitcher,
  countMatches,
  isDockSearchSeqCurrent,
  isPreviewSeqCurrent,
  isSearchSeqCurrent,
  isSwitcherSeqCurrent,
  nextDockSearchSeq,
  nextPreviewSeq,
  nextSearchSeq,
  nextSwitcherSeq,
  openFileForPreview,
  searchContent,
  searchFiles,
} from "./lib/searchApi";
import type { FileMatch, FileResult, SearchSortOrder } from "./types";

interface SearchStore {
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

  openSearch: () => void;
  /** Open search with a pre-filled query (tag clicks, link suggestions). */
  openSearchWithQuery: (query: string) => Promise<void>;
  closeSearch: () => void;
  setSearchQuery: (query: string) => void;
  runSearch: (query: string) => Promise<void>;
  searchSelectNext: () => void;
  searchSelectPrev: () => void;
  loadPreview: (path: string) => Promise<void>;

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
  toggleDockCollapseAll: () => void;
  toggleDockShowMoreContext: () => void;
  clearDockSearch: () => void;

  isSwitcherOpen: boolean;
  switcherQuery: string;
  switcherResults: FileResult[];
  switcherSelectedIndex: number;
  isSwitcherLoading: boolean;
  switcherError: string | null;
  switcherCanCreate: boolean;

  openSwitcher: () => void;
  closeSwitcher: () => void;
  setSwitcherQuery: (query: string) => void;
  runSwitcher: (query: string) => Promise<void>;
  switcherSelectNext: () => void;
  switcherSelectPrev: () => void;
}

const PREVIEW_CACHE_MAX = 50;

export const useSearchStore = create<SearchStore>((set, get) => ({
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

  openSearch: () => {
    nextSearchSeq();
    nextPreviewSeq();
    set({
      isSearchOpen: true,
      searchQuery: "",
      searchResults: [],
      searchSelectedIndex: 0,
      isSearchLoading: false,
      searchError: null,
      previewPath: null,
      previewText: null,
      isPreviewLoading: false,
      previewError: null,
      previewCache: {},
    });
  },
  closeSearch: () => {
    nextSearchSeq();
    nextPreviewSeq();
    set({ isSearchOpen: false, isPreviewLoading: false });
  },
  openSearchWithQuery: async (query) => {
    nextSearchSeq();
    nextPreviewSeq();
    // Same reset openSearch performs, but keeping the caller's query instead
    // of clearing it — tag-click prefills must survive the open.
    set({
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
    });
    await get().runSearch(query);
  },

  setSearchQuery: (query) =>
    set({ searchQuery: query, searchSelectedIndex: 0 }),

  runSearch: async (query) => {
    const seq = nextSearchSeq();
    const q = query.trim();
    if (q.length < 2) {
      set({
        searchResults: [],
        searchTotalHits: 0,
        searchSelectedIndex: 0,
        isSearchLoading: false,
        searchError: null,
      });
      return;
    }
    set({ isSearchLoading: true });
    try {
      const res = await searchContent(q, 20);
      if (!isSearchSeqCurrent(seq)) return; // stale response, discard
      set({
        searchResults: res.files,
        searchTotalHits: res.totalHits,
        searchSelectedIndex: 0,
        isSearchLoading: false,
        searchError: null,
      });
    } catch (err) {
      if (!isSearchSeqCurrent(seq)) return;
      console.error("[search] search_content error:", err);
      set({ isSearchLoading: false, searchError: "Search failed. Try again." });
    }
  },

  searchSelectNext: () => {
    const { searchSelectedIndex, searchResults } = get();
    const total = countMatches(searchResults);
    if (total === 0) return;
    set({
      searchSelectedIndex: (searchSelectedIndex + 1) % total,
    });
  },
  searchSelectPrev: () => {
    const { searchSelectedIndex, searchResults } = get();
    const total = countMatches(searchResults);
    if (total === 0) return;
    set({ searchSelectedIndex: (searchSelectedIndex - 1 + total) % total });
  },

  loadPreview: async (path) => {
    const { previewCache } = get();
    const cached = previewCache[path];
    if (cached !== undefined) {
      set({
        previewPath: path,
        previewText: cached,
        isPreviewLoading: false,
        previewError: null,
      });
      return;
    }
    const seq = nextPreviewSeq();
    set({
      isPreviewLoading: true,
      previewError: null,
    });
    try {
      const text = await openFileForPreview(path);
      if (!isPreviewSeqCurrent(seq)) return;
      set((s) => {
        const keys = Object.keys(s.previewCache);
        const nextCache =
          keys.length >= PREVIEW_CACHE_MAX
            ? Object.fromEntries(
                keys.slice(1).map((k) => [k, s.previewCache[k]]),
              )
            : { ...s.previewCache };
        nextCache[path] = text;
        return {
          previewCache: nextCache,
          previewPath: path,
          previewText: text,
          isPreviewLoading: false,
        };
      });
    } catch (err) {
      if (!isPreviewSeqCurrent(seq)) return;
      console.error("[search] preview open_file error:", err);
      set({ isPreviewLoading: false, previewError: "Preview unavailable." });
    }
  },

  dockSearchQuery: "",
  dockSearchResults: [],
  dockSearchTotalHits: 0,
  isDockSearchLoading: false,
  dockSearchError: null,
  dockSortOrder: "relevance",
  dockCollapseAll: false,
  dockShowMoreContext: false,

  setDockSearchQuery: (query) => set({ dockSearchQuery: query }),

  runDockSearch: async (query) => {
    const seq = nextDockSearchSeq();
    const q = query.trim();
    if (q.length < 2) {
      set({
        dockSearchResults: [],
        dockSearchTotalHits: 0,
        isDockSearchLoading: false,
        dockSearchError: null,
      });
      return;
    }
    set({ isDockSearchLoading: true, dockSearchError: null });
    try {
      const res = await searchContent(q, 100);
      if (!isDockSearchSeqCurrent(seq)) return;
      set({
        dockSearchResults: res.files,
        dockSearchTotalHits: res.totalHits,
        isDockSearchLoading: false,
        dockSearchError: null,
      });
    } catch (err) {
      if (!isDockSearchSeqCurrent(seq)) return;
      console.error("[search] dock search_content error:", err);
      set({ isDockSearchLoading: false, dockSearchError: "Search failed. Try again." });
    }
  },

  setDockSortOrder: (order) => set({ dockSortOrder: order }),
  toggleDockCollapseAll: () =>
    set((s) => ({ dockCollapseAll: !s.dockCollapseAll })),
  toggleDockShowMoreContext: () =>
    set((s) => ({ dockShowMoreContext: !s.dockShowMoreContext })),
  clearDockSearch: () => {
    nextDockSearchSeq();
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
  switcherSelectedIndex: 0,
  isSwitcherLoading: false,
  switcherError: null,
  switcherCanCreate: false,

  openSwitcher: () => {
    const seq = nextSwitcherSeq();
    set({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [],
      switcherSelectedIndex: 0,
      isSwitcherLoading: true,
      switcherError: null,
      switcherCanCreate: false,
    });
    // Pre-load all files immediately so the switcher isn't empty on open.
    searchFiles("", 20)
      .then((results) => {
        if (isSwitcherSeqCurrent(seq)) {
          set({ switcherResults: results, isSwitcherLoading: false });
        }
      })
      .catch((err) => {
        if (!isSwitcherSeqCurrent(seq)) return;
        console.error("[search] search_files error:", err);
        set({ isSwitcherLoading: false, switcherError: "File search failed." });
      });
  },
  closeSwitcher: () => {
    nextSwitcherSeq();
    set({ isSwitcherOpen: false, isSwitcherLoading: false });
  },

  setSwitcherQuery: (query) =>
    set((s) => ({
      switcherQuery: query,
      switcherCanCreate: canCreateSwitcher(query, s.switcherResults),
    })),

  runSwitcher: async (query) => {
    const seq = nextSwitcherSeq();
    const q = query.trim();
    if (q.length < 2) {
      set({
        switcherResults: [],
        switcherSelectedIndex: 0,
        isSwitcherLoading: false,
        switcherError: null,
        switcherCanCreate: canCreateSwitcher(q, []),
      });
      return;
    }
    set({ isSwitcherLoading: true, switcherError: null });
    try {
      const results = await searchFiles(q, 20);
      if (!isSwitcherSeqCurrent(seq)) return; // stale response, discard
      set({
        switcherResults: results,
        switcherSelectedIndex: 0,
        isSwitcherLoading: false,
        switcherCanCreate: canCreateSwitcher(q, results),
      });
    } catch (err) {
      if (!isSwitcherSeqCurrent(seq)) return;
      console.error("[search] search_files error:", err);
      set({ isSwitcherLoading: false, switcherError: "File search failed." });
    }
  },

  switcherSelectNext: () => {
    const { switcherSelectedIndex, switcherResults, switcherCanCreate } = get();
    const last = switcherResults.length - 1 + (switcherCanCreate ? 1 : 0);
    if (last < 0) return;
    set({
      switcherSelectedIndex: Math.min(switcherSelectedIndex + 1, last),
    });
  },
  switcherSelectPrev: () => {
    const { switcherSelectedIndex } = get();
    set({ switcherSelectedIndex: Math.max(switcherSelectedIndex - 1, 0) });
  },
}));
