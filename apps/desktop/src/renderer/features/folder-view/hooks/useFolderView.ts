import { useCallback, useEffect, useRef, useState } from "react";
import { folderPathFromUri, isFolderUri } from "@workspace/utils";
import { getViewServices } from "@workspace/views";
import {
  FOLDER_WINDOW_SIZE,
  patchFolderView,
  resetFolderView,
  runFolderViewWindow,
  type PatchFolderViewInput,
} from "../lib/commands";
import { FolderSparseWindow } from "../lib/folderSparseWindow";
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

/**
 * Loads continuous windows of one folder (`folder://` URI or canonical path)
 * into one sparse virtual index space sized by `totalCount`.
 *
 * `ensureRange` loops page fetches until the requested range is covered
 * (or a page fails, leaving its range reported for the next call), then
 * evicts pages outside a retained band around that range so the resident
 * entry count stays bounded while scrolling a large folder. Rows are
 * derived by virtual index via `getEntryAt`; `result.items` is only the
 * bounded dense projection of resident entries for dense consumers.
 * Re-fetches on vault changes via the typed ingress seam
 * (`onVaultChanged`), mirroring `useBaseTable`.
 */
export function useFolderView(folderUri: string) {
  const folderPath = isFolderUri(folderUri)
    ? folderPathFromUri(folderUri)
    : folderUri;
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 150);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const [result, setResult] = useState<FolderViewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const genRef = useRef(0);
  const layoutGenRef = useRef(0);
  const inFlightRef = useRef(new Map<number, Promise<void>>());
  const activeRangesRef = useRef(new Set<{ start: number; end: number }>());
  const [itemsWindow] = useState(
    () => new FolderSparseWindow<FolderEntry>(FOLDER_WINDOW_SIZE),
  );
  const windowDirtyRef = useRef(false);
  const loadedFolderRef = useRef<string | null>(null);
  const searchRef = useRef(debouncedSearch);
  searchRef.current = debouncedSearch;
  const pathRef = useRef(folderPath);
  pathRef.current = folderPath;
  const layoutRef = useRef(result?.state.layout);
  layoutRef.current = result?.state.layout;
  const latestResultRef = useRef<FolderViewResult | null>(null);
  latestResultRef.current = result;
  const latestPageRef = useRef<FolderViewResult | null>(null);

  const publishWindow = useCallback(
    (meta?: FolderViewResult) => {
      const base = meta ?? latestPageRef.current ?? latestResultRef.current;
      if (!base) return;
      setResult({
        ...base,
        items: itemsWindow.toDenseArray(),
        total_count: itemsWindow.totalCount,
      });
    },
    [itemsWindow],
  );

  const applyResult = useCallback(
    (next: FolderViewResult, offset: number) => {
      if (loadedFolderRef.current !== next.folder_path) {
        itemsWindow.clear();
        loadedFolderRef.current = next.folder_path;
      }
      itemsWindow.setPage(offset, next.items, next.total_count);
      latestPageRef.current = next;
      windowDirtyRef.current = false;
      publishWindow(next);
    },
    [itemsWindow, publishWindow],
  );

  const refresh = useCallback(async () => {
    const gen = ++genRef.current;
    inFlightRef.current.clear();
    itemsWindow.clear();
    loadedFolderRef.current = null;
    windowDirtyRef.current = false;
    setLoading(true);
    try {
      const next = await runFolderViewWindow({
        path: folderPath,
        offset: 0,
        count: FOLDER_WINDOW_SIZE,
        search: debouncedSearch || undefined,
      });
      if (gen !== genRef.current) return;
      itemsWindow.clear();
      loadedFolderRef.current = null;
      applyResult(next, 0);
      setError(null);
    } catch (cause) {
      if (gen !== genRef.current) return;
      itemsWindow.clear();
      loadedFolderRef.current = null;
      windowDirtyRef.current = false;
      setError(String(cause));
      setResult(null);
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [applyResult, debouncedSearch, folderPath, itemsWindow]);

  const ensureRange = useCallback(
    async (
      startIndex: number,
      endIndex: number,
    ): Promise<EnsureRangeResult> => {
      const gen = genRef.current;
      const snapshot = (): EnsureRangeResult => {
        const totalCount = itemsWindow.totalCount;
        const clampedStart = Math.max(0, Math.floor(startIndex));
        const clampedEnd = Math.min(totalCount - 1, Math.floor(endIndex));
        const missingRanges =
          totalCount > 0 && clampedEnd >= clampedStart
            ? itemsWindow.missingRanges(clampedStart, clampedEnd)
            : [];
        return {
          complete: missingRanges.length === 0,
          missingRanges,
          totalCount,
        };
      };
      const total = itemsWindow.totalCount;
      if (total <= 0) return snapshot();
      const clampedStart = Math.max(0, Math.floor(startIndex));
      const clampedEnd = Math.min(total - 1, Math.floor(endIndex));
      if (clampedEnd < clampedStart) return snapshot();

      // Eviction respects every range still being fetched: a keyboard
      // target fetch completing mid shift-extension would otherwise drop
      // the pages the wider span fetch just loaded (and vice versa).
      const activeRange = { start: clampedStart, end: clampedEnd };
      activeRangesRef.current.add(activeRange);
      try {
        const fetchPage = (offset: number): Promise<void> => {
          const existing = inFlightRef.current.get(offset);
          if (existing) return existing;
          const promise = runFolderViewWindow({
            path: pathRef.current,
            offset,
            count: FOLDER_WINDOW_SIZE,
            search: searchRef.current || undefined,
          })
            .then((page) => {
              if (gen !== genRef.current) return;
              if (loadedFolderRef.current !== page.folder_path) {
                itemsWindow.clear();
                loadedFolderRef.current = page.folder_path;
              }
              itemsWindow.setPage(offset, page.items, page.total_count);
              latestPageRef.current = page;
              windowDirtyRef.current = true;
            })
            .catch(() => {
              // The page stays missing; a later range request retries it.
            })
            .finally(() => {
              if (gen === genRef.current) inFlightRef.current.delete(offset);
            });
          inFlightRef.current.set(offset, promise);
          return promise;
        };

        // Fetch every page covering a missing range, then re-check: a page
        // that landed short leaves a smaller hole for the next cycle, and a
        // page that failed is excluded from this call's remaining cycles so
        // the next range request is the retry.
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
          if (gen !== genRef.current) break;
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

        if (gen === genRef.current) {
          // Evict pages far from every in-flight range so scrolling a large
          // folder keeps the resident entry count bounded without dropping
          // pages another concurrent fetch still needs.
          let keepStart = clampedStart;
          let keepEnd = clampedEnd;
          for (const range of activeRangesRef.current) {
            keepStart = Math.min(keepStart, range.start);
            keepEnd = Math.max(keepEnd, range.end);
          }
          const dropped = itemsWindow.evictOutsideViewport(
            keepStart,
            keepEnd,
            FOLDER_RETAIN_PAGES,
          );
          if (windowDirtyRef.current) {
            windowDirtyRef.current = false;
            publishWindow();
          } else if (dropped > 0) {
            publishWindow();
          }
        }
        return snapshot();
      } finally {
        activeRangesRef.current.delete(activeRange);
      }
    },
    [itemsWindow, publishWindow],
  );

  const getEntryAt = useCallback(
    (index: number): FolderEntry | undefined => itemsWindow.get(index),
    [itemsWindow],
  );

  /**
   * Every path in the folder's current evaluated order, fetched in chunks
   * whose entries are discarded after their paths are taken — the listing
   * itself stays out of the resident window. This is the full-order
   * source for manual-order persistence and select-all, not the loaded subset.
   */
  const fetchFullOrder = useCallback(async (): Promise<string[]> => {
    const paths: string[] = [];
    let total =
      itemsWindow.totalCount || latestResultRef.current?.total_count || 0;
    let offset = 0;
    for (;;) {
      const count =
        total > 0
          ? Math.min(FOLDER_FULL_ORDER_CHUNK, total - offset)
          : FOLDER_FULL_ORDER_CHUNK;
      if (total > 0 && count <= 0) break;
      const page = await runFolderViewWindow({
        path: pathRef.current,
        offset,
        count,
        search: searchRef.current || undefined,
      });
      total = page.total_count;
      if (page.items.length === 0) break;
      for (const entry of page.items) paths.push(entry.path);
      offset += page.items.length;
      if (offset >= total) break;
    }
    return paths;
  }, [itemsWindow]);

  const patch = useCallback(
    async (partial: Omit<PatchFolderViewInput, "path">) => {
      const isLayoutOnly =
        partial.layout !== undefined &&
        partial.sort === undefined &&
        partial.folders_first === undefined &&
        partial.manual_order === undefined;
      const layoutGen =
        partial.layout !== undefined
          ? ++layoutGenRef.current
          : layoutGenRef.current;

      // Switching to manual order (or persisting a reorder) cannot
      // persist the loaded subset alone: Rust appends untracked paths in name
      // order, scrambling everything past the first page. When the
      // supplied order does not cover the full folder, fetch the full
      // evaluated order first — before the patch changes server state —
      // and persist that instead.
      let effective = partial;
      const total =
        itemsWindow.totalCount || latestResultRef.current?.total_count || 0;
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

      const previousLayout = layoutRef.current;
      if (partial.layout !== undefined) {
        const nextLayout = partial.layout;
        setResult((prev) => {
          if (!prev || prev.state.layout === nextLayout) return prev;
          return { ...prev, state: { ...prev.state, layout: nextLayout } };
        });
      }

      try {
        const next = await patchFolderView({
          path: folderPath,
          offset: 0,
          count: isLayoutOnly ? 0 : FOLDER_WINDOW_SIZE,
          search: debouncedSearch || undefined,
          ...effective,
        });
        if (isLayoutOnly) {
          setError(null);
          return next;
        }
        const resolved =
          layoutGen !== layoutGenRef.current
            ? next
            : {
                ...next,
                state: {
                  ...next.state,
                  layout: partial.layout ?? next.state.layout,
                },
              };
        itemsWindow.clear();
        loadedFolderRef.current = null;
        applyResult(resolved, 0);
        setError(null);
        return resolved;
      } catch (cause) {
        if (
          partial.layout !== undefined &&
          previousLayout !== undefined &&
          layoutGen === layoutGenRef.current
        ) {
          const rollbackLayout = previousLayout;
          setResult((prev) =>
            prev
              ? { ...prev, state: { ...prev.state, layout: rollbackLayout } }
              : prev,
          );
        }
        throw cause;
      }
    },
    [applyResult, debouncedSearch, fetchFullOrder, folderPath, itemsWindow],
  );

  const reset = useCallback(async () => {
    const next = await resetFolderView({
      path: folderPath,
      offset: 0,
      count: FOLDER_WINDOW_SIZE,
      search: debouncedSearch || undefined,
    });
    itemsWindow.clear();
    loadedFolderRef.current = null;
    applyResult(next, 0);
    setError(null);
    return next;
  }, [applyResult, debouncedSearch, folderPath, itemsWindow]);

  useEffect(() => {
    itemsWindow.clear();
    loadedFolderRef.current = null;
    void refresh();
  }, [itemsWindow, refresh]);

  // Vault freshness via the typed ingress seam (ADR-0140 decision 7):
  // any accepted batch can change entries (add/remove/rename, mtime,
  // size), so refresh debounced on `onVaultChanged` instead of the
  // deleted global revision counter.
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
    const onVaultChanged = getViewServices()?.onVaultChanged;
    if (!onVaultChanged) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onVaultChanged(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void latestRefresh.current(), 250);
    });
    return () => {
      if (timer) clearTimeout(timer);
      off();
    };
  }, []);

  return {
    folderPath,
    result,
    items: result?.items ?? [],
    totalCount: result?.total_count ?? itemsWindow.totalCount,
    error,
    loading,
    search: searchInput,
    setSearch: setSearchInput,
    debouncedSearch,
    refresh,
    ensureRange,
    getEntryAt,
    fetchFullOrder,
    patch,
    reset,
    window: itemsWindow,
  };
}
