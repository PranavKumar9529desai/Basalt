import type { EndpointTables } from "@workspace/platform";
import type { ViewServices } from "@workspace/app-api";
import {
  createDebouncer,
  folderPathFromUri,
  isFolderUri,
  type Debouncer,
  type ReadonlySignal,
} from "@workspace/utils";
import { computed, signal } from "@workspace/utils/pure";
import {
  FOLDER_WINDOW_SIZE,
  patchFolderView,
  resetFolderView,
  runFolderViewWindow,
  type PatchFolderViewInput,
} from "./commands";
import { FolderSparseWindow } from "./folderSparseWindow";
import type { FolderViewResult } from "../types";

/** Pages retained on each side of the range a fetch was anchored on. */
export const FOLDER_RETAIN_PAGES = 2;

/** Chunk size for full-order listing fetches (manual order, Ctrl+A). */
export const FOLDER_FULL_ORDER_CHUNK = 1000;

/**
 * Outcome of loading a virtual range: the ranges still open after the fetch
 * attempts (a failed page stays open for the next `ensureRange` call).
 */
export interface EnsureRangeResult {
  complete: boolean;
  missingRanges: Array<[number, number]>;
  totalCount: number;
}

type FolderEntry = FolderViewResult["items"][number];

export interface FolderDataSource {
  readonly folderPath: string;
  readonly result: ReadonlySignal<FolderViewResult | null>;
  readonly items: ReadonlySignal<FolderEntry[]>;
  readonly totalCount: ReadonlySignal<number>;
  readonly error: ReadonlySignal<string | null>;
  readonly loading: ReadonlySignal<boolean>;
  readonly search: ReadonlySignal<string>;
  setSearch(value: string): void;
  readonly window: FolderSparseWindow<FolderEntry>;
  refresh(): Promise<void>;
  ensureRange(startIndex: number, endIndex: number): Promise<EnsureRangeResult>;
  getEntryAt(index: number): FolderEntry | undefined;
  indexForPath(path: string): number;
  fetchFullOrder(): Promise<string[]>;
  patch(
    partial: Omit<PatchFolderViewInput, "path">,
  ): Promise<FolderViewResult | undefined>;
  reset(): Promise<FolderViewResult>;
  dispose(): void;
}

export interface FolderDataSourceOptions {
  folderUri: string;
  endpoints: EndpointTables["queries"];
  services?: ViewServices;
  /** Optional injected delay used by tests; defaults to 150 ms. */
  searchDebounceMs?: number;
}

/**
 * View-owned sparse folder window and paging controller. Replaces the former
 * React hook with signals; all mutable state lives in this instance and every
 * timer/subscription is released by `dispose()`.
 */
export function createFolderDataSource(
  options: FolderDataSourceOptions,
): FolderDataSource {
  const { folderUri, endpoints, searchDebounceMs = 150 } = options;
  const folderPath = isFolderUri(folderUri)
    ? folderPathFromUri(folderUri)
    : folderUri;

  const result = signal<FolderViewResult | null>(null);
  const error = signal<string | null>(null);
  const loading = signal(true);
  const search = signal("");
  const debouncedSearch = signal("");
  const itemsWindow = new FolderSparseWindow<FolderEntry>(FOLDER_WINDOW_SIZE);
  const items: ReadonlySignal<FolderEntry[]> = computed(
    () => result.get()?.items ?? [],
  );
  const totalCount: ReadonlySignal<number> = computed(
    () => result.get()?.total_count ?? itemsWindow.totalCount,
  );

  let disposed = false;
  let gen = 0;
  let layoutGen = 0;
  let windowDirty = false;
  let loadedFolder: string | null = null;
  let latestResult: FolderViewResult | null = null;
  let latestPage: FolderViewResult | null = null;
  const inFlight = new Map<number, Promise<void>>();
  const activeRanges = new Set<{ start: number; end: number }>();
  const debounced: Debouncer = createDebouncer(() => {
    if (disposed) return;
    debouncedSearch.set(search.peek().trim());
    void refresh();
  }, searchDebounceMs);

  const publishWindow = (meta?: FolderViewResult) => {
    const base = meta ?? latestPage ?? latestResult;
    if (!base) return;
    const next = {
      ...base,
      items: itemsWindow.toDenseArray(),
      total_count: itemsWindow.totalCount,
    };
    latestResult = next;
    result.set(next);
  };

  const applyResult = (next: FolderViewResult, offset: number) => {
    if (loadedFolder !== next.folder_path) {
      itemsWindow.clear();
      loadedFolder = next.folder_path;
    }
    itemsWindow.setPage(offset, next.items, next.total_count);
    latestPage = next;
    windowDirty = false;
    publishWindow(next);
  };

  async function refresh(): Promise<void> {
    if (disposed) return;
    const currentGen = ++gen;
    inFlight.clear();
    itemsWindow.clear();
    loadedFolder = null;
    windowDirty = false;
    loading.set(true);
    try {
      const next = await runFolderViewWindow({
        path: folderPath,
        offset: 0,
        count: FOLDER_WINDOW_SIZE,
        search: debouncedSearch.peek() || undefined,
      }, endpoints);
      if (disposed || currentGen !== gen) return;
      itemsWindow.clear();
      loadedFolder = null;
      applyResult(next, 0);
      error.set(null);
    } catch (cause) {
      if (disposed || currentGen !== gen) return;
      itemsWindow.clear();
      loadedFolder = null;
      windowDirty = false;
      error.set(String(cause));
      latestResult = null;
      result.set(null);
    } finally {
      if (currentGen === gen) loading.set(false);
    }
  }

  async function ensureRange(
    startIndex: number,
    endIndex: number,
  ): Promise<EnsureRangeResult> {
    const currentGen = gen;
    const snapshot = (): EnsureRangeResult => {
      const total = itemsWindow.totalCount;
      const clampedStart = Math.max(0, Math.floor(startIndex));
      const clampedEnd = Math.min(total - 1, Math.floor(endIndex));
      const missingRanges =
        total > 0 && clampedEnd >= clampedStart
          ? itemsWindow.missingRanges(clampedStart, clampedEnd)
          : [];
      return {
        complete: missingRanges.length === 0,
        missingRanges,
        totalCount: total,
      };
    };
    if (disposed) return { complete: false, missingRanges: [], totalCount: 0 };
    const total = itemsWindow.totalCount;
    if (total <= 0) return snapshot();
    const clampedStart = Math.max(0, Math.floor(startIndex));
    const clampedEnd = Math.min(total - 1, Math.floor(endIndex));
    if (clampedEnd < clampedStart) return snapshot();

    // Eviction respects every range still being fetched: a keyboard target
    // fetch completing mid shift-extension keeps pages a wider span fetch
    // still needs.
    const activeRange = { start: clampedStart, end: clampedEnd };
    activeRanges.add(activeRange);
    try {
      const fetchPage = (offset: number): Promise<void> => {
        const existing = inFlight.get(offset);
        if (existing) return existing;
        const promise = runFolderViewWindow({
          path: folderPath,
          offset,
          count: FOLDER_WINDOW_SIZE,
          search: debouncedSearch.peek() || undefined,
        }, endpoints)
          .then((page) => {
            if (disposed || currentGen !== gen) return;
            if (loadedFolder !== page.folder_path) {
              itemsWindow.clear();
              loadedFolder = page.folder_path;
            }
            itemsWindow.setPage(offset, page.items, page.total_count);
            latestPage = page;
            windowDirty = true;
          })
          .catch(() => {
            // The page stays missing; a later range request retries it.
          })
          .finally(() => {
            if (!disposed && currentGen === gen) inFlight.delete(offset);
          });
        inFlight.set(offset, promise);
        return promise;
      };

      const failedOffsets = new Set<number>();
      for (;;) {
        const missing = itemsWindow.missingRanges(clampedStart, clampedEnd);
        if (missing.length === 0) break;
        const offsets = new Set<number>();
        for (const [gapStart, gapEnd] of missing) {
          for (
            let offset =
              Math.floor(gapStart / FOLDER_WINDOW_SIZE) * FOLDER_WINDOW_SIZE;
            offset <= gapEnd;
            offset += FOLDER_WINDOW_SIZE
          ) {
            if (!failedOffsets.has(offset)) offsets.add(offset);
          }
        }
        if (offsets.size === 0) break;
        const loadedBefore = itemsWindow.loadedCount;
        await Promise.all([...offsets].map((offset) => fetchPage(offset)));
        if (disposed || currentGen !== gen) break;
        for (const offset of offsets) {
          const pageStart = Math.max(offset, clampedStart);
          const pageEnd = Math.min(
            offset + FOLDER_WINDOW_SIZE - 1,
            clampedEnd,
          );
          if (
            pageEnd >= pageStart &&
            itemsWindow.firstMissingIndex(pageStart, pageEnd) !== undefined
          ) {
            failedOffsets.add(offset);
          }
        }
        if (itemsWindow.loadedCount === loadedBefore) break;
      }

      if (currentGen === gen && !disposed) {
        let keepStart = clampedStart;
        let keepEnd = clampedEnd;
        for (const range of activeRanges) {
          keepStart = Math.min(keepStart, range.start);
          keepEnd = Math.max(keepEnd, range.end);
        }
        const dropped = itemsWindow.evictOutsideViewport(
          keepStart,
          keepEnd,
          FOLDER_RETAIN_PAGES,
        );
        if (windowDirty) {
          windowDirty = false;
          publishWindow();
        } else if (dropped > 0) {
          publishWindow();
        }
      }
      return snapshot();
    } finally {
      activeRanges.delete(activeRange);
    }
  }

  const getEntryAt = (index: number): FolderEntry | undefined =>
    itemsWindow.get(index);

  const indexForPath = (path: string): number =>
    itemsWindow.indexForPath(path);

  /**
   * Every path in the folder's current evaluated order, fetched in chunks
   * whose entries are discarded after their paths are taken — the listing
   * itself stays out of the resident window.
   */
  async function fetchFullOrder(): Promise<string[]> {
    const paths: string[] = [];
    let total = itemsWindow.totalCount || latestResult?.total_count || 0;
    let offset = 0;
    for (;;) {
      const count =
        total > 0
          ? Math.min(FOLDER_FULL_ORDER_CHUNK, total - offset)
          : FOLDER_FULL_ORDER_CHUNK;
      if (total > 0 && count <= 0) break;
      const page = await runFolderViewWindow({
        path: folderPath,
        offset,
        count,
        search: debouncedSearch.peek() || undefined,
      }, endpoints);
      if (disposed) break;
      total = page.total_count;
      if (page.items.length === 0) break;
      for (const entry of page.items) paths.push(entry.path);
      offset += page.items.length;
      if (offset >= total) break;
    }
    return paths;
  }

  async function patch(
    partial: Omit<PatchFolderViewInput, "path">,
  ): Promise<FolderViewResult | undefined> {
    const isLayoutOnly =
      partial.layout !== undefined &&
      partial.sort === undefined &&
      partial.folders_first === undefined &&
      partial.manual_order === undefined;
    const currentLayoutGen =
      partial.layout !== undefined ? ++layoutGen : layoutGen;

    // Switching to manual order (or persisting a reorder) cannot persist the
    // loaded subset alone: Rust appends untracked paths in name order. When
    // the supplied order does not cover the full folder, fetch the full
    // evaluated order before the patch changes server state.
    let effective = partial;
    const total =
      itemsWindow.totalCount || latestResult?.total_count || 0;
    const switchingToManual = partial.sort?.field === "manual";
    const supplied = partial.manual_order;
    if (total > 0 && (switchingToManual || supplied !== undefined)) {
      if (
        switchingToManual &&
        (supplied === undefined || supplied.length < total)
      ) {
        const fullOrder = await fetchFullOrder();
        effective = { ...partial, manual_order: fullOrder };
      } else if (
        !switchingToManual &&
        supplied !== undefined &&
        supplied.length < total
      ) {
        const fullOrder = await fetchFullOrder();
        const suppliedSet = new Set(supplied);
        const merged = [
          ...supplied,
          ...fullOrder.filter((path) => !suppliedSet.has(path)),
        ];
        effective = { ...partial, manual_order: merged };
      }
    }
    if (disposed) return undefined;

    const previousLayout = result.peek()?.state.layout;
    if (partial.layout !== undefined) {
      const nextLayout = partial.layout;
      result.update((prev) => {
        if (!prev || prev.state.layout === nextLayout) return prev;
        latestResult = {
          ...prev,
          state: { ...prev.state, layout: nextLayout },
        };
        return latestResult;
      });
    }

    try {
      const next = await patchFolderView({
        path: folderPath,
        offset: 0,
        count: isLayoutOnly ? 0 : FOLDER_WINDOW_SIZE,
        search: debouncedSearch.peek() || undefined,
        ...effective,
      }, endpoints);
      if (disposed) return undefined;
      if (isLayoutOnly) {
        error.set(null);
        return next;
      }
      const resolved =
        currentLayoutGen !== layoutGen
          ? next
          : {
              ...next,
              state: {
                ...next.state,
                layout: partial.layout ?? next.state.layout,
              },
            };
      itemsWindow.clear();
      loadedFolder = null;
      applyResult(resolved, 0);
      error.set(null);
      return resolved;
    } catch (cause) {
      if (
        !disposed &&
        partial.layout !== undefined &&
        previousLayout !== undefined &&
        currentLayoutGen === layoutGen
      ) {
        const rollbackLayout = previousLayout;
        result.update((prev) =>
          prev
            ? {
                ...prev,
                state: { ...prev.state, layout: rollbackLayout },
              }
            : prev,
        );
      }
      throw cause;
    }
  }

  async function reset(): Promise<FolderViewResult> {
    const next = await resetFolderView({
      path: folderPath,
      offset: 0,
      count: FOLDER_WINDOW_SIZE,
      search: debouncedSearch.peek() || undefined,
    }, endpoints);
    if (disposed) return next;
    itemsWindow.clear();
    loadedFolder = null;
    applyResult(next, 0);
    error.set(null);
    return next;
  }

  let offVaultChanged: (() => void) | null = null;
  let vaultRefreshDebouncer: Debouncer | null = null;
  const onVaultChanged = options.services?.onVaultChanged;
  if (onVaultChanged) {
    vaultRefreshDebouncer = createDebouncer(() => {
      if (!disposed) void refresh();
    }, 250);
    offVaultChanged = onVaultChanged(() =>
      vaultRefreshDebouncer?.schedule(),
    );
  }

  function setSearch(value: string) {
    if (disposed) return;
    search.set(value);
    debounced.schedule();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    gen += 1;
    debounced.dispose();
    vaultRefreshDebouncer?.dispose();
    vaultRefreshDebouncer = null;
    offVaultChanged?.();
    offVaultChanged = null;
    inFlight.clear();
    activeRanges.clear();
    itemsWindow.clear();
    latestPage = null;
    latestResult = null;
  }

  void refresh();

  return {
    folderPath,
    result,
    items,
    totalCount,
    error,
    loading,
    search,
    setSearch,
    window: itemsWindow,
    refresh,
    ensureRange,
    getEntryAt,
    indexForPath,
    fetchFullOrder,
    patch,
    reset,
    dispose,
  };
}
