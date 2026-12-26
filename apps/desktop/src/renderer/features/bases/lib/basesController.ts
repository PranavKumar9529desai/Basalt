/**
 * Native Bases view controller (ADR-0151): coordinates the paged query
 * window, property mutations, config patch CAS chain, layout overrides,
 * selection, sort/resize/group-drop actions, and view-state persistence.
 */
import { DisposableStore } from "@workspace/utils/pure";
import { expectSuccess } from "@workspace/platform";
import { requireBasesEndpoints } from "./basesHost";
import { computeGridTemplateColumns } from "./formatCell";
import { notifyBasesBenchReady } from "./benchHook";
import { orderColumnsByIds } from "./columnDrag";
import { rowKey } from "./rowIdentity";
import { openBasesNote, openBasesRow } from "./noteActions";
import {
  createBaseTableController,
  type BaseTableTab,
} from "./baseTableController";
import {
  createBaseConfigActions,
  type BasePatchCas,
} from "./baseConfigController";
import { createPropertyEditorController } from "./propertyEditorController";
import { runGroupDrop } from "./groupDropRunner";
import {
  basesNavKey,
  columnSizesFromViewData,
} from "./basesControllerHelpers";
import type { BaseSort } from "../components/ListBody.helpers";
import type {
  BasesController,
  BasesControllerOptions,
  BasesControllerState,
  TableRowHeight,
} from "./basesControllerTypes";
import type {
  BaseCellValue,
  BaseControllerSource,
  BaseLayoutId,
  BaseRow,
} from "../types";

export type {
  BasesController,
  BasesControllerOptions,
  BasesControllerState,
  TableRowHeight,
} from "./basesControllerTypes";

const LOADING_SKELETON_DELAY_MS = 120;
const SEARCH_DEBOUNCE_MS = 150;

export function createBasesController(
  options: BasesControllerOptions,
): BasesController {
  const disposables = new DisposableStore();
  const source = options.source;
  let tab: BaseTableTab = { ...options.tab };
  let navKey = basesNavKey(tab);
  let notice: string | null = null;
  let layoutOverride: BaseLayoutId | null = null;
  let columnSizeOverrides: Record<string, number> = {};
  let previewColumnIds: string[] | null = null;
  let tableSelectedPaths: string[] = [];
  let search = "";
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let skeletonTimer: ReturnType<typeof setTimeout> | null = null;
  let showLoadingSkeleton = false;
  let disposed = false;
  let lastSaveTarget: string | undefined;
  let baseRev: string | null = null;
  let baseRevFlight: Promise<string | null> | null = null;
  let lastBenchKey = "";

  const notify = () => {
    if (!disposed) options.onStateChange?.();
  };

  const table = createBaseTableController(tab, "");

  const saveTarget = (): string =>
    source?.saveTarget ?? table.getSnapshot().result?.backing_base_path ?? tab.path;
  const controllerSource = (): BaseControllerSource => ({
    source: source?.source ?? tab.path,
    thisPath: source?.thisPath ?? tab.path,
    saveTarget: saveTarget(),
  });

  const readBaseRev = async (): Promise<string | null> => {
    if (baseRev) return baseRev;
    const target = saveTarget();
    if (!target || !target.endsWith(".base")) return null;
    baseRevFlight ??= (async () => {
      try {
        const { rev } = await requireBasesEndpoints()
          .queries.open_base_with_rev({ path: target })
          .then(expectSuccess);
        baseRev = rev;
        return rev as string | null;
      } finally {
        baseRevFlight = null;
      }
    })();
    return baseRevFlight;
  };

  const patchCas: BasePatchCas = {
    expectedRev: readBaseRev,
    onSavedRev: (rev) => {
      baseRev = rev;
    },
    onPatchFailed: () => {
      baseRev = null;
    },
  };

  function setNoticeInternal(message: string | null) {
    if (notice === message) return;
    notice = message;
    notify();
  }

  function currentViewType(): BaseLayoutId {
    return (
      layoutOverride ??
      ((table.getSnapshot().result?.view_type ?? "cards") as BaseLayoutId)
    );
  }

  const propertyEditor = createPropertyEditorController({
    getContainer: options.getContainer,
    rows: [],
    onRefresh: () => table.refresh(),
    onNotice: setNoticeInternal,
    onChange: notify,
  });

  const config = createBaseConfigActions(() => ({
    path: saveTarget(),
    view: table.getView(),
    search: table.getSearch().trim() || null,
    refresh: () => table.refresh(),
    onQueryResult: (next) => table.adoptResult(next),
    cas: patchCas,
  }));

  function setNotice(message: string | null) {
    setNoticeInternal(message);
  }

  const syncSaveTarget = () => {
    const next = saveTarget();
    if (next === lastSaveTarget) return;
    lastSaveTarget = next;
    baseRev = null;
    baseRevFlight = null;
    void readBaseRev().catch(() => undefined);
  };

  const clearSkeletonTimer = () => {
    if (skeletonTimer) clearTimeout(skeletonTimer);
    skeletonTimer = null;
  };

  const syncSkeleton = () => {
    const snapshot = table.getSnapshot();
    if (!snapshot.loading || snapshot.result) {
      clearSkeletonTimer();
      if (showLoadingSkeleton) {
        showLoadingSkeleton = false;
        queueMicrotask(notify);
      }
      return;
    }
    if (showLoadingSkeleton || skeletonTimer) return;
    skeletonTimer = setTimeout(() => {
      skeletonTimer = null;
      if (disposed) return;
      const current = table.getSnapshot();
      if (current.loading && !current.result) {
        showLoadingSkeleton = true;
        notify();
      }
    }, LOADING_SKELETON_DELAY_MS);
  };

  const maybeBenchReady = () => {
    const snapshot = table.getSnapshot();
    if (snapshot.loading || !snapshot.result) return;
    const viewType = currentViewType();
    const key = [
      tab.path,
      snapshot.result.view,
      viewType,
      snapshot.result.total,
      snapshot.result.rows.length,
    ].join("\u0000");
    if (key === lastBenchKey) return;
    lastBenchKey = key;
    notifyBasesBenchReady({
      path: tab.path,
      rowCount: snapshot.result.rows.length,
      viewType,
      viewName: snapshot.result.view,
      total: snapshot.result.total,
    });
  };

  const columnsOf = () => table.getSnapshot().result?.columns ?? [];

  const syncDerived = () => {
    const snapshot = table.getSnapshot();
    const result = snapshot.result;
    if (!result) {
      propertyEditor.updateContext({ rows: [], editablePropertyIds: new Set() });
      syncSaveTarget();
      syncSkeleton();
      return;
    }
    const editable = new Set(
      (result.properties ?? [])
        .filter((descriptor) => descriptor.editable)
        .map((d) => d.id),
    );
    propertyEditor.updateContext({
      rows: result.rows,
      editablePropertyIds: editable,
    });
    if (previewColumnIds) {
      const caughtUp =
        previewColumnIds.join("\u0000") ===
        result.columns.map((column) => column.id).join("\u0000");
      if (caughtUp) previewColumnIds = null;
    }
    syncSaveTarget();
    syncSkeleton();
  };

  table.subscribe(() => {
    if (disposed) return;
    syncDerived();
    maybeBenchReady();
    notify();
  });
  syncDerived();

  const setView = (next: string | undefined) => {
    if (disposed) return;
    columnSizeOverrides = {};
    previewColumnIds = null;
    table.setView(next);
  };

  const setSearch = (next: string) => {
    if (disposed || next === search) return;
    search = next;
    notify();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      if (!disposed) table.setSearch(search);
    }, SEARCH_DEBOUNCE_MS);
  };

  const refresh = () => table.refresh();
  const ensureRange = (startIndex: number, endIndex: number) =>
    table.ensureRange(startIndex, endIndex);

  const setLayoutOverride = (next: BaseLayoutId | null) => {
    if (disposed || layoutOverride === next) return;
    layoutOverride = next;
    maybeBenchReady();
    notify();
  };

  const setTableSelectedPaths = (
    next: string[] | ((prev: string[]) => string[]),
  ) => {
    if (disposed) return;
    const value = typeof next === "function" ? next(tableSelectedPaths) : next;
    if (value === tableSelectedPaths) return;
    tableSelectedPaths = value;
    notify();
  };

  const handleReorderColumns = (ids: string[]) => {
    if (
      ids.join("\u0000") ===
      columnsOf()
        .map((column) => column.id)
        .join("\u0000")
    ) {
      return;
    }
    void config.patch({ order: ids }).catch((err: unknown) => {
      // A failed commit leaves the file at the old order; clearing the preview
      // keeps the table aligned with the saved order. A newer drag's preview
      // (different ids) survives the rejection.
      if (previewColumnIds?.join("\u0000") === ids.join("\u0000")) {
        previewColumnIds = null;
        notify();
      }
      setNotice(String(err));
    });
  };

  const onPreviewColumnOrder = (ids: string[] | null) => {
    if (disposed) return;
    previewColumnIds = ids;
    notify();
  };

  const onRowClick = (row: BaseRow, event?: MouseEvent) => {
    openBasesRow(row, event);
  };

  const onToggleTableRowSelection = (key: string, shiftKey: boolean) => {
    const displayRows = table.getSnapshot().result?.rows ?? [];
    setTableSelectedPaths((prev) => {
      if (shiftKey && prev.length > 0) {
        const last = prev[prev.length - 1]!;
        const keys = displayRows.map((row) => rowKey(row));
        const a = keys.indexOf(last);
        const b = keys.indexOf(key);
        if (a >= 0 && b >= 0) {
          const slice = keys.slice(Math.min(a, b), Math.max(a, b) + 1);
          return Array.from(new Set([...prev, ...slice]));
        }
      }
      return prev.includes(key)
        ? prev.filter((item) => item !== key)
        : [...prev, key];
    });
  };

  const onDropToGroup = (rowId: string, groupValue: BaseCellValue | null) => {
    runGroupDrop({
      result: table.getSnapshot().result,
      rowId,
      groupValue,
      propertyEditor,
      setNotice,
      refresh: () => table.refresh(),
    });
  };

  const onResizeColumn = (columnId: string, width: number, commit = true) => {
    columnSizeOverrides = { ...columnSizeOverrides, [columnId]: width };
    notify();
    if (!commit) return;
    const viewData = table.getSnapshot().result?.view_data ?? {};
    const persisted = columnSizesFromViewData(viewData);
    const nextSizes = {
      ...persisted,
      ...columnSizeOverrides,
      [columnId]: width,
    };
    void config
      .patch({ view_data: { ...viewData, columnSize: nextSizes } })
      .catch((err: unknown) => setNotice(String(err)));
  };

  const onSortChange = (nextSort: BaseSort[]) => {
    void config
      .patch({ sort: nextSort.length ? nextSort : null })
      .catch((err: unknown) => setNotice(String(err)));
  };

  disposables.addEventListener(window, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (
      !(keyEvent.metaKey || keyEvent.ctrlKey) ||
      !keyEvent.shiftKey ||
      (keyEvent.key !== "PageUp" && keyEvent.key !== "PageDown")
    ) {
      return;
    }
    const result = table.getSnapshot().result;
    const views = result?.views ?? [];
    if (views.length <= 1) return;
    const target = keyEvent.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    keyEvent.preventDefault();
    const currentIdx = Math.max(0, views.indexOf(result?.view ?? views[0]));
    const nextIdx =
      (currentIdx + (keyEvent.key === "PageDown" ? 1 : -1) + views.length) %
      views.length;
    layoutOverride = null;
    table.setView(views[nextIdx]);
  });

  const updateTab = (next: BaseTableTab) => {
    if (disposed) return;
    const nextKey = basesNavKey(next);
    if (nextKey === navKey) {
      tab = { ...next };
      table.updateTab(tab);
      return;
    }
    tab = { ...next };
    navKey = nextKey;
    notice = null;
    tableSelectedPaths = [];
    layoutOverride = null;
    columnSizeOverrides = {};
    previewColumnIds = null;
    propertyEditor.resetHistory();
    table.updateTab(tab);
    syncDerived();
    notify();
  };

  return {
    getState(): BasesControllerState {
      const snapshot = table.getSnapshot();
      const result = snapshot.result;
      const columns = result?.columns ?? [];
      const viewData = result?.view_data ?? {};
      const persistedColumnSizes = columnSizesFromViewData(viewData);
      const orderedColumns = orderColumnsByIds(columns, previewColumnIds);
      const displayRows = result?.rows ?? [];
      return {
        tab,
        controllerSource: controllerSource(),
        search,
        result,
        error: snapshot.error,
        loading: snapshot.loading,
        showLoadingSkeleton,
        view: snapshot.view,
        visibleRows: displayRows,
        sparseRows: snapshot.sparseRows,
        displayRows,
        notice,
        viewType: currentViewType(),
        activeSort: result?.view_state.sort ?? [],
        activeSelectedPaths: tableSelectedPaths,
        tableSelectedPaths,
        navKey,
        columns,
        viewData,
        columnSizes: {
          ...persistedColumnSizes,
          ...columnSizeOverrides,
        },
        gridTemplateColumns: computeGridTemplateColumns(orderedColumns, {
          ...persistedColumnSizes,
          ...columnSizeOverrides,
        }),
        previewColumnIds,
        groupByProp: result?.view_state.group_by?.property ?? null,
        imageProperty:
          typeof viewData.image === "string" ? viewData.image : undefined,
        rowHeight: (typeof viewData.rowHeight === "string"
          ? viewData.rowHeight
          : "short") as TableRowHeight,
        propertyEditor,
      };
    },
    getViewState() {
      return { type: "base", view: table.getView(), page: 0 };
    },
    updateTab,
    setSearch,
    setView,
    refresh,
    ensureRange,
    setNotice,
    setLayoutOverride,
    setTableSelectedPaths,
    patch: (change) => config.patch(change),
    newItem: () => config.newItem(),
    openNote: (path, eventOrMode) => openBasesNote(path, eventOrMode),
    openRow: (row, eventOrMode) => openBasesRow(row, eventOrMode),
    onRowClick,
    onToggleTableRowSelection,
    onDropToGroup,
    onSortChange,
    onResizeColumn,
    onPreviewColumnOrder,
    onReorderColumns: handleReorderColumns,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = null;
      clearSkeletonTimer();
      disposables.dispose();
      propertyEditor.dispose();
      table.dispose();
    },
  };
}
