import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, RefObject } from "react";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import { useDebouncedValue, useEventListener } from "@workspace/utils/react";
import { expectSuccess } from "@workspace/platform";
import { type ViewProps, getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { computeGridTemplateColumns } from "../lib/formatCell";
import { notifyBasesBenchReady } from "../lib/benchHook";
import { orderColumnsByIds } from "../lib/columnDrag";
import { rowKey } from "../lib/rowIdentity";
import type {
  BaseCellValue,
  BaseControllerSource,
  BaseLayoutId,
  BaseRow,
} from "../types";
import type { TableRowHeight } from "../components/BasesLayoutBody";
import { type BaseSort } from "../components/ListBody.helpers";
import { useBaseTable } from "./useBaseTable";
import { useBaseConfigActions } from "./useBaseConfigActions";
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
export function useBasesController({
  tab,
  sectionRef,
  source,
}: UseBasesControllerOptions) {
  const services = useViewServices();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 150);

  const {
    result,
    error,
    loading,
    view,
    setView,
    refresh,
    ensureRange,
    sparseRows,
  } = useBaseTable(tab, debouncedSearch);

  const controllerSource: BaseControllerSource = useMemo(
    () => ({
      source: source?.source ?? tab.path,
      thisPath: source?.thisPath ?? tab.path,
      saveTarget: source?.saveTarget ?? result?.backing_base_path ?? tab.path,
    }),
    [
      result?.backing_base_path,
      source?.saveTarget,
      source?.source,
      source?.thisPath,
      tab.path,
    ],
  );

  const [showLoadingSkeleton, setShowLoadingSkeleton] = useState(false);
  useEffect(() => {
    if (!loading || result) {
      setShowLoadingSkeleton(false);
      return;
    }
    const timer = setTimeout(
      () => setShowLoadingSkeleton(true),
      LOADING_SKELETON_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [loading, result]);

  // CAS baseline for config patches: the revision read from the .base file
  // (open_base_with_rev), advanced by every successful patch's written rev.
  const saveTarget = controllerSource.saveTarget;
  const baseRevRef = useRef<string | null>(null);
  const baseRevFlightRef = useRef<Promise<string | null> | null>(null);
  const readBaseRev = useCallback(async (): Promise<string | null> => {
    if (baseRevRef.current) return baseRevRef.current;
    // Not a .base target: no CAS expectation to derive (legacy blind write).
    if (!saveTarget || !saveTarget.endsWith(".base")) return null;
    baseRevFlightRef.current ??= (async () => {
      try {
        const { rev } = await getViewEndpoints()
          .queries.open_base_with_rev({ path: saveTarget })
          .then(expectSuccess);
        baseRevRef.current = rev;
        return rev as string | null;
      } finally {
        baseRevFlightRef.current = null;
      }
    })();
    return baseRevFlightRef.current;
  }, [saveTarget]);
  useEffect(() => {
    baseRevRef.current = null;
    // The patch fails closed on a read error; the preload is best-effort.
    void readBaseRev().catch(() => undefined);
  }, [readBaseRev]);
  const patchCas = useMemo(
    () => ({
      expectedRev: readBaseRev,
      onSavedRev: (rev: string) => {
        baseRevRef.current = rev;
      },
      onPatchFailed: () => {
        baseRevRef.current = null;
      },
    }),
    [readBaseRev],
  );
  const { patch, newItem } = useBaseConfigActions(
    controllerSource.saveTarget ?? tab.path,
    view,
    refresh,
    undefined,
    patchCas,
  );
  const visibleRows = useMemo(() => result?.rows ?? [], [result]);
  const { openNote, openRow } = useNoteActions();
  const [notice, setNotice] = useState<string | null>(null);
  const [layoutOverride, setLayoutOverride] = useState<BaseLayoutId | null>(
    null,
  );
  const [columnSizeOverrides, setColumnSizeOverrides] = useState<
    Record<string, number>
  >({});
  const [previewColumnIds, setPreviewColumnIds] = useState<string[] | null>(
    null,
  );
  const [tableSelectedPaths, setTableSelectedPaths] = useState<string[]>([]);

  const editablePropertyIds = useMemo(
    () =>
      new Set(
        (result?.properties ?? [])
          .filter((descriptor) => descriptor.editable)
          .map((d) => d.id),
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

  const viewType = layoutOverride ?? result?.view_type ?? "cards";
  const resultSort = result?.view_state.sort;
  const activeSort = useMemo(() => resultSort ?? [], [resultSort]);
  const displayRows = visibleRows;

  const navKey = `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
  const [prevNavKey, setPrevNavKey] = useState(navKey);
  if (prevNavKey !== navKey) {
    setPrevNavKey(navKey);
    setNotice(null);
    setTableSelectedPaths([]);
    setLayoutOverride(null);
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
      previewColumnIds.join("\u0000") ===
      columns.map((column) => column.id).join("\u0000");
    if (caughtUp) setPreviewColumnIds(null);
  }, [columns, previewColumnIds]);

  const handleReorderColumns = useCallback(
    (ids: string[]) => {
      if (
        ids.join("\u0000") === columns.map((column) => column.id).join("\u0000")
      )
        return;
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

  const onRowClick = (row: BaseRow, event?: ReactMouseEvent) =>
    openRow(row, event);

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
        return prev.includes(key)
          ? prev.filter((item) => item !== key)
          : [...prev, key];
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
        const destination = normalizePath(
          joinPath(action.folderValue, basename(action.path)),
        );
        if (destination === normalizePath(action.path)) return;
        const applyMove = async () => {
          await (services.endpoints ?? getViewEndpoints()).queries
            .move_paths({
              source_paths: [action.path],
              destination_rel_path: action.folderValue || null,
            })
            .then(expectSuccess);
          return [{ from: action.path, to: destination }];
        };
        const moved = services.runPathMove
          ? services.runPathMove(applyMove)
          : applyMove();
        void moved
          .then(refresh)
          .catch((err: unknown) => setNotice(String(err)));
        return;
      }
      void propertyEditor.apply({
        propertyId: action.propertyId,
        rowKeys: [action.rowId],
        edit: action.edit,
      });
    },
    [editablePropertyIds, groupByProp, propertyEditor, refresh, services],
  );

  const handleResizeColumn = useCallback(
    (columnId: string, width: number) => {
      setColumnSizeOverrides((prev) => ({ ...prev, [columnId]: width }));
      const nextSizes = {
        ...persistedColumnSizes,
        ...columnSizeOverrides,
        [columnId]: width,
      };
      void patch({ view_data: { ...viewData, columnSize: nextSizes } }).catch(
        (err: unknown) => setNotice(String(err)),
      );
    },
    [columnSizeOverrides, patch, persistedColumnSizes, viewData],
  );

  const handleLayoutChange = (nextType: BaseLayoutId) => {
    setLayoutOverride(nextType);
  };

  useEventListener(window, "keydown", (event) => {
    if (
      !(event instanceof KeyboardEvent) ||
      !(event.metaKey || event.ctrlKey) ||
      !event.shiftKey
    ) {
      return;
    }
    if (event.key !== "PageUp" && event.key !== "PageDown") return;
    const views = result?.views ?? [];
    if (views.length <= 1) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    const currentIdx = Math.max(0, views.indexOf(result?.view ?? views[0]));
    const nextIdx =
      (currentIdx + (event.key === "PageDown" ? 1 : -1) + views.length) %
      views.length;
    setLayoutOverride(null);
    setView(views[nextIdx]);
  });

  const handleSortChange = (nextSort: BaseSort[]) => {
    void patch({ sort: nextSort.length ? nextSort : null }).catch(
      (err: unknown) => setNotice(String(err)),
    );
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

  const imageProperty =
    typeof viewData.image === "string" ? viewData.image : undefined;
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
    visibleRows,
    sparseRows,
    displayRows,
    openNote,
    openRow,
    notice,
    setNotice,
    setLayoutOverride,
    viewType,
    activeSort,
    activeSelectedPaths: tableSelectedPaths,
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
  };
}
