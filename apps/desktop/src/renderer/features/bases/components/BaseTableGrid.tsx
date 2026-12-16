import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import {
  useBaseTableKeyboard,
  type CellCoord,
} from "../hooks/useBaseTableKeyboard";
import type { EnsureRangeResult } from "../hooks/useBaseTable";
import { useBaseTableRangeActions } from "../hooks/useBaseTableRangeActions";
import { cycleStatus } from "@workspace/editor/task-signifier-schema";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import { formatCell, resolvePropertyType } from "../lib/formatCell";
import { rowKey } from "../lib/rowIdentity";
import {
  buildRowKeyIndex,
  flatToVisualIndex,
  groupSegments,
  remapFlatIndexByRowKey,
  segmentsFromLoadedRows,
  visualCountForSegments,
  visualSlotAt,
  type GroupSegment,
} from "../lib/sparseIndexSpace";
import { isEditableNotePath } from "../lib/table";
import type { BaseCellValue, BaseResult, BaseRow } from "../types";
import type { BaseSort } from "./ListBody.helpers";
import { TableBody, type DisplayItem } from "./TableBody";

export type TableRowHeight = "short" | "medium" | "tall" | "extratall";

const ROW_HEIGHT_PX: Record<TableRowHeight, number> = {
  short: 28,
  medium: 44,
  tall: 68,
  extratall: 96,
};

const GROUP_HEADER_HEIGHT = 30;
const EMPTY_ITEMS: DisplayItem[] = [];

interface BaseTableGridProps {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups: BaseResult["groups"];
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  rowHeight?: TableRowHeight;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number) => void;
  previewColumnIds?: string[] | null;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  onOpenPath?: (path: string, event?: ReactMouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  ensureRange?: (
    startIndex: number,
    endIndex: number,
  ) => Promise<EnsureRangeResult>;
  onNotice?: (message: string) => void;
  selectedPaths?: readonly string[];
  onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  onRefresh: () => Promise<void>;
}

/** Virtualized table grid with isolated scroll container, unified sparse flat indexing, range selection, and inline editing. */
export function BaseTableGrid({
  rows,
  sparseRows,
  totalCount,
  groups,
  columns,
  gridTemplateColumns,
  rowHeight = "short",
  sort = [],
  onSortColumn,
  onResizeColumn,
  previewColumnIds,
  onPreviewColumnOrder,
  onReorderColumns,
  onRowClick,
  onOpenPath,
  editor,
  onVisibleRangeChange,
  ensureRange,
  onNotice,
  selectedPaths = [],
  onToggleRowSelection,
  onDropToGroup,
  onRefresh,
}: BaseTableGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [anchorCell, setAnchorCell] = useState<CellCoord | null>(null);
  const [focusCell, setFocusCell] = useState<CellCoord | null>(null);
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);

  const flatRows: readonly (BaseRow | undefined)[] = sparseRows ?? rows;
  const segments = useMemo<GroupSegment[]>(() => {
    if (sparseRows !== undefined) {
      const fromCounts = groupSegments(groups, totalCount ?? sparseRows.length);
      if (fromCounts) return fromCounts;
      return segmentsFromLoadedRows(
        sparseRows.filter((row): row is BaseRow => row !== undefined),
        groups,
      );
    }
    return segmentsFromLoadedRows(rows, groups);
  }, [groups, rows, sparseRows, totalCount]);
  const flatTotal = useMemo(
    () => segments.reduce((sum, segment) => sum + segment.count, 0),
    [segments],
  );
  const visualCount = useMemo(
    () => visualCountForSegments(segments, false),
    [segments],
  );

  const rowAtFlat = useCallback(
    (flatIndex: number): BaseRow | undefined => flatRows[flatIndex],
    [flatRows],
  );
  const flatRowsRef = useRef(flatRows);
  flatRowsRef.current = flatRows;

  // Selection and editing coords live in flat space but follow row
  // identity across a refresh: when the flat array swaps, each coord is
  // repointed at its row's new index (or cleared when the row left the
  // loaded set) during render, before the new rows commit.
  const [prevFlatRows, setPrevFlatRows] = useState(flatRows);
  if (prevFlatRows !== flatRows) {
    setPrevFlatRows(flatRows);
    if (anchorCell || focusCell || editingCell) {
      const nextIndexByKey = buildRowKeyIndex(flatRows);
      const remap = (coord: CellCoord | null): CellCoord | null => {
        if (!coord) return null;
        const mapped = remapFlatIndexByRowKey(
          prevFlatRows,
          nextIndexByKey,
          coord.rowIndex,
        );
        if (mapped === undefined) return coord;
        return mapped === null
          ? null
          : { rowIndex: mapped, colIndex: coord.colIndex };
      };
      const sameCoord = (a: CellCoord | null, b: CellCoord | null) =>
        a === b ||
        (a !== null &&
          b !== null &&
          a.rowIndex === b.rowIndex &&
          a.colIndex === b.colIndex);
      const nextAnchor = remap(anchorCell);
      if (!sameCoord(nextAnchor, anchorCell)) setAnchorCell(nextAnchor);
      const nextFocus = remap(focusCell);
      if (!sameCoord(nextFocus, focusCell)) setFocusCell(nextFocus);
      const nextEditing = remap(editingCell);
      if (!sameCoord(nextEditing, editingCell)) setEditingCell(nextEditing);
    }
  }

  const getDisplayItem = useCallback(
    (visualIndex: number): DisplayItem | undefined => {
      const slot = visualSlotAt(visualIndex, segments, false);
      if (!slot) return undefined;
      if (slot.kind === "header") {
        return {
          kind: "header",
          group: slot.group,
          key: `group-${slot.group.id}`,
        };
      }
      const row = rowAtFlat(slot.flatIndex);
      return row
        ? { kind: "row", row, key: `table:${rowKey(row)}` }
        : undefined;
    },
    [rowAtFlat, segments],
  );
  const flatIndexForVisual = useCallback(
    (visualIndex: number): number | undefined => {
      const slot = visualSlotAt(visualIndex, segments, false);
      return slot?.kind === "row" ? slot.flatIndex : undefined;
    },
    [segments],
  );

  const rowPx = ROW_HEIGHT_PX[rowHeight] ?? ROW_HEIGHT_PX.short;

  const virtualizer = useVirtualizer({
    count: visualCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      getDisplayItem(index)?.kind === "header" ? GROUP_HEADER_HEIGHT : rowPx,
    overscan: 8,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowPx, segments]);

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    let minFlat = Infinity;
    let maxFlat = -1;
    for (const virtualRow of virtualItems) {
      const flatIndex = flatIndexForVisual(virtualRow.index);
      if (flatIndex !== undefined) {
        minFlat = Math.min(minFlat, flatIndex);
        maxFlat = Math.max(maxFlat, flatIndex);
      }
    }
    if (maxFlat >= minFlat) onVisibleRangeChange(minFlat, maxFlat);
  }, [flatIndexForVisual, onVisibleRangeChange, virtualItems]);

  const canEditCoord = useCallback(
    (coord: CellCoord): boolean => {
      const row = rowAtFlat(coord.rowIndex);
      const column = columns[coord.colIndex];
      if (!row || !column) return false;
      return !row.is_folder && column.editable && isEditableNotePath(row.path);
    },
    [columns, rowAtFlat],
  );

  const { handleCopyRange, handlePasteRange, handleClearRange } =
    useBaseTableRangeActions({
      editor,
      columns,
      anchorCell,
      focusCell,
      ensureRange,
      onNotice,
      flatRowsRef,
    });

  const handleToggleCheckboxCell = useCallback(
    (coord: CellCoord) => {
      if (!editor || !canEditCoord(coord)) return;
      const row = rowAtFlat(coord.rowIndex);
      const col = columns[coord.colIndex];
      if (!row || !col) return;
      const current = row.cells[col.id];
      if (resolvePropertyType(col.kind, current) !== "checkbox") return;
      const checked = current?.type === "checkbox" ? current.value : false;
      void editor.apply({
        propertyId: col.id,
        rowKeys: [rowKey(row)],
        edit: { kind: "set", value: { type: "checkbox", value: !checked } },
      });
    },
    [canEditCoord, columns, editor, rowAtFlat],
  );

  const handleCycleStatusCell = useCallback(
    (coord: CellCoord) => {
      if (!editor || !canEditCoord(coord)) return;
      const row = rowAtFlat(coord.rowIndex);
      const col = columns[coord.colIndex];
      if (!row || !col || col.id !== "status") return;
      if (rowKey(row) === row.path) return;
      void editor.apply({
        propertyId: col.id,
        rowKeys: [rowKey(row)],
        edit: {
          kind: "set",
          value: {
            type: "text",
            value: cycleStatus(formatCell(row.cells[col.id])),
          },
        },
      });
    },
    [canEditCoord, columns, editor, rowAtFlat],
  );

  const scrollToFlatIndex = useCallback(
    (flatIndex: number) => {
      const visualIndex = flatToVisualIndex(flatIndex, segments, false);
      if (visualIndex !== undefined) {
        virtualizer.scrollToIndex(visualIndex, { align: "auto" });
      }
    },
    [segments, virtualizer],
  );

  const handleTabMove = useCallback(
    (direction: 1 | -1) => {
      if (!editingCell) return;
      const nextRow = Math.min(
        Math.max(editingCell.rowIndex + direction, 0),
        flatTotal - 1,
      );
      if (nextRow === editingCell.rowIndex) {
        setEditingCell(null);
        return;
      }
      if (!rowAtFlat(nextRow)) void ensureRange?.(nextRow, nextRow);
      const coord: CellCoord = {
        rowIndex: nextRow,
        colIndex: editingCell.colIndex,
      };
      setAnchorCell(coord);
      setFocusCell(coord);
      setEditingCell(canEditCoord(coord) ? coord : null);
      scrollToFlatIndex(nextRow);
    },
    [
      canEditCoord,
      editingCell,
      ensureRange,
      flatTotal,
      rowAtFlat,
      scrollToFlatIndex,
    ],
  );

  const handleKeyDown = useBaseTableKeyboard({
    rowCount: flatTotal,
    getRowAt: rowAtFlat,
    columnCount: columns.length,
    anchorCell,
    focusCell,
    editingCell,
    onSelectCell: (anchor, focus) => {
      setAnchorCell(anchor);
      setFocusCell(focus);
    },
    onStartEditCell: (coord) => {
      if (canEditCoord(coord)) setEditingCell(coord);
    },
    onToggleCheckboxCell: handleToggleCheckboxCell,
    onCycleStatusCell: handleCycleStatusCell,
    onOpenRow: (row) => onRowClick(row),
    onCopyRange: handleCopyRange,
    onPasteRange: () => void handlePasteRange(),
    onClearRange: () => void handleClearRange(),
    scrollToIndex: scrollToFlatIndex,
    onEnsureRange: (startIndex, endIndex) => {
      void ensureRange?.(startIndex, endIndex);
    },
  });

  const focusedRow = focusCell ? rowAtFlat(focusCell.rowIndex) : undefined;

  return (
    <ContextMenu>
      <ContextMenuTrigger className="flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          tabIndex={0}
          role="grid"
          aria-label="Base results"
          onKeyDown={handleKeyDown}
          className="min-h-0 flex-1 overflow-auto focus:outline-none"
        >
          <TableBody
            items={EMPTY_ITEMS}
            getDisplayItem={getDisplayItem}
            flatIndexForVisual={flatIndexForVisual}
            virtualizer={virtualizer}
            columns={columns}
            gridTemplateColumns={gridTemplateColumns}
            sort={sort}
            onSortColumn={onSortColumn}
            onResizeColumn={onResizeColumn}
            previewColumnIds={previewColumnIds}
            onPreviewColumnOrder={onPreviewColumnOrder}
            onReorderColumns={onReorderColumns}
            onRowClick={onRowClick}
            onOpenPath={
              onOpenPath ??
              ((path, event) =>
                onRowClick({ path, cells: {}, group: null }, event))
            }
            onCellClick={(_row, _col, rowIndex, colIndex, event) => {
              const coord: CellCoord = { rowIndex, colIndex };
              setEditingCell(null);
              if (event.shiftKey && anchorCell) {
                setFocusCell(coord);
              } else {
                setAnchorCell(coord);
                setFocusCell(coord);
              }
            }}
            onCellDoubleClick={(_row, _col, rowIndex, colIndex) => {
              const coord: CellCoord = { rowIndex, colIndex };
              setAnchorCell(coord);
              setFocusCell(coord);
              if (canEditCoord(coord)) {
                setEditingCell(coord);
              }
            }}
            editor={editor}
            onCancelEdit={() => setEditingCell(null)}
            anchorCell={anchorCell}
            focusCell={focusCell}
            editingCell={editingCell}
            selectedPaths={selectedPaths}
            onToggleRowSelection={onToggleRowSelection}
            onTabMove={handleTabMove}
            onDropToGroup={onDropToGroup}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="sat-type-compact">
        <ContextMenuItem
          disabled={!focusedRow}
          onClick={() => {
            if (focusedRow) onRowClick(focusedRow);
          }}
        >
          Open selected note
        </ContextMenuItem>
        <ContextMenuItem disabled={!focusCell} onClick={handleCopyRange}>
          Copy selected cells
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!focusCell || !editor}
          onClick={() => void handleClearRange()}
        >
          Clear selected cells
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void onRefresh()}>
          Refresh results
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
