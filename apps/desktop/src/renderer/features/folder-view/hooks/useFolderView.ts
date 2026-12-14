import { useCallback, useEffect, useRef, useState } from "react";
import { SparsePagedWindow, folderPathFromUri, isFolderUri } from "@workspace/utils";
import { useVaultRevision } from "@workspace/views";
import {
  FOLDER_WINDOW_SIZE,
  patchFolderView,
  resetFolderView,
  runFolderViewWindow,
  type PatchFolderViewInput,
} from "../lib/commands";
import type { FolderViewResult } from "../types";

/**
 * Loads continuous windows of one folder (`folder://` URI or canonical path).
 * Re-fetches on vault revision changes via the shared store subscription
 * (`useVaultRevision`), mirroring `useBaseTable`.
 */
export function useFolderView(folderUri: string) {
  const folderPath = isFolderUri(folderUri) ? folderPathFromUri(folderUri) : folderUri;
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
  const inFlightRef = useRef<Set<number>>(new Set());
  const [itemsWindow] = useState(
    () => new SparsePagedWindow<FolderViewResult["items"][number]>(),
  );
  const [sparseItems, setSparseItems] = useState<
    readonly (FolderViewResult["items"][number] | undefined)[]
  >([]);
  const loadedFolderRef = useRef<string | null>(null);
  const searchRef = useRef(debouncedSearch);
  searchRef.current = debouncedSearch;
  const pathRef = useRef(folderPath);
  pathRef.current = folderPath;
  const layoutRef = useRef(result?.state.layout);
  layoutRef.current = result?.state.layout;

  const applyResult = useCallback(
    (next: FolderViewResult, offset: number) => {
      if (loadedFolderRef.current !== next.folder_path) {
        itemsWindow.clear();
        loadedFolderRef.current = next.folder_path;
      }
      itemsWindow.setPage(offset, next.items, next.total_count);
      setSparseItems(itemsWindow.toSparseArray());
      setResult({ ...next, items: itemsWindow.toDenseArray() });
    },
    [itemsWindow],
  );

  const refresh = useCallback(async () => {
    const gen = ++genRef.current;
    inFlightRef.current.clear();
    itemsWindow.clear();
    loadedFolderRef.current = null;
    setSparseItems([]);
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
      setSparseItems([]);
      setError(String(cause));
      setResult(null);
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [applyResult, debouncedSearch, folderPath, itemsWindow]);

  const ensureRange = useCallback(
    (startIndex: number, endIndex: number) => {
      const total = itemsWindow.totalCount;
      if (total <= 0) return;
      const clampedStart = Math.max(0, startIndex);
      const clampedEnd = Math.min(total - 1, endIndex);
      if (clampedEnd < clampedStart) return;
      const missingIndex = itemsWindow.firstMissingIndex(clampedStart, clampedEnd);
      if (missingIndex === undefined) return;
      const missingOffset = Math.floor(missingIndex / FOLDER_WINDOW_SIZE) * FOLDER_WINDOW_SIZE;
      if (inFlightRef.current.has(missingOffset)) return;
      const gen = genRef.current;
      inFlightRef.current.add(missingOffset);
      void runFolderViewWindow({
        path: pathRef.current,
        offset: missingOffset,
        search: searchRef.current || undefined,
      })
        .then((page) => {
          if (gen !== genRef.current) return;
          applyResult(page, missingOffset!);
        })
        .catch(() => undefined)
        .finally(() => inFlightRef.current.delete(missingOffset!));
    },
    [applyResult, itemsWindow],
  );

  const patch = useCallback(
    async (partial: Omit<PatchFolderViewInput, "path">) => {
      const isLayoutOnly =
        partial.layout !== undefined &&
        partial.sort === undefined &&
        partial.folders_first === undefined &&
        partial.manual_order === undefined;
      const layoutGen = partial.layout !== undefined ? ++layoutGenRef.current : layoutGenRef.current;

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
          ...partial,
        });
        if (isLayoutOnly) {
          setError(null);
          return next;
        }
        const resolved =
          layoutGen !== layoutGenRef.current
            ? next
            : { ...next, state: { ...next.state, layout: partial.layout ?? next.state.layout } };
        itemsWindow.clear();
        loadedFolderRef.current = null;
        applyResult(resolved, 0);
        setError(null);
        return resolved;
      } catch (cause) {
        if (partial.layout !== undefined && previousLayout !== undefined && layoutGen === layoutGenRef.current) {
          const rollbackLayout = previousLayout;
          setResult((prev) =>
            prev ? { ...prev, state: { ...prev.state, layout: rollbackLayout } } : prev,
          );
        }
        throw cause;
      }
    },
    [applyResult, debouncedSearch, folderPath, itemsWindow],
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

  const vaultRevision = useVaultRevision();
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
    if (vaultRevision === 0) return;
    const timer = setTimeout(() => void latestRefresh.current(), 250);
    return () => clearTimeout(timer);
  }, [vaultRevision]);

  return {
    folderPath,
    result,
    items: result?.items ?? [],
    error,
    loading,
    search: searchInput,
    setSearch: setSearchInput,
    debouncedSearch,
    refresh,
    ensureRange,
    patch,
    reset,
    window: itemsWindow,
    sparseItems,
  };
}
