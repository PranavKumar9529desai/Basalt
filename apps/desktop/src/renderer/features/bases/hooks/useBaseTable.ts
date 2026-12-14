import { useCallback, useEffect, useRef, useState } from "react";
import { SparsePagedWindow } from "@workspace/utils";
import {
  getViewServices,
  useVaultRevision,
  type ViewProps,
} from "@workspace/views";
import { markBasesStage } from "../lib/benchHook";
import { runBaseWindow } from "../lib/commands";
import type { BaseResult, BaseRow, BaseViewState } from "../types";

/** Initial and incremental continuous window size for `runBaseWindow`. */
export const BASE_WINDOW_SIZE = 120;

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

/** Loads continuous viewport windows of a `.base` query. */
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
  const inFlightOffsetsRef = useRef<Set<number>>(new Set());
  const [rowsWindow] = useState(() => new SparsePagedWindow<BaseRow>());
  const [sparseRows, setSparseRows] = useState<readonly (BaseRow | undefined)[]>(
    [],
  );

  const refresh = useCallback(async () => {
    const gen = ++queryGenRef.current;
    inFlightOffsetsRef.current.clear();
    rowsWindow.clear();
    setSparseRows([]);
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
      rowsWindow.clear();
      rowsWindow.setPage(0, next.rows, next.available);
      setSparseRows(rowsWindow.toSparseArray());
      setResult({ ...next, rows: rowsWindow.toDenseArray() });
      setError(null);
    } catch (cause) {
      if (gen !== queryGenRef.current) return;
      rowsWindow.clear();
      setSparseRows([]);
      setError(String(cause));
      setResult(null);
    } finally {
      if (gen === queryGenRef.current) {
        setLoading(false);
      }
    }
  }, [rowsWindow, tab.path, view, search]);

  const ensureRange = useCallback(
    (startIndex: number, endIndex: number) => {
      const available = rowsWindow.totalCount;
      if (available <= 0) return;
      const clampedStart = Math.max(0, startIndex);
      const clampedEnd = Math.min(available - 1, endIndex);
      if (clampedEnd < clampedStart) return;

      const missingIndex = rowsWindow.firstMissingIndex(clampedStart, clampedEnd);
      if (missingIndex === undefined) return;
      const missingOffset = Math.floor(missingIndex / BASE_WINDOW_SIZE) * BASE_WINDOW_SIZE;
      if (inFlightOffsetsRef.current.has(missingOffset)) return;

      const gen = queryGenRef.current;
      inFlightOffsetsRef.current.add(missingOffset);
      void runBaseWindow({
        path: tab.path,
        view: view ?? null,
        offset: missingOffset,
        count: BASE_WINDOW_SIZE,
        search: search.trim() || null,
      })
        .then((pageResult) => {
          if (gen !== queryGenRef.current) return;
          rowsWindow.setPage(missingOffset, pageResult.rows, pageResult.available);
          setSparseRows(rowsWindow.toSparseArray());
          const denseRows = rowsWindow.toDenseArray();
          setResult((prev) => {
            if (!prev) return { ...pageResult, rows: denseRows };
            return {
              ...prev,
              available: pageResult.available,
              total: pageResult.total,
              rows: denseRows,
            };
          });
        })
        .catch(() => {
          // Non-fatal window fetch failure; user can retry on next scroll.
        })
        .finally(() => {
          inFlightOffsetsRef.current.delete(missingOffset);
        });
    },
    [rowsWindow, tab.path, view, search],
  );

  const changeView = useCallback((next: string | undefined) => {
    setView(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const vaultRevision = useVaultRevision();
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
    if (vaultRevision === 0) return;
    const timer = setTimeout(() => void latestRefresh.current(), 250);
    return () => clearTimeout(timer);
  }, [vaultRevision]);

  useEffect(() => {
    return getViewServices()?.viewStates?.register(tab.id, {
      getViewState: (): BaseViewState => ({ type: "base", view, page: 0 }),
    }).dispose;
  }, [tab.id, view]);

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
