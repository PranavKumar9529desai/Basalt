import { useCallback, useEffect, useMemo, useState } from "react";
import type { MouseEvent as ReactMouseEvent, RefObject } from "react";
import { isFolderUri, useEventListener } from "@workspace/utils";
import { useViewServices, type ViewProps } from "@workspace/views";
import { computeGridTemplateColumns } from "../lib/formatCell";
import { notifyBasesBenchReady } from "../lib/benchHook";
import { orderColumnsByIds } from "../lib/columnDrag";
import { orderItemsByPaths } from "../lib/gridDrag";
import { rowKey } from "../lib/rowIdentity";
import { resolveManualPathOrder } from "../lib/table";
import type { BaseCellValue, BaseControllerSource, BaseLayoutId, BaseRow } from "../types";
import type { TableRowHeight } from "../components/BaseTableGrid";
import { type BaseSort, sortBaseRows } from "../components/ListBody.helpers";
import { useBaseTable } from "./useBaseTable";
import { useBaseConfigActions } from "./useBaseConfigActions";
import { useFolderBaseActions } from "./useFolderBaseActions";
import { useFolderEntrySelection } from "./useFolderEntrySelection";
import { useNoteActions } from "./useNoteActions";
import { resolveGroupDrop } from "../components/KanbanBody";
import { usePropertyEditor } from "./usePropertyEditor";

const LOADING_SKELETON_DELAY_MS = 120;

export interface UseBasesControllerOptions {
  tab: ViewProps["tab"];
  sectionRef: RefObject<HTMLElement | null>;
  source?: BaseControllerSource;
}

/** Coordinates query, layout overrides, selection, and property mutations for a Base view. */
export function useBasesController({ tab, sectionRef, source }: UseBasesControllerOptions) {
  const services = useViewServices();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);

  const { result, error, loading, view, setView, refresh, ensureRange } =
    useBaseTable(tab, debouncedSearch);

  const controllerSource: BaseControllerSource = useMemo(
    () => ({
      source: source?.source ?? tab.path,
      thisPath: source?.thisPath ?? tab.path,
      saveTarget: source?.saveTarget ?? result?.backing_base_path ?? tab.path,
    }),
    [result?.backing_base_path, source?.saveTarget, source?.source, source?.thisPath, tab.path],
  );

  const [showLoadingSkeleton, setShowLoadingSkeleton] = useState(false);
  useEffect(() => {
    if (!loading || result) {
      setShowLoadingSkeleton(false);
      return;
    }
    const timer = setTimeout(() => setShowLoadingSkeleton(true), LOADING_SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loading, result]);

  const { patch, newItem } = useBaseConfigActions(
    controllerSource.saveTarget ?? tab.path,
    view,
    refresh,
  );
  const folderActions = useFolderBaseActions(tab.id, tab.path, refresh);
  const visibleRows = useMemo(() => result?.rows ?? [], [result]);
  const folderPaths = useMemo(
    () => new Set(visibleRows.filter((row) => row.is_folder).map((row) => row.path)),
    [visibleRows],
  );
  const noteScope = useMemo(() => ({ tabId: tab.id, folderPaths }), [tab.id, folderPaths]);
  const { openNote, openRow } = useNoteActions(noteScope);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragAdoptionNotice, setDragAdoptionNotice] = useState<string | null>(null);
  const [layoutOverride, setLayoutOverride] = useState<BaseLayoutId | null>(null);
  const [virtualSort, setVirtualSort] = useState<BaseSort[] | null>(null);
  const [manualOrder, setManualOrder] = useState<string[] | null>(null);
  const [foldersFirstOverride, setFoldersFirstOverride] = useState<boolean | null>(null);
  const [columnSizeOverrides, setColumnSizeOverrides] = useState<Record<string, number>>({});
  const [previewColumnIds, setPreviewColumnIds] = useState<string[] | null>(null);
  const [tableSelectedPaths, setTableSelectedPaths] = useState<string[]>([]);

  const editablePropertyIds = useMemo(
    () =>
      new Set(
        (result?.properties ?? []).filter((descriptor) => descriptor.editable).map((d) => d.id),
      ),
    [result],
  );

  const propertyEditor = usePropertyEditor({
    containerRef: sectionRef,
    rows: visibleRows,
    editablePropertyIds,
    onRefresh: refresh,
    onNotice: setNotice,
  });

  const isVirtualFolder = isFolderUri(tab.path) && !result?.backing_base_path;
  const viewType = layoutOverride ?? result?.view_type ?? "cards";
  const isFolderEntrySurface =
    isFolderUri(tab.path) && (viewType === "cards" || viewType === "list");
  const foldersFirst = foldersFirstOverride ?? result?.folders_first ?? true;
  const resultSort = result?.view_state.sort;
  const activeSort = useMemo(
    () => (isVirtualFolder && virtualSort ? virtualSort : (resultSort ?? [])),
    [isVirtualFolder, virtualSort, resultSort],
  );
  const isManualSort = activeSort[0]?.property === "manual";
  const displayRows = useMemo(() => {
    if (isManualSort) return manualOrder ? orderItemsByPaths(visibleRows, manualOrder) : visibleRows;
    if (!isVirtualFolder || (virtualSort === null && foldersFirstOverride === null)) {
      return visibleRows;
    }
    return sortBaseRows(visibleRows, activeSort, foldersFirst);
  }, [
    isManualSort,
    manualOrder,
    isVirtualFolder,
    virtualSort,
    foldersFirstOverride,
    activeSort,
    foldersFirst,
    visibleRows,
  ]);

  const entrySelection = useFolderEntrySelection({
    rows: visibleRows,
    orderedRows: displayRows,
    tab,
    selectionEnabled: isFolderEntrySurface,
    deleteEntry: folderActions.deleteEntry,
    refresh,
    openPath: openNote,
    onError: setNotice,
  });
  const activeSelectedPaths = isFolderEntrySurface
    ? entrySelection.selectedPaths
    : tableSelectedPaths;

  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    setNotice(null);
    setDragAdoptionNotice(null);
    entrySelection.clear();
    entrySelection.closeDialog();
    setTableSelectedPaths([]);
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    setColumnSizeOverrides({});
    setPreviewColumnIds(null);
    propertyEditor.resetHistory();
  }

  const columns = useMemo(() => result?.columns ?? [], [result]);
  const viewData = useMemo(() => result?.view_data ?? {}, [result]);
  const persistedColumnSizes = useMemo(() => {
    const raw = viewData.columnSize;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw as Record<string, number>;
  }, [viewData]);

  // Live column-drag preview: template (and TableBody rendering) follow
  // the preview order until the committed order catches up after drop.
  const orderedColumns = useMemo(
    () => orderColumnsByIds(columns, previewColumnIds),
    [columns, previewColumnIds],
  );
  useEffect(() => {
    if (!previewColumnIds) return;
    const caughtUp =
      previewColumnIds.join("\u0000") === columns.map((column) => column.id).join("\u0000");
    if (caughtUp) setPreviewColumnIds(null);
  }, [columns, previewColumnIds]);

  const handleReorderColumns = useCallback(
    (ids: string[]) => {
      if (ids.join("\u0000") === columns.map((column) => column.id).join("\u0000")) return;
      void patch({ order: ids }).catch((err: unknown) => {
        // A failed commit leaves the file at the old order; clearing the
        // preview keeps the table aligned with the saved order. A newer
        // drag's preview (different ids) survives the rejection.
        setPreviewColumnIds((prev) =>
          prev?.join("\u0000") === ids.join("\u0000") ? null : prev,
        );
        setNotice(String(err));
      });
    },
    [columns, patch],
  );

  const gridTemplateColumns = useMemo(
    () =>
      computeGridTemplateColumns(orderedColumns, {
        ...persistedColumnSizes,
        ...columnSizeOverrides,
      }),
    [orderedColumns, columnSizeOverrides, persistedColumnSizes],
  );

  const onRowClick = (row: BaseRow, event?: ReactMouseEvent) => openRow(row, event);

  const handleToggleTableRowSelection = useCallback(
    (key: string, shiftKey: boolean) => {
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
        return prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key];
      });
    },
    [displayRows],
  );

  const groupByProp = result?.view_state.group_by?.property ?? null;
  const handleDropToGroup = useCallback(
    (rowId: string, groupValue: BaseCellValue | null) => {
      const action = resolveGroupDrop(
        groupByProp,
        rowId,
        groupValue,
        groupByProp ? editablePropertyIds.has(groupByProp) : false,
      );
      if (!action) return;
      if (action.kind === "notice") {
        setNotice(action.message);
        return;
      }
      if (action.kind === "move-to-folder") {
        void folderActions
          .moveToFolder(action.path, action.folderValue)
          .catch((err: unknown) => setNotice(String(err)));
        return;
      }
      void propertyEditor.apply({
        propertyId: action.propertyId,
        rowKeys: [action.rowId],
        edit: action.edit,
      });
    },
    [editablePropertyIds, folderActions, groupByProp, propertyEditor],
  );

  const handleResizeColumn = useCallback(
    (columnId: string, width: number) => {
      setColumnSizeOverrides((prev) => ({ ...prev, [columnId]: width }));
      if (isVirtualFolder) return;
      const nextSizes = { ...persistedColumnSizes, ...columnSizeOverrides, [columnId]: width };
      void patch({ view_data: { ...viewData, columnSize: nextSizes } }).catch((err: unknown) =>
        setNotice(String(err)),
      );
    },
    [columnSizeOverrides, isVirtualFolder, patch, persistedColumnSizes, viewData],
  );

  const handleLayoutChange = (nextType: BaseLayoutId) => {
    setLayoutOverride(nextType);
    if (isVirtualFolder && (nextType === "cards" || nextType === "list")) {
      void folderActions
        .patchFolderBase({ view_type: nextType })
        .catch((err: unknown) => setNotice(String(err)));
    }
  };

  useEventListener(window, "keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || !(event.metaKey || event.ctrlKey) || !event.shiftKey) {
      return;
    }
    if (event.key !== "PageUp" && event.key !== "PageDown") return;
    const views = result?.views ?? [];
    if (views.length <= 1) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    const currentIdx = Math.max(0, views.indexOf(result?.view ?? views[0]));
    const nextIdx = (currentIdx + (event.key === "PageDown" ? 1 : -1) + views.length) % views.length;
    setLayoutOverride(null);
    setView(views[nextIdx]);
  });

  const handleSortChange = (nextSort: BaseSort[]) => {
    const switchingToManual = nextSort[0]?.property === "manual" && !isManualSort;
    let nextManualPaths = manualOrder;
    if (switchingToManual && !nextManualPaths) {
      nextManualPaths = result?.manual_order?.length
        ? resolveManualPathOrder(visibleRows, result.manual_order)
        : displayRows.map((row) => rowKey(row));
      setManualOrder(nextManualPaths);
    }
    if (isVirtualFolder) {
      setVirtualSort(nextSort);
      const patchPayload = switchingToManual
        ? { sort: nextSort, manual_order: nextManualPaths ?? [] }
        : { sort: nextSort };
      void folderActions
        .patchFolderBase(patchPayload)
        .catch((err: unknown) => setNotice(String(err)));
      return;
    }
    void patch({ sort: nextSort.length ? nextSort : null }).catch((err: unknown) =>
      setNotice(String(err)),
    );
  };

  const handleToggleFoldersFirst = () => {
    const next = !foldersFirst;
    setFoldersFirstOverride(next);
    if (isVirtualFolder) {
      void folderActions
        .patchFolderBase({ folders_first: next })
        .catch((err: unknown) => setNotice(String(err)));
    }
  };

  const handleManualReorder = (nextPaths: string[]) => {
    setManualOrder(nextPaths);
    if (!isVirtualFolder) return;
    if (!isManualSort) {
      const manualSort: BaseSort[] = [{ property: "manual", direction: "asc" }];
      setVirtualSort(manualSort);
      setDragAdoptionNotice("Switched sort to Manual order to preserve your card arrangement.");
      void folderActions
        .patchFolderBase({ sort: manualSort, manual_order: nextPaths })
        .catch((err: unknown) => setNotice(String(err)));
      return;
    }
    void folderActions
      .patchFolderBase({ manual_order: nextPaths })
      .catch((err: unknown) => setNotice(String(err)));
  };

  const handleResetToDefault = async () => {
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    setDragAdoptionNotice(null);
    await folderActions.resetFolderBase();
  };

  const handleSaveAsBase = async () => {
    setLayoutOverride(null);
    setVirtualSort(null);
    setManualOrder(null);
    setFoldersFirstOverride(null);
    const saved = await folderActions.saveFolderAsBase();
    services.showNotice?.(`Saved ${saved.path}`);
  };

  useEffect(() => {
    if (loading || !result) return;
    notifyBasesBenchReady({
      path: tab.path,
      rowCount: displayRows.length,
      viewType,
      viewName: result.view,
      total: result.total,
    });
  }, [loading, result, tab.path, displayRows, viewType]);

  const imageProperty = typeof viewData.image === "string" ? viewData.image : undefined;
  const rowHeight = (
    typeof viewData.rowHeight === "string" ? viewData.rowHeight : "short"
  ) as TableRowHeight;

  return {
    controllerSource,
    search,
    setSearch,
    result,
    error,
    loading,
    showLoadingSkeleton,
    setView,
    refresh,
    ensureRange,
    patch,
    newItem,
    folderActions,
    visibleRows,
    displayRows,
    folderPaths,
    openNote,
    openRow,
    notice,
    setNotice,
    dragAdoptionNotice,
    setDragAdoptionNotice,
    setLayoutOverride,
    viewType,
    isFolderEntrySurface,
    foldersFirst,
    activeSort,
    isManualSort,
    entrySelection,
    activeSelectedPaths,
    tableSelectedPaths,
    setTableSelectedPaths,
    navKey,
    columns,
    viewData,
    gridTemplateColumns,
    previewColumnIds,
    onPreviewColumnOrder: setPreviewColumnIds,
    onReorderColumns: handleReorderColumns,
    groupByProp,
    imageProperty,
    rowHeight,
    propertyEditor,
    onRowClick,
    handleToggleTableRowSelection,
    handleDropToGroup,
    handleResizeColumn,
    handleLayoutChange,
    handleSortChange,
    handleToggleFoldersFirst,
    handleManualReorder,
    handleResetToDefault,
    handleSaveAsBase,
  };
}
