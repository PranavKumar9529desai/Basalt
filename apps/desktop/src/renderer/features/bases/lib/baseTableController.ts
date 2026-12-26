/**
 * Native Bases table data window controller (ADR-0151): continuous paged
 * windows over the Rust `run_base_window` query, vault-change refresh, and
 * leaf view-state registration without a UI framework.
 */
import { SparsePagedWindow } from "@workspace/utils/pure";
import { basesServices } from "./basesHost";
import { markBasesStage } from "./benchHook";
import { runBaseWindow } from "./commands";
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

export interface BaseTableTab {
  id: string;
  path: string;
  docEpoch?: number;
  viewState?: unknown;
}

export interface BaseTableSnapshot {
  result: BaseResult | null;
  error: string | null;
  loading: boolean;
  view: string | undefined;
  sparseRows: readonly (BaseRow | undefined)[];
  window: SparsePagedWindow<BaseRow>;
}

export interface BaseTableController {
  getSnapshot(): BaseTableSnapshot;
  getView(): string | undefined;
  getSearch(): string;
  setView(next: string | undefined): void;
  setSearch(next: string): void;
  updateTab(tab: BaseTableTab): void;
  currentTab(): BaseTableTab;
  adoptResult(next: BaseResult): void;
  refresh(): Promise<void>;
  ensureRange(startIndex: number, endIndex: number): Promise<EnsureRangeResult>;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function initialState(tab: BaseTableTab): BaseViewState {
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

function navKeyOf(tab: BaseTableTab): string {
  return `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
}

export function createBaseTableController(
  initialTab: BaseTableTab,
  initialSearch = "",
): BaseTableController {
  const listeners = new Set<() => void>();
  let tab: BaseTableTab = { ...initialTab };
  let search = initialSearch;
  let lastNavKey = navKeyOf(tab);
  let view: string | undefined = initialState(tab).view;
  let result: BaseResult | null = null;
  let error: string | null = null;
  let loading = true;
  let sparseRows: readonly (BaseRow | undefined)[] = [];
  let disposed = false;

  let queryGen = 0;
  const inFlightPages = new Map<number, Promise<void>>();
  let latestPage: BaseResult | null = null;
  let windowDirty = false;
  const rowsWindow = new SparsePagedWindow<BaseRow>();

  const notify = () => {
    if (disposed) return;
    for (const listener of Array.from(listeners)) listener();
  };

  const publishWindow = () => {
    sparseRows = rowsWindow.toSparseArray();
    const meta = latestPage;
    if (!result && !meta) return;
    const base = meta ?? result!;
    result = {
      ...base,
      total: meta?.total ?? base.total,
      available: rowsWindow.totalCount,
      rows: rowsWindow.toDenseArray(),
    };
  };

  const adoptResult = (next: BaseResult): void => {
    if (disposed) return;
    queryGen += 1;
    inFlightPages.clear();
    rowsWindow.clear();
    rowsWindow.setPage(0, next.rows, next.available);
    latestPage = next;
    windowDirty = false;
    loading = false;
    error = null;
    publishWindow();
    notify();
  };

  const refresh = async (): Promise<void> => {
    if (disposed) return;
    const gen = ++queryGen;
    inFlightPages.clear();
    loading = true;
    notify();
    markBasesStage("run_base.start");
    try {
      const next = await runBaseWindow({
        path: tab.path,
        view: view ?? null,
        offset: 0,
        count: BASE_WINDOW_SIZE,
        search: search.trim() || null,
      });
      if (disposed || gen !== queryGen) return;
      markBasesStage("run_base.done");
      // The window mutation is invisible until publishWindow notifies, so old
      // rows stay mounted while the fetch runs and swap in one update.
      rowsWindow.clear();
      rowsWindow.setPage(0, next.rows, next.available);
      latestPage = next;
      windowDirty = false;
      publishWindow();
      error = null;
    } catch (cause) {
      if (disposed || gen !== queryGen) return;
      // A failed refresh leaves the previous result on screen; the error
      // banner reports the failure instead of blanking the view.
      error = String(cause);
      if (!latestPage) {
        rowsWindow.clear();
        sparseRows = [];
        result = null;
      }
    } finally {
      if (!disposed && gen === queryGen) {
        loading = false;
        notify();
      }
    }
  };

  const ensureRange = async (
    startIndex: number,
    endIndex: number,
  ): Promise<EnsureRangeResult> => {
    const gen = queryGen;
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
      const existing = inFlightPages.get(offset);
      if (existing) return existing;
      const promise = runBaseWindow({
        path: tab.path,
        view: view ?? null,
        offset,
        count: BASE_WINDOW_SIZE,
        search: search.trim() || null,
      })
        .then((pageResult) => {
          if (disposed || gen !== queryGen) return;
          rowsWindow.setPage(offset, pageResult.rows, pageResult.available);
          latestPage = pageResult;
          windowDirty = true;
        })
        .catch(() => {
          // The page stays missing; a later range request retries it.
        })
        .finally(() => {
          if (!disposed && gen === queryGen) inFlightPages.delete(offset);
        });
      inFlightPages.set(offset, promise);
      return promise;
    };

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
      if (disposed || gen !== queryGen) break;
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

    if (!disposed && gen === queryGen && windowDirty) {
      windowDirty = false;
      publishWindow();
      notify();
    }
    return snapshot();
  };

  const offVaultChanged = basesServices()?.onVaultChanged;
  let vaultTimer: ReturnType<typeof setTimeout> | null = null;
  const unsubscribeVault = offVaultChanged?.(() => {
    if (vaultTimer) clearTimeout(vaultTimer);
    vaultTimer = setTimeout(() => {
      vaultTimer = null;
      void refresh();
    }, 250);
  });

  let providerTab: BaseTableTab = { ...tab };
  const viewStates = basesServices()?.viewStates;
  const registerProvider = (target: BaseTableTab) => {
    providerTab = { ...target };
    return viewStates?.register(target.id, {
      getViewState: (): BaseViewState => ({
        type: "base",
        view,
        page: 0,
      }),
    });
  };
  let provider = registerProvider(tab);
  let providerEpoch = tab.docEpoch;
  let docPath = tab.path;
  let prevDocPath = tab.path;

  const setView = (next: string | undefined) => {
    if (disposed || next === view) return;
    view = next;
    notify();
    void refresh();
  };

  const setSearch = (next: string) => {
    if (disposed || next === search) return;
    search = next;
    void refresh();
  };

  const updateTab = (next: BaseTableTab) => {
    if (disposed) return;
    const nextKey = navKeyOf(next);
    const nextState = initialState(next);
    tab = { ...next };
    docPath = next.path;
    if (nextKey === lastNavKey) return;
    lastNavKey = nextKey;
    if (nextState.view !== view) {
      view = nextState.view;
    }
    if (next.id !== providerTab.id || next.docEpoch !== providerEpoch) {
      const targetPath = next.docEpoch !== providerEpoch ? docPath : next.path;
      viewStates?.harvestToPath(providerTab.id, prevDocPath || targetPath);
      provider?.dispose();
      provider = registerProvider(next);
      providerEpoch = next.docEpoch;
    }
    prevDocPath = next.path;
    notify();
    void refresh();
  };

  // Start the initial load on the next microtask so callers can attach
  // listeners before the first state notification.
  queueMicrotask(() => {
    if (!disposed) void refresh();
  });

  return {
    getSnapshot(): BaseTableSnapshot {
      return { result, error, loading, view, sparseRows, window: rowsWindow };
    },
    getView: () => view,
    getSearch: () => search,
    setView,
    setSearch,
    updateTab,
    currentTab: () => tab,
    adoptResult,
    refresh,
    ensureRange,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      queryGen += 1;
      if (vaultTimer) clearTimeout(vaultTimer);
      vaultTimer = null;
      unsubscribeVault?.();
      provider?.dispose();
      provider = undefined;
      viewStates?.harvestToPath(providerTab.id, docPath);
      listeners.clear();
    },
  };
}
