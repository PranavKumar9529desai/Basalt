import { create } from "zustand";
import { getViewTransport } from "@workspace/views";
import { createSeqGuard, isSuperseded } from "@workspace/utils";
import {
  openFileForPreview,
  searchContent,
  searchFiles,
} from "./lib/searchApi";
import {
  createFreshnessCoalescer,
  evictChangedPaths,
  type FreshnessFlush,
} from "./lib/freshness";
import { countMatchRows } from "./lib/resultRows";
import type {
  FileMatch,
  FileResult,
  SearchChangeBatch,
  SearchOptions,
  SearchSortOrder,
} from "./types";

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

const PREVIEW_CACHE_MAX = 50;

/** Trailing debounce for batch-driven search/preview refresh. */
export const SEARCH_FRESHNESS_DEBOUNCE_MS = 250;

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
  /** Move selection forward (null if channel has no selection). */
  selectNext: (() => void) | null;
  /** Move selection backward (null if channel has no selection). */
  selectPrev: (() => void) | null;
}

interface SelectionConfig {
  /** State field holding the selected index. */
  field: "searchSelectedIndex";
  /** Current selectable item count. */
  count: (s: SearchStore) => number;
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
  /** Fresh failure; superseded settles loading only, with no error. */
  onError: (superseded: boolean) => Partial<SearchStore>;
  /** Log prefix so a failure still names its channel. */
  label: string;
  guarded?: boolean; // false: Rust ticket supersedes stale runs
}

const searchTransport = () => getViewTransport(); /** Create a result channel with its own seq guard and shared pipeline. */
function createResultChannel<R>(
  set: (partial: Partial<SearchStore> | ((s: SearchStore) => Partial<SearchStore>)) => void,
  get: () => SearchStore,
  config: ChannelConfig<R>,
): ResultChannel {
  const guard = config.guarded === false ? null : createSeqGuard();
  // Reset fence for unguarded channels: invalidate (reset/reopen) bumps
  // the epoch so a response landing after the reset is dropped, while
  // overlapping runs still settle through Rust ticket supersession.
  let resetEpoch = 0;
  let latestRun = 0;

  const run = async (query: string): Promise<void> => {
    const runId = ++latestRun; const seq = guard?.next();
    const epochAtStart = resetEpoch;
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
      if (epochAtStart !== resetEpoch) return;
      if (guard && seq !== undefined && !guard.isCurrent(seq)) return;
      const selReset = config.selection ? { [config.selection.field]: 0 } : {};
      set({ ...config.onSuccess(payload, q), ...selReset });
    } catch (err) {
      if (epochAtStart !== resetEpoch) return;
      if (runId !== latestRun || (guard && seq !== undefined && !guard.isCurrent(seq))) return;
      // Current + superseded: settle loading here, no error flash.
      if (isSuperseded(err)) {
        set(config.onError(true));
        return;
      }
      console.error(`${config.label}:`, err);
      set(config.onError(false));
    }
  };

  const stepSelection = (delta: number): void => {
    const selection = config.selection;
    if (!selection) return;
    const s = get();
    const total = selection.count(s);
    if (total === 0) return;
    const cur = s[selection.field];
    set({ [selection.field]: (cur + delta + total) % total });
  };
  const selectNext = config.selection ? (): void => stepSelection(1) : null;
  const selectPrev = config.selection ? (): void => stepSelection(-1) : null;

  return {
    run,
    invalidate: () => {
      resetEpoch += 1;
      guard?.next();
    },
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
      guarded: false, fetch: (q) => searchContent(q, 20, get().searchOptions, searchTransport(), "overlay"),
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
    },
  );

  const dockChannel = createResultChannel<{ files: FileMatch[]; totalHits: number }>(
    set,
    get,
    {
      guarded: false, fetch: (q) => searchContent(q, 100, get().searchOptions, searchTransport(), "dock"),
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
    },
  );

  const switcherChannel = createResultChannel<FileResult[]>(
    set,
    get,
    {
      fetch: (q) => searchFiles(q, 20, searchTransport()),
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
    },
  );

  // Preview channel — not a "result channel" per the review, but needs a seq guard.
  const previewGuard = createSeqGuard();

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
        const text = await openFileForPreview(path, searchTransport());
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
        // Guard current + superseded: settle loading here, no error flash.
        if (isSuperseded(err)) {
          set({ isPreviewLoading: false, previewError: null });
          return;
        }
        console.error("[search] preview open_file error:", err);
        set({ isPreviewLoading: false, previewError: "Preview unavailable." });
      }
    },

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
      previewGuard.next();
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
});
