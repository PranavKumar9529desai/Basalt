import { useCallback, useEffect, useRef, useState } from "react";
import { SparsePagedWindow } from "@workspace/utils";
import { getViewServices, type ViewProps } from "@workspace/views";
import { markBasesStage } from "../lib/benchHook";
import { runBaseWindow } from "../lib/commands";
import type { BaseResult, BaseRow, BaseViewState } from "../types";

/** Initial and incremental continuous window size for `runBaseWindow`. */
export const BASE_WINDOW_SIZE = 120;

/**
 * Outcome of loading a flat range: the ranges still open after the fetch
 * attempts (a failed page stays open for the next `ensureRange` call) and
 * the sparse snapshot the caller can read rows from without waiting for a
 * re-render.
 */
export interface EnsureRangeResult {
  complete: boolean;
  missingRanges: Array<[number, number]>;
  sparseRows: readonly (BaseRow | undefined)[];
  totalCount: number;
}

function initialState(tab: ViewProps["tab"]): BaseViewState {
  const state = tab.viewState;
  if (
    state &&
    typeof state === "object" &&
    (state as { type?: unknown }).type === "base"
  ) {
    const candidate = state as Partial<BaseViewState>;
    return {
      type: "base",
      view: typeof candidate.view === "string" ? candidate.view : undefined,
      page: typeof candidate.page === "number" ? candidate.page : 0,
    };
  }
  return { type: "base", page: 0 };
}

/**
 * Loads continuous viewport windows of a `.base` query into one sparse
 * flat index space shared by every layout. Refresh fetches the first page
 * and swaps the window in one state batch, so the rows on screen (and any
 * in-progress edit rendered from them) stay mounted while the fetch runs.
 */
export function useBaseTable(tab: ViewProps["tab"], search: string) {
  const initialRef = useRef<BaseViewState>(initialState(tab));
  const [view, setView] = useState<string | undefined>(initialRef.current.view);
  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    const nextState = initialState(tab);
    setView(nextState.view);
  }
  const [result, setResult] = useState<BaseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const queryGenRef = useRef(0);
  const inFlightPagesRef = useRef(new Map<number, Promise<void>>());
  const latestPageRef = useRef<BaseResult | null>(null);
  const windowDirtyRef = useRef(false);
  const [rowsWindow] = useState(() => new SparsePagedWindow<BaseRow>());
  const [sparseRows, setSparseRows] = useState<
    readonly (BaseRow | undefined)[]
  >([]);

  const publishWindow = useCallback(() => {
    setSparseRows(rowsWindow.toSparseArray());
    setResult((prev) => {
      const meta = latestPageRef.current;
      if (!prev && !meta) return prev;
      const base = prev ?? meta!;
      return {
        ...base,
        total: meta?.total ?? base.total,
        available: rowsWindow.totalCount,
        rows: rowsWindow.toDenseArray(),
      };
    });
  }, [rowsWindow]);

  const refresh = useCallback(async () => {
    const gen = ++queryGenRef.current;
    inFlightPagesRef.current.clear();
    setLoading(true);
    markBasesStage("run_base.start");
    try {
      const next = await runBaseWindow({
        path: tab.path,
        view: view ?? null,
        offset: 0,
        count: BASE_WINDOW_SIZE,
        search: search.trim() || null,
      });
      if (gen !== queryGenRef.current) return;
      markBasesStage("run_base.done");
      // The window mutation is invisible to React until the state batch
      // below renders, so the old rows stay on screen during the fetch and
      // the new first page replaces them in a single commit.
      rowsWindow.clear();
      rowsWindow.setPage(0, next.rows, next.available);
      latestPageRef.current = next;
      windowDirtyRef.current = false;
      publishWindow();
      setError(null);
    } catch (cause) {
      if (gen !== queryGenRef.current) return;
      // A failed refresh leaves the previous result on screen; the error
      // banner reports the failure instead of blanking the view.
      setError(String(cause));
      if (!latestPageRef.current) {
        rowsWindow.clear();
        setSparseRows([]);
        setResult(null);
      }
    } finally {
      if (gen === queryGenRef.current) {
        setLoading(false);
      }
    }
  }, [publishWindow, rowsWindow, tab.path, view, search]);

  const ensureRange = useCallback(
    async (
      startIndex: number,
      endIndex: number,
    ): Promise<EnsureRangeResult> => {
      const gen = queryGenRef.current;
      const snapshot = (): EnsureRangeResult => {
        const totalCount = rowsWindow.totalCount;
        const clampedStart = Math.max(0, Math.floor(startIndex));
        const clampedEnd = Math.min(totalCount - 1, Math.floor(endIndex));
        const missingRanges =
          totalCount > 0 && clampedEnd >= clampedStart
            ? rowsWindow.missingRanges(clampedStart, clampedEnd)
            : [];
        return {
          complete: missingRanges.length === 0,
          missingRanges,
          sparseRows: rowsWindow.toSparseArray(),
          totalCount,
        };
      };
      const total = rowsWindow.totalCount;
      if (total <= 0) return snapshot();
      const clampedStart = Math.max(0, Math.floor(startIndex));
      const clampedEnd = Math.min(total - 1, Math.floor(endIndex));
      if (clampedEnd < clampedStart) return snapshot();

      const fetchPage = (offset: number): Promise<void> => {
        const existing = inFlightPagesRef.current.get(offset);
        if (existing) return existing;
        const promise = runBaseWindow({
          path: tab.path,
          view: view ?? null,
          offset,
          count: BASE_WINDOW_SIZE,
          search: search.trim() || null,
        })
          .then((pageResult) => {
            if (gen !== queryGenRef.current) return;
            rowsWindow.setPage(offset, pageResult.rows, pageResult.available);
            latestPageRef.current = pageResult;
            windowDirtyRef.current = true;
          })
          .catch(() => {
            // The page stays missing; a later range request retries it.
          })
          .finally(() => {
            if (gen === queryGenRef.current) {
              inFlightPagesRef.current.delete(offset);
            }
          });
        inFlightPagesRef.current.set(offset, promise);
        return promise;
      };

      // Fetch every page covering a missing range, then re-check: a page
      // that landed short leaves a smaller hole for the next cycle, and a
      // page that failed is excluded from this call's remaining cycles so
      // the next range request is the retry.
      const failedOffsets = new Set<number>();
      for (;;) {
        const missing = rowsWindow.missingRanges(clampedStart, clampedEnd);
        if (missing.length === 0) break;
        const offsets = new Set<number>();
        for (const [gapStart, gapEnd] of missing) {
          for (
            let offset =
              Math.floor(gapStart / BASE_WINDOW_SIZE) * BASE_WINDOW_SIZE;
            offset <= gapEnd;
            offset += BASE_WINDOW_SIZE
          ) {
            if (!failedOffsets.has(offset)) offsets.add(offset);
          }
        }
        if (offsets.size === 0) break;
        const loadedBefore = rowsWindow.loadedCount;
        await Promise.all([...offsets].map((offset) => fetchPage(offset)));
        if (gen !== queryGenRef.current) break;
        for (const offset of offsets) {
          const pageStart = Math.max(offset, clampedStart);
          const pageEnd = Math.min(offset + BASE_WINDOW_SIZE - 1, clampedEnd);
          if (
            pageEnd >= pageStart &&
            rowsWindow.firstMissingIndex(pageStart, pageEnd) !== undefined
          ) {
            failedOffsets.add(offset);
          }
        }
        if (rowsWindow.loadedCount === loadedBefore) break;
      }

      if (gen === queryGenRef.current && windowDirtyRef.current) {
        windowDirtyRef.current = false;
        publishWindow();
      }
      return snapshot();
    },
    [publishWindow, rowsWindow, tab.path, view, search],
  );

  const changeView = useCallback((next: string | undefined) => {
    setView(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Vault freshness via the typed ingress seam (ADR-0140 decision 7):
  // any accepted batch can change query rows, so refresh debounced on
  // `onVaultChanged` instead of the deleted global revision counter.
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

  const viewRef = useRef(view);
  viewRef.current = view;
  const docRef = useRef({
    path: tab.path,
    docEpoch: tab.docEpoch,
    prevPath: tab.path,
  });
  if (docRef.current.docEpoch !== tab.docEpoch) {
    docRef.current = {
      prevPath: docRef.current.path,
      path: tab.path,
      docEpoch: tab.docEpoch,
    };
  } else if (docRef.current.path !== tab.path) {
    docRef.current = { ...docRef.current, path: tab.path };
  }
  useEffect(() => {
    const viewStates = getViewServices()?.viewStates;
    const providerEpoch = docRef.current.docEpoch;
    const reg = viewStates?.register(tab.id, {
      getViewState: (): BaseViewState => ({
        type: "base",
        view: viewRef.current,
        page: 0,
      }),
    });
    return () => {
      const current = docRef.current;
      const targetPath =
        current.docEpoch !== providerEpoch ? current.prevPath : current.path;
      viewStates?.harvestToPath(tab.id, targetPath);
      reg?.dispose();
    };
  }, [tab.id, tab.docEpoch]);

  return {
    result,
    error,
    loading,
    view,
    setView: changeView,
    refresh,
    ensureRange,
    window: rowsWindow,
    sparseRows,
  };
}
