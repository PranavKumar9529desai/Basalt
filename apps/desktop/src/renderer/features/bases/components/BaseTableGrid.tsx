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
  adjacentRowIndexFrom,
  useBaseTableKeyboard,
  type CellCoord,
} from "../hooks/useBaseTableKeyboard";
import { cycleStatus } from "@workspace/editor/task-signifier-schema";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import type { NotePropertyMutation } from "../lib/commands";
import {
  formatCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { groupedBaseRows, type GroupedItem } from "../lib/groupedItems";
import { rowKey } from "../lib/rowIdentity";
import { isEditableNotePath } from "../lib/table";
import { expectedLineForRow } from "../lib/valueOptions";
import type { BaseCellValue, BaseResult, BaseRow } from "../types";
import type { BaseSort } from "./ListBody.helpers";
import { TableBody, normalizeCellRange } from "./TableBody";

export type TableRowHeight = "short" | "medium" | "tall" | "extratall";

const ROW_HEIGHT_PX: Record<TableRowHeight, number> = {
  short: 28,
  medium: 44,
  tall: 68,
  extratall: 96,
};

const GROUP_HEADER_HEIGHT = 30;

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
  selectedPaths?: readonly string[];
  onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  onRefresh: () => Promise<void>;
}

/** Virtualized table grid with isolated scroll container, continuous windowing, range selection, and inline editing. */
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
  selectedPaths = [],
  onToggleRowSelection,
  onDropToGroup,
  onRefresh,
}: BaseTableGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [anchorCell, setAnchorCell] = useState<CellCoord | null>(null);
  const [focusCell, setFocusCell] = useState<CellCoord | null>(null);
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);

  const groupedItems = useMemo(
    () => groupedBaseRows("table", rows, groups),
    [rows, groups],
  );
  const useSparse =
    groups.length === 0 &&
    sparseRows !== undefined &&
    totalCount !== undefined &&
    totalCount > rows.length;
  const virtualCount = useSparse ? totalCount : groupedItems.length;

  const rowAt = useCallback(
    (index: number): GroupedItem | undefined => {
      if (!useSparse) return groupedItems[index];
      const sparseRow = sparseRows?.[index];
      return sparseRow
        ? { kind: "row", row: sparseRow, key: `table:${rowKey(sparseRow)}` }
        : undefined;
    },
    [groupedItems, sparseRows, useSparse],
  );

  const rowPx = ROW_HEIGHT_PX[rowHeight] ?? ROW_HEIGHT_PX.short;

  const virtualizer = useVirtualizer({
    count: virtualCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      !useSparse && groupedItems[index]?.kind === "header"
        ? GROUP_HEADER_HEIGHT
        : rowPx,
    overscan: 8,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowPx, virtualCount]);

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    const first = virtualItems[0]!.index;
    const last = virtualItems[virtualItems.length - 1]!.index;
    onVisibleRangeChange(first, last);
  }, [onVisibleRangeChange, virtualItems]);

  const canEditCoord = useCallback(
    (coord: CellCoord): boolean => {
      const item = rowAt(coord.rowIndex);
      const column = columns[coord.colIndex];
      if (!item || item.kind !== "row" || !column) return false;
      return (
        !item.row.is_folder &&
        column.editable &&
        isEditableNotePath(item.row.path)
      );
    },
    [columns, rowAt],
  );

  const handleCopyRange = useCallback(() => {
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    const lines: string[] = [];
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const item = rowAt(r);
      if (!item || item.kind !== "row") continue;
      const cells: string[] = [];
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        cells.push(col ? formatCell(item.row.cells[col.id]) : "");
      }
      lines.push(cells.join("\t"));
    }
    if (lines.length > 0) {
      void navigator.clipboard?.writeText(lines.join("\n"));
    }
  }, [anchorCell, columns, focusCell, rowAt]);

  const handlePasteRange = useCallback(async () => {
    if (!editor) return;
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    let clipText = "";
    try {
      clipText = (await navigator.clipboard?.readText()) ?? "";
    } catch {
      return;
    }
    if (!clipText) return;
    const matrix = clipText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.split("\t"));
    const singleCellClip = matrix.length === 1 && matrix[0]!.length === 1;

    const mutations: NotePropertyMutation[] = [];
    let rowOffset = 0;
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const item = rowAt(r);
      if (!item || item.kind !== "row") continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || item.row.is_folder) continue;
        if (!col.editable || !isEditableNotePath(item.row.path)) {
          continue;
        }
        const raw = singleCellClip
          ? matrix[0]![0]!
          : (matrix[rowOffset % matrix.length]?.[(c - range.minCol) % matrix[0]!.length] ?? "");
        const propType = resolvePropertyType(col.kind, item.row.cells[col.id]);
        mutations.push({
          path: item.row.path,
          rowId: rowKey(item.row),
          expectedLine: expectedLineForRow(rows, rowKey(item.row)),
          property: col.id,
          op: { op: "set", value: parsePropertyInput(propType, raw) },
        });
      }
      rowOffset++;
    }
    if (mutations.length > 0) {
      await editor.mutate(mutations);
    }
  }, [anchorCell, columns, editor, focusCell, rowAt, rows]);

  const handleClearRange = useCallback(async () => {
    if (!editor) return;
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    const mutations: NotePropertyMutation[] = [];
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const item = rowAt(r);
      if (!item || item.kind !== "row" || item.row.is_folder) continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || !col.editable || !isEditableNotePath(item.row.path)) {
          continue;
        }
        mutations.push({
          path: item.row.path,
          rowId: rowKey(item.row),
          expectedLine: expectedLineForRow(rows, rowKey(item.row)),
          property: col.id,
          op: { op: "clear" },
        });
      }
    }
    if (mutations.length > 0) {
      await editor.mutate(mutations);
    }
  }, [anchorCell, columns, editor, focusCell, rowAt, rows]);

  const handleToggleCheckboxCell = useCallback(
    (coord: CellCoord) => {
      if (!editor || !canEditCoord(coord)) return;
      const item = rowAt(coord.rowIndex);
      const col = columns[coord.colIndex];
      if (!item || item.kind !== "row" || !col) return;
      const current = item.row.cells[col.id];
      if (resolvePropertyType(col.kind, current) !== "checkbox") return;
      const checked = current?.type === "checkbox" ? current.value : false;
      void editor.apply({
        propertyId: col.id,
        rowKeys: [rowKey(item.row)],
        edit: { kind: "set", value: { type: "checkbox", value: !checked } },
      });
    },
    [canEditCoord, columns, editor, rowAt],
  );

  const handleCycleStatusCell = useCallback(
    (coord: CellCoord) => {
      if (!editor || !canEditCoord(coord)) return;
      const item = rowAt(coord.rowIndex);
      const col = columns[coord.colIndex];
      if (!item || item.kind !== "row" || !col || col.id !== "status") return;
      if (rowKey(item.row) === item.row.path) return;
      void editor.apply({
        propertyId: col.id,
        rowKeys: [rowKey(item.row)],
        edit: {
          kind: "set",
          value: {
            type: "text",
            value: cycleStatus(formatCell(item.row.cells[col.id])),
          },
        },
      });
    },
    [canEditCoord, columns, editor, rowAt],
  );

  const handleTabMove = useCallback(
    (direction: 1 | -1) => {
      if (!editingCell) return;
      const nextRow = adjacentRowIndexFrom(rowAt, virtualCount, editingCell.rowIndex, direction);
      if (nextRow === editingCell.rowIndex) {
        setEditingCell(null);
        return;
      }
      const coord: CellCoord = { rowIndex: nextRow, colIndex: editingCell.colIndex };
      setAnchorCell(coord);
      setFocusCell(coord);
      setEditingCell(canEditCoord(coord) ? coord : null);
      virtualizer.scrollToIndex(nextRow, { align: "auto" });
    },
    [canEditCoord, editingCell, rowAt, virtualCount, virtualizer],
  );

  const handleKeyDown = useBaseTableKeyboard({
    items: groupedItems,
    getItemAt: useSparse ? rowAt : undefined,
    itemCount: virtualCount,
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
    scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: "auto" }),
  });

  const focusedItem = focusCell ? rowAt(focusCell.rowIndex) : undefined;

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
            items={groupedItems}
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
            onOpenPath={onOpenPath ?? ((path, event) => onRowClick({ path, cells: {}, group: null }, event))}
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
            sparseRows={useSparse ? sparseRows : undefined}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="sat-type-compact">
        <ContextMenuItem
          disabled={!focusedItem || focusedItem.kind !== "row"}
          onClick={() => {
            if (focusedItem?.kind === "row") onRowClick(focusedItem.row);
          }}
        >
          Open selected note
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!focusCell}
          onClick={handleCopyRange}
        >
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
