import { create } from "zustand";

import {
  canCreateSwitcher,
  createSeqGuard,
  openFileForPreview,
  searchContent,
  searchFiles,
} from "./lib/searchApi";
import { countMatchRows } from "./lib/resultRows";
import type { FileMatch, FileResult, SearchOptions, SearchSortOrder } from "./types";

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
 * A self-contained async result channel with its own seq guard.
 * Encapsulates: trim/guard → min-length → loading → stale-drop → error/result.
 * Selection navigation (next/prev) is included when a selection config is provided.
 */
interface ResultChannel {
  /** Run the fetch pipeline for `query`; drops stale responses. */
  run: (query: string) => Promise<void>;
  /** Bump the sequence so in-flight responses are dropped. */
  invalidate: () => void;
  /** True when `seq` is this channel's newest allocation. */
  isCurrent: (seq: number) => boolean;
  /** Allocate the next sequence number (for open-time preloads). */
  nextSeq: () => number;
  /** Move selection forward (null if channel has no selection). */
  selectNext: (() => void) | null;
  /** Move selection backward (null if channel has no selection). */
  selectPrev: (() => void) | null;
}

interface SelectionConfig {
  /** State field holding the selected index. */
  field: "searchSelectedIndex" | "switcherSelectedIndex";
  /** Current selectable item count. */
  count: (s: SearchStore) => number;
  /** "cycle" wraps around (modal), "clamp" stops at ends (switcher). */
  mode: "cycle" | "clamp";
}

interface ChannelConfig<R> {
  /** Fetch function with limit already applied. */
  fetch: (q: string) => Promise<R>;
  /** Selection behavior; omit for channels without selection (dock). */
  selection?: SelectionConfig;
  /** Minimum query length to trigger fetch (defaults to 2). */
  minQueryLength?: number;
  /** Partial applied when the query is too short. */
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

/** Create a result channel with its own seq guard and shared pipeline. */
function createResultChannel<R>(
  set: (partial: Partial<SearchStore> | ((s: SearchStore) => Partial<SearchStore>)) => void,
  get: () => SearchStore,
  config: ChannelConfig<R>,
): ResultChannel {
  const guard = createSeqGuard();

  const run = async (query: string): Promise<void> => {
    const seq = guard.next();
    const q = query.trim();
    const minLen = config.minQueryLength ?? 2;
    if (q.length < minLen) {
      // Selection resets to 0 on skip if the channel has one.
      const selReset = config.selection ? { [config.selection.field]: 0 } : {};
      set({ ...config.onSkip(q), ...selReset });
      return;
    }
    set(config.onStart());
    try {
      const payload = await config.fetch(q);
      if (!guard.isCurrent(seq)) return; // stale response, discard
      const selReset = config.selection ? { [config.selection.field]: 0 } : {};
      set({ ...config.onSuccess(payload, q), ...selReset });
    } catch (err) {
      if (!guard.isCurrent(seq)) return;
      console.error(`${config.label}:`, err);
      set(config.onError());
    }
  };

  const selectNext = config.selection
    ? (): void => {
        const s = get();
        const total = config.selection!.count(s);
        if (total === 0) return;
        const cur = s[config.selection!.field];
        if (config.selection!.mode === "cycle") {
          set({ [config.selection!.field]: (cur + 1) % total });
        } else {
          set({ [config.selection!.field]: Math.min(cur + 1, total - 1) });
        }
      }
    : null;

  const selectPrev = config.selection
    ? (): void => {
        const s = get();
        const total = config.selection!.count(s);
        if (total === 0) return;
        const cur = s[config.selection!.field];
        if (config.selection!.mode === "cycle") {
          set({ [config.selection!.field]: (cur - 1 + total) % total });
        } else {
          set({ [config.selection!.field]: Math.max(cur - 1, 0) });
        }
      }
    : null;

  return {
    run,
    invalidate: () => guard.next(),
    isCurrent: guard.isCurrent,
    nextSeq: guard.next,
    selectNext,
    selectPrev,
  };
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

export const useSearchStore = create<SearchStore>((set, get) => {
  // Three result channels, each with its own seq guard inside.
  const searchChannel = createResultChannel<{ files: FileMatch[]; totalHits: number }>(
    set,
    get,
    {
      fetch: (q) => searchContent(q, 20, get().searchOptions),
      selection: {
        field: "searchSelectedIndex",
        count: (s) => countMatchRows(s.searchResults),
        mode: "cycle",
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
      onError: () => ({
        isSearchLoading: false,
        searchError: "Search failed. Try again.",
      }),
      label: "[search] search_content error",
    },
  );

  const dockChannel = createResultChannel<{ files: FileMatch[]; totalHits: number }>(
    set,
    get,
    {
      fetch: (q) => searchContent(q, 100, get().searchOptions),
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
      onError: () => ({
        isDockSearchLoading: false,
        dockSearchError: "Search failed. Try again.",
      }),
      label: "[search] dock search_content error",
    },
  );

  const switcherChannel = createResultChannel<FileResult[]>(
    set,
    get,
    {
      fetch: (q) => searchFiles(q, 20),
      minQueryLength: 1,
      selection: {
        field: "switcherSelectedIndex",
        count: (s) => s.switcherResults.length + (s.switcherCanCreate ? 1 : 0),
        mode: "clamp",
      },
      onSkip: (q) => ({
        switcherResults: [],
        isSwitcherLoading: false,
        switcherError: null,
        switcherCanCreate: canCreateSwitcher(q, []),
      }),
      onStart: () => ({ isSwitcherLoading: true, switcherError: null }),
      onSuccess: (results, q) => ({
        switcherResults: results,
        isSwitcherLoading: false,
        switcherCanCreate: canCreateSwitcher(q, results),
      }),
      onError: () => ({
        isSwitcherLoading: false,
        switcherError: "File search failed.",
      }),
      label: "[search] search_files error",
    },
  );

  // Preview channel — not a "result channel" per the review, but needs a seq guard.
  const previewGuard = createSeqGuard();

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
      previewGuard.next();
      set(resetModalState(""));
    },
    closeSearch: () => {
      searchChannel.invalidate();
      previewGuard.next();
      set({ isSearchOpen: false, isPreviewLoading: false });
    },
    openSearchWithQuery: async (query) => {
      searchChannel.invalidate();
      previewGuard.next();
      // Same reset openSearch performs, but keeping the caller's query instead
      // of clearing it — tag-click prefills must survive the open.
      set(resetModalState(query));
      await get().runSearch(query);
    },

    setSearchQuery: (query) =>
      set({ searchQuery: query, searchSelectedIndex: 0 }),

    runSearch: (query) => searchChannel.run(query),

    searchSelectNext: () => searchChannel.selectNext?.(),
    searchSelectPrev: () => searchChannel.selectPrev?.(),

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
      const seq = previewGuard.next();
      set({
        isPreviewLoading: true,
        previewError: null,
      });
      try {
        const text = await openFileForPreview(path);
        if (!previewGuard.isCurrent(seq)) return;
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
        if (!previewGuard.isCurrent(seq)) return;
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
    toggleDockShowMoreContext: () =>
      set((s) => ({ dockShowMoreContext: !s.dockShowMoreContext })),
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
    switcherSelectedIndex: 0,
    isSwitcherLoading: false,
    switcherError: null,
    switcherCanCreate: false,

    openSwitcher: () => {
      const seq = switcherChannel.nextSeq();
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
          if (switcherChannel.isCurrent(seq)) {
            set({ switcherResults: results, isSwitcherLoading: false });
          }
        })
        .catch((err) => {
          if (!switcherChannel.isCurrent(seq)) return;
          console.error("[search] search_files error:", err);
          set({ isSwitcherLoading: false, switcherError: "File search failed." });
        });
    },
    closeSwitcher: () => {
      switcherChannel.invalidate();
      set({ isSwitcherOpen: false, isSwitcherLoading: false });
    },

    setSwitcherQuery: (query) =>
      set((s) => ({
        switcherQuery: query,
        switcherCanCreate: canCreateSwitcher(query, s.switcherResults),
      })),

    runSwitcher: (query) => switcherChannel.run(query),

    switcherSelectNext: () => switcherChannel.selectNext?.(),
    switcherSelectPrev: () => switcherChannel.selectPrev?.(),
  };
});
