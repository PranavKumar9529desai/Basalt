import { useCallback, useEffect, useRef, useState } from "react";
import {
  useVaultRevision,
  viewStateRegistry,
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

/** Loads continuous viewport windows of a `.base` or `folder://` query. */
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
  const rowsByIndexRef = useRef<Map<number, BaseRow>>(new Map());
  const totalAvailableRef = useRef(0);

  const refresh = useCallback(async () => {
    const gen = ++queryGenRef.current;
    inFlightOffsetsRef.current.clear();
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
      rowsByIndexRef.current.clear();
      next.rows.forEach((row, index) => {
        rowsByIndexRef.current.set(index, row);
      });
      totalAvailableRef.current = next.available;
      setResult(next);
      setError(null);
    } catch (cause) {
      if (gen !== queryGenRef.current) return;
      setError(String(cause));
      setResult(null);
    } finally {
      if (gen === queryGenRef.current) {
        setLoading(false);
      }
    }
  }, [tab.path, view, search]);

  const ensureRange = useCallback(
    (startIndex: number, endIndex: number) => {
      const available = totalAvailableRef.current;
      if (available <= 0) return;
      const clampedStart = Math.max(0, startIndex);
      const clampedEnd = Math.min(available - 1, endIndex);
      if (clampedEnd < clampedStart) return;

      let missingOffset: number | null = null;
      for (let i = clampedStart; i <= clampedEnd; i++) {
        if (!rowsByIndexRef.current.has(i)) {
          missingOffset = Math.floor(i / BASE_WINDOW_SIZE) * BASE_WINDOW_SIZE;
          break;
        }
      }
      if (missingOffset === null) return;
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
          pageResult.rows.forEach((row, idx) => {
            rowsByIndexRef.current.set(missingOffset + idx, row);
          });
          totalAvailableRef.current = pageResult.available;
          setResult((prev) => {
            if (!prev) return pageResult;
            const mergedRows: BaseRow[] = [];
            const maxLoaded = Math.max(
              prev.rows.length,
              missingOffset + pageResult.rows.length,
            );
            for (let idx = 0; idx < maxLoaded; idx++) {
              const row = rowsByIndexRef.current.get(idx);
              if (row) mergedRows.push(row);
            }
            return {
              ...prev,
              available: pageResult.available,
              total: pageResult.total,
              rows: mergedRows,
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
    [tab.path, view, search],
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
    return viewStateRegistry.register(tab.id, {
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
  };
}
