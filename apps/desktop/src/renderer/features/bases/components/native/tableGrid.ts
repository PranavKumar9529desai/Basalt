/**
 * Native Vanilla TS + Signal + `@tanstack/virtual-core` Bases Table Grid
 * (T38 / #637 proof slice, ADR-0151). Delegates header rendering, row DOM
 * construction, and keyboard navigation to sibling modules so every file stays
 * under the file-size budget.
 */
import { Virtualizer, elementScroll, observeElementOffset, observeElementRect } from "@tanstack/virtual-core";
import { sashBorder } from "@workspace/ui/components/sash";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore, signal } from "@workspace/utils/pure";
import type { EnsureRangeResult } from "../../lib/baseTableController";
import { sameCellCoord, type CellCoord } from "../../lib/cellCoord";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import { orderColumnsByIds } from "../../lib/columnDrag";
import { rowKey } from "../../lib/rowIdentity";
import { buildRowKeyIndex, flatToVisualIndex, groupSegments, remapFlatIndexByRowKey,
  segmentsFromLoadedRows, visualCountForSegments, visualSlotAt, type GroupSegment } from "../../lib/sparseIndexSpace";
import { isEditableNotePath } from "../../lib/table";
import type { BaseCellValue, BaseResult, BaseRow } from "../../types";
import type { BaseSort } from "../ListBody.helpers";
import { mountTableGridHeader } from "./tableGridHeader";
import { createColumnDragController } from "./tableGridColumnDrag";
import { createTableRowDrag } from "./tableRowDrag";
import { mountTableGridContextMenu } from "./tableGridMenu";
import { createTableGridRangeActions } from "./tableGridRange";
import { handleTableGridKeyDown, moveTableGridEditTab } from "./tableGridKeyboard";
import {
  GROUP_HEADER_HEIGHT,
  ROW_HEIGHT_PX,
  buildTableRow,
  syncTableSelectionStyles,
  type MountedTableRow,
  type NativeTableRowHeight,
} from "./tableGridRow";

export type { NativeTableRowHeight } from "./tableGridRow";
export interface BaseTableGridInput {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups: BaseResult["groups"];
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  rowHeight?: NativeTableRowHeight;
  sort?: BaseSort[];
  previewColumnIds?: string[] | null;
  identityProperty?: string;
  selectedPaths?: readonly string[];
  onClearRowSelection?: () => void;
  onSelectAllRows?: () => void;
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number, commit?: boolean) => void;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onRowClick: (row: BaseRow, event?: MouseEvent) => void;
  onOpenPath?: (path: string, event?: MouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  ensureRange?: (startIndex: number, endIndex: number) => Promise<EnsureRangeResult>;
  onNotice?: (message: string) => void;
  onToggleRowSelection?: (path: string, shiftKey: boolean, fallbackAnchor?: string | null) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  onRefresh: () => Promise<void>;
}
export interface NativeBaseTableGridHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  update(next: BaseTableGridInput): void;
  getFocusCell(): CellCoord | null;
  getEditingCell(): CellCoord | null;
  destroy(): void;
}
export function mountBaseTableGrid(
  containerEl: HTMLElement,
  initial: BaseTableGridInput,
  portalContainer?: HTMLElement,
): NativeBaseTableGridHandle {
  const disposables = new DisposableStore();
  let props: BaseTableGridInput = { ...initial };
  let disposed = false;

  const anchorCell = signal<CellCoord | null>(null);
  const focusCell = signal<CellCoord | null>(null);
  const editingCell = signal<CellCoord | null>(null);

  let prevFlatRows: readonly (BaseRow | undefined)[] =
    props.sparseRows ?? props.rows;
  let segments: GroupSegment[] = [];
  let flatTotal = 0;

  const computeSegments = () => {
    const flatRows = props.sparseRows ?? props.rows;
    if (props.sparseRows !== undefined) {
      const fromCounts = groupSegments(
        props.groups,
        props.totalCount ?? props.sparseRows.length,
      );
      segments =
        fromCounts ??
        segmentsFromLoadedRows(
          props.sparseRows.filter((row): row is BaseRow => row !== undefined),
          props.groups,
        );
    } else {
      segments = segmentsFromLoadedRows(props.rows, props.groups);
    }
    flatTotal = segments.reduce((sum, segment) => sum + segment.count, 0);
    return flatRows;
  };
  computeSegments();

  const rowAtFlat = (flatIndex: number): BaseRow | undefined => (props.sparseRows ?? props.rows)[flatIndex];
  const getSelectedRowKeys = () => props.selectedPaths ?? [];
  const displayColumns = () => orderColumnsByIds(props.columns, props.previewColumnIds);

  const canEditCoord = (coord: CellCoord): boolean => {
    const row = rowAtFlat(coord.rowIndex);
    const col = displayColumns()[coord.colIndex];
    return Boolean(
      row &&
        col &&
        !row.is_folder &&
        col.editable &&
        isEditableNotePath(row.path),
    );
  };

  const rangeActions = createTableGridRangeActions({
    getAnchor: () => anchorCell.get(),
    getFocus: () => focusCell.get(),
    getColumns: () => displayColumns(),
    getFlatRows: () => props.sparseRows ?? props.rows,
    getEnsureRange: () => props.ensureRange,
    getEditor: () => props.editor,
    getNotice: () => props.onNotice,
  });
  disposables.add(() => rangeActions.dispose());

  const scrollEl = document.createElement("div");
  scrollEl.tabIndex = 0;
  scrollEl.setAttribute("role", "grid");
  scrollEl.setAttribute("aria-label", "Base results");
  scrollEl.className = "min-h-0 flex-1 overflow-auto focus:outline-none";
  let ignoreScrollCloseUntil = 0;
  disposables.addEventListener(scrollEl, "scroll", () => {
    if (!editingCell.get() || Date.now() < ignoreScrollCloseUntil) return;
    editingCell.set(null);
    renderRows();
  });

  const rootEl = document.createElement("div");
  rootEl.className = "relative min-w-full w-max";
  const headerRow = document.createElement("div");
  headerRow.setAttribute("role", "rowgroup");
  headerRow.className = cn("sticky top-0 z-10 grid bg-[var(--sat-surface-2)] sat-type-label font-medium text-[var(--sat-text-muted)]", sashBorder("bottom"));
  const dragController = createColumnDragController({
    getColumns: () => displayColumns(),
    getCommittedIds: () => props.columns.map((column) => column.id),
    getHeaderRects: () =>
      Array.from(headerRow.querySelectorAll<HTMLElement>("[data-reflow-key]"))
        .map((el) => {
          const id = el.dataset.reflowKey;
          if (!id) return null;
          const rect = el.getBoundingClientRect();
          return { id, left: rect.left, width: rect.width };
        })
        .filter((rect): rect is { id: string; left: number; width: number } => rect !== null),
    onPreviewOrder: (ids) => {
      props.onPreviewColumnOrder?.(ids);
    },
    onCommitOrder: (ids) => {
      props.onReorderColumns?.(ids);
    },
  });
  disposables.add(() => dragController.destroy());
  const rowDrag = createTableRowDrag(() => segments);
  disposables.add(() => rowDrag.destroy());
  const emptyEl = document.createElement("div");
  emptyEl.className = "p-4 sat-type-compact text-[var(--sat-text-muted)]";
  emptyEl.textContent = "No columns to display.";
  const bodyEl = document.createElement("div");
  bodyEl.className = "relative";

  rootEl.append(headerRow, bodyEl);
  scrollEl.append(emptyEl, rootEl);
  containerEl.appendChild(scrollEl);

  const headerButtons: Array<{ destroy(): void }> = [];
  const headerController = mountTableGridHeader({
    headerRow,
    headerButtons,
    emptyEl,
    rootEl,
    getCols: () => displayColumns(),
    getCommittedColumns: () => props.columns,
    getGridTemplateColumns: () => props.gridTemplateColumns,
    getSort: () => props.sort ?? [],
    getOnSortColumn: () => props.onSortColumn,
    getOnResizeColumn: () => props.onResizeColumn,
    getOnReorderColumns: () => props.onReorderColumns,
    getDragController: () => dragController,
  });
  const renderHeaders = () => headerController.render();

  const mountedRows = new Map<string, MountedTableRow>();
  const syncSelection = () =>
    syncTableSelectionStyles(
      mountedRows,
      anchorCell.get(),
      focusCell.get(),
      editingCell.get(),
      props.selectedPaths ?? [],
    );

  const teardownRow = (rec: MountedTableRow) => {
    for (const h of rec.cellHandles) h.destroy();
    rec.cellHandles.length = 0;
    rec.disposables.dispose();
    rec.el.remove();
  };

  const rowHeightPx = () =>
    ROW_HEIGHT_PX[props.rowHeight ?? "short"] ?? ROW_HEIGHT_PX.short;

  let renderRows = (): void => {};
  const virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: visualCountForSegments(segments, false),
    getScrollElement: () => scrollEl,
    estimateSize: (index) =>
      visualSlotAt(index, segments, false)?.kind === "header"
        ? GROUP_HEADER_HEIGHT
        : rowHeightPx(),
    overscan: 8,
    initialRect: { width: 800, height: 600 },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) return;
        cb(rect);
      }),
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => {
      renderRows();
    },
  });

  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();

  const scrollToFlatIndex = (flatIndex: number) => {
    const visualIndex = flatToVisualIndex(flatIndex, segments, false);
    if (visualIndex !== undefined) {
      if (editingCell.get()) ignoreScrollCloseUntil = Date.now() + 150;
      virtualizer.scrollToIndex(visualIndex, { align: "auto" });
    }
  };

  const handleTabMove = (direction: 1 | -1) => {
    moveTableGridEditTab(direction, {
      anchorCell,
      focusCell,
      editingCell,
      flatTotal,
      colCount: displayColumns().length,
      rowAtFlat,
      canEditCoord,
      onEnsureRange: (flatIndex) => void props.ensureRange?.(flatIndex, flatIndex),
      scrollToFlatIndex,
      renderRows,
    });
  };

  let lastReportedRange = "";
  renderRows = () => {
    if (disposed) return;
    bodyEl.style.height = `${virtualizer.getTotalSize()}px`;
    const items = virtualizer.getVirtualItems();
    const cols = displayColumns();

    const currentEditing = editingCell.get();
    const editingRowObj = currentEditing
      ? rowAtFlat(currentEditing.rowIndex)
      : undefined;
    const editingRowId = editingRowObj ? rowKey(editingRowObj) : null;

    const activeKeys = new Set<string>();
    let minFlat = Infinity;
    let maxFlat = -1;

    for (const item of items) {
      const slot = visualSlotAt(item.index, segments, false);
      if (slot?.kind === "row") {
        minFlat = Math.min(minFlat, slot.flatIndex);
        maxFlat = Math.max(maxFlat, slot.flatIndex);
      }
      const slotRow =
        slot?.kind === "row" ? rowAtFlat(slot.flatIndex) : undefined;
      const rowId = slotRow ? rowKey(slotRow) : null;
      const key =
        slot?.kind === "header"
          ? `header:${slot.group.id}`
          : slot?.kind === "row"
            ? rowId !== null
              ? `row:${rowId}`
              : `placeholder:${slot.flatIndex}`
            : `empty:${item.index}`;
      const desiredEditingCol =
        slot?.kind === "row" &&
        currentEditing?.rowIndex === slot.flatIndex
          ? currentEditing.colIndex
          : -1;
      activeKeys.add(key);

      const existing = mountedRows.get(key);
      if (existing) {
        const editingRow =
          desiredEditingCol >= 0 &&
          rowId !== null &&
          editingRowId === rowId &&
          existing.rowIdentity === rowId &&
          existing.editingCol === desiredEditingCol;
        const sameHeader =
          slot?.kind === "header" &&
          existing.sourceGroup === slot.group &&
          existing.editingCol === -1;
        const sameRow =
          slot?.kind === "row" &&
          slotRow !== undefined &&
          existing.editingCol === desiredEditingCol &&
          (existing.sourceRow === slotRow || editingRow);
        const samePlaceholder =
          slot?.kind === "row" &&
          slotRow === undefined &&
          existing.rowIdentity === "" &&
          existing.editingCol === desiredEditingCol;
        if (sameHeader || sameRow || samePlaceholder) {
          existing.flatIndex = slot?.kind === "row" ? slot.flatIndex : -1;
          existing.el.style.transform = `translateY(${item.start}px)`;
          existing.el.style.height = `${item.size}px`;
          if (!existing.el.parentNode) bodyEl.appendChild(existing.el);
          continue;
        }
        mountedRows.delete(key);
        teardownRow(existing);
      }

      const next = buildTableRow({
        virtualRow: item,
        segments,
        cols,
        gridTemplateColumns: props.gridTemplateColumns,
        portalContainer,
        scrollEl,
        anchorCell,
        focusCell,
        editingCell,
        rowAtFlat,
        canEditCoord,
        identityProperty: props.identityProperty ?? "file.name",
        getSelectedRowKeys,
        onToggleRowSelection: props.onToggleRowSelection,
        onClearRowSelection: props.onClearRowSelection,
        onRowClick: props.onRowClick,
        onOpenPath: props.onOpenPath,
        onDropToGroup: props.onDropToGroup,
        rowDrag: props.onDropToGroup ? rowDrag.bind(rootEl, scrollEl) : undefined,
        editor: props.editor,
        onTabMove: handleTabMove,
        renderRows,
        syncSelection,
      });
      mountedRows.set(key, next);
      bodyEl.appendChild(next.el);
    }

    for (const [key, rec] of mountedRows) {
      if (activeKeys.has(key)) continue;
      mountedRows.delete(key);
      teardownRow(rec);
    }

    syncSelection();
    if (props.onVisibleRangeChange && maxFlat >= minFlat) {
      const rangeKey = `${minFlat}:${maxFlat}`;
      if (rangeKey !== lastReportedRange) {
        lastReportedRange = rangeKey;
        props.onVisibleRangeChange(minFlat, maxFlat);
      }
    }
  };

  const contextMenu = mountTableGridContextMenu({
    container: portalContainer,
    focusCell,
    rowAtFlat,
    hasEditor: () => Boolean(props.editor),
    onOpenRow: (row) => props.onRowClick(row),
    rangeActions,
    onRefresh: () => props.onRefresh(),
  });
  disposables.add(() => contextMenu.destroy());
  disposables.addEventListener(scrollEl, "contextmenu", (event) => {
    const mouse = event as MouseEvent;
    mouse.preventDefault();
    mouse.stopPropagation();
    contextMenu.open(mouse.clientX, mouse.clientY);
  });
  disposables.addEventListener(scrollEl, "keydown", (event) => {
    handleTableGridKeyDown({
      event: event as KeyboardEvent,
      anchorCell,
      focusCell,
      editingCell,
      flatTotal,
      cols: displayColumns(),
      rowAtFlat,
      canEditCoord,
      identityProperty: props.identityProperty ?? "file.name",
      getSelectedRowKeys,
      onClearRowSelection: props.onClearRowSelection,
      onSelectAllRows: props.onSelectAllRows,
      scrollToFlatIndex,
      renderRows,
      editor: props.editor,
      onRowClick: props.onRowClick,
      onEnsureRange: (flatIndex) => {
        if (!rowAtFlat(flatIndex)) void props.ensureRange?.(flatIndex, flatIndex);
      },
      onCopyRange: () => void rangeActions.copyRange(),
      onPasteRange: () => void rangeActions.pasteRange(),
      onClearRange: () => void rangeActions.clearRange(),
    });
  });

  renderHeaders();
  renderRows();

  return {
    element: scrollEl,
    disposables,
    update(next) {
      if (disposed) return;
      props = { ...next };
      const flatRows = computeSegments();
      if (prevFlatRows !== flatRows) {
        const prev = prevFlatRows;
        prevFlatRows = flatRows;
        const curA = anchorCell.get();
        const curF = focusCell.get();
        const curE = editingCell.get();
        if (curA || curF || curE) {
          const nextIndex = buildRowKeyIndex(flatRows);
          const remap = (coord: CellCoord | null): CellCoord | null => {
            if (!coord) return null;
            const mapped = remapFlatIndexByRowKey(
              prev,
              nextIndex,
              coord.rowIndex,
            );
            if (mapped === undefined) return coord;
            return mapped === null
              ? null
              : { rowIndex: mapped, colIndex: coord.colIndex };
          };
          const nextA = remap(curA);
          const nextF = remap(curF);
          const nextE = remap(curE);
          if (!sameCellCoord(nextA, curA)) anchorCell.set(nextA);
          if (!sameCellCoord(nextF, curF)) focusCell.set(nextF);
          if (!sameCellCoord(nextE, curE)) editingCell.set(nextE);
        }
      }
      virtualizer.setOptions({
        ...virtualizer.options,
        count: visualCountForSegments(segments, false),
      });
      virtualizer._willUpdate();
      virtualizer.measure();
      renderHeaders();
      renderRows();
    },
    getFocusCell: () => focusCell.get(),
    getEditingCell: () => editingCell.get(),
    destroy() {
      if (disposed) return;
      disposed = true;
      detachVirtualizer();
      for (const b of headerButtons) b.destroy();
      headerButtons.length = 0;
      for (const rec of mountedRows.values()) teardownRow(rec);
      mountedRows.clear();
      disposables.dispose();
      scrollEl.remove();
    },
  };
}
