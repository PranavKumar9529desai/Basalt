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

/**
 * The three async result channels (modal search, dock search, switcher)
 * share one decision — seq-guard → trim → min-length → loading → stale-drop
 * → error. They used to each carry their own copy, so a change to one
 * pipeline (e.g. the stale-drop rule) had to land three times.
 *
 * Per-channel policy stays with the channel: limits, result mapping, the
 * skip/start/error partials (which fields reset where) and the selection
 * rules (modal cycles, switcher clamps) are genuinely different.
 */
interface ResultChannelConfig<R> {
  /** Sequence guard for this channel. */
  next: () => number;
  isCurrent: (seq: number) => boolean;
  /** Fetch the payload for a validated query. */
  fetch: (q: string) => Promise<R>;
  /** Partial applied when the query is too short (< 2 chars). */
  onSkip: (q: string) => Partial<SearchStore>;
  /** Partial applied before the await. */
  onStart: () => Partial<SearchStore>;
  /** Partial applied for a fresh response. */
  onSuccess: (payload: R, q: string) => Partial<SearchStore>;
  /** Partial applied for a fresh failure. */
  onError: () => Partial<SearchStore>;
  /** Log prefix so a failure still names its channel. */
  label: string;
}

async function runResultQuery<R>(
  set: (partial: Partial<SearchStore>) => void,
  config: ResultChannelConfig<R>,
  query: string,
): Promise<void> {
  const seq = config.next();
  const q = query.trim();
  if (q.length < 2) {
    set(config.onSkip(q));
    return;
  }
  set(config.onStart());
  try {
    const payload = await config.fetch(q);
    if (!config.isCurrent(seq)) return; // stale response, discard
    set(config.onSuccess(payload, q));
  } catch (err) {
    if (!config.isCurrent(seq)) return;
    console.error(`${config.label}:`, err);
    set(config.onError());
  }
}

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
    set(resetModalState(""));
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
    set(resetModalState(query));
    await get().runSearch(query);
  },

  setSearchQuery: (query) =>
    set({ searchQuery: query, searchSelectedIndex: 0 }),

  runSearch: (query) =>
    runResultQuery(
      set,
      {
        next: nextSearchSeq,
        isCurrent: isSearchSeqCurrent,
        fetch: (q) => searchContent(q, 20),
        onSkip: () => ({
          searchResults: [],
          searchTotalHits: 0,
          searchSelectedIndex: 0,
          isSearchLoading: false,
          searchError: null,
        }),
        onStart: () => ({ isSearchLoading: true }),
        onSuccess: (res) => ({
          searchResults: res.files,
          searchTotalHits: res.totalHits,
          searchSelectedIndex: 0,
          isSearchLoading: false,
          searchError: null,
        }),
        onError: () => ({
          isSearchLoading: false,
          searchError: "Search failed. Try again.",
        }),
        label: "[search] search_content error",
      },
      query,
    ),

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

  runDockSearch: (query) =>
    runResultQuery(
      set,
      {
        next: nextDockSearchSeq,
        isCurrent: isDockSearchSeqCurrent,
        fetch: (q) => searchContent(q, 100),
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
        onError: () => ({
          isDockSearchLoading: false,
          dockSearchError: "Search failed. Try again.",
        }),
        label: "[search] dock search_content error",
      },
      query,
    ),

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

  runSwitcher: (query) =>
    runResultQuery(
      set,
      {
        next: nextSwitcherSeq,
        isCurrent: isSwitcherSeqCurrent,
        fetch: (q) => searchFiles(q, 20),
        onSkip: (q) => ({
          switcherResults: [],
          switcherSelectedIndex: 0,
          isSwitcherLoading: false,
          switcherError: null,
          switcherCanCreate: canCreateSwitcher(q, []),
        }),
        onStart: () => ({ isSwitcherLoading: true, switcherError: null }),
        onSuccess: (results, q) => ({
          switcherResults: results,
          switcherSelectedIndex: 0,
          isSwitcherLoading: false,
          switcherCanCreate: canCreateSwitcher(q, results),
        }),
        onError: () => ({
          isSwitcherLoading: false,
          switcherError: "File search failed.",
        }),
        label: "[search] search_files error",
      },
      query,
    ),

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
