import { useCallback, useEffect, useRef, useState } from "react";
import { expectSuccess, queries, type BaseResult } from "@workspace/platform";
import {
  useVaultRevision,
  viewStateRegistry,
  type ViewProps,
} from "@workspace/views";
import { markBasesStage } from "../lib/benchHook";
import type { BaseViewState } from "../types";

/** Rows requested per page; the engine caps this at 500. */
export const BASE_PAGE_SIZE = 200;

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

/** Loads one page of a `.base` query and keeps view/page in leaf view state. */
export function useBaseTable(tab: ViewProps["tab"], search: string) {
  const initialRef = useRef<BaseViewState>(initialState(tab));
  const [view, setView] = useState<string | undefined>(initialRef.current.view);
  const [page, setPage] = useState(initialRef.current.page);
  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    const nextState = initialState(tab);
    setView(nextState.view);
    setPage(nextState.page);
  }
  const [result, setResult] = useState<BaseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    markBasesStage("run_base.start");
    try {
      const next = await queries
        .run_base({
          path: tab.path,
          view: view ?? null,
          page,
          page_size: BASE_PAGE_SIZE,
          search: search.trim() || null,
        })
        .then(expectSuccess);
      markBasesStage("run_base.done");
      setResult(next);
      setError(null);
      if (page > 0 && page * next.page_size >= next.available) {
        setPage(Math.max(0, Math.ceil(next.available / next.page_size) - 1));
      }
    } catch (cause) {
      setError(String(cause));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [tab.path, view, page, search]);

  const changeView = useCallback((next: string | undefined) => {
    setView(next);
    setPage(0);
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
      getViewState: (): BaseViewState => ({ type: "base", view, page }),
    }).dispose;
  }, [tab.id, view, page]);

  return {
    result,
    error,
    loading,
    view,
    setView: changeView,
    page,
    setPage,
    refresh,
  };
}
