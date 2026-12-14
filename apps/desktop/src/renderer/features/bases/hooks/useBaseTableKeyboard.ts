import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { GroupedItem } from "../lib/groupedItems";
import type { BaseRow } from "../types";

export interface CellCoord {
  rowIndex: number;
  colIndex: number;
}

interface BaseTableKeyboardOptions {
  items: GroupedItem[];
  /** Sparse-mode accessor: `index` is the virtual (sparse) row index. */
  getItemAt?: (index: number) => GroupedItem | undefined;
  /** Virtual row count in sparse mode; defaults to `items.length`. */
  itemCount?: number;
  columnCount: number;
  anchorCell: CellCoord | null;
  focusCell: CellCoord | null;
  editingCell: CellCoord | null;
  onSelectCell: (anchor: CellCoord | null, focus: CellCoord | null) => void;
  onStartEditCell?: (coord: CellCoord) => void;
  onToggleCheckboxCell?: (coord: CellCoord) => void;
  onCycleStatusCell?: (coord: CellCoord) => void;
  onOpenRow: (row: BaseRow) => void;
  onCopyRange?: () => void;
  onPasteRange?: () => void;
  onClearRange?: () => void;
  scrollToIndex: (index: number) => void;
}

/** Next data-row index from `fromIndex` in `delta` direction, skipping group headers and unloaded sparse slots; `fromIndex` when none exists. */
export function adjacentRowIndexFrom(
  getItemAt: (index: number) => GroupedItem | undefined,
  count: number,
  fromIndex: number,
  delta: 1 | -1,
): number {
  let idx = fromIndex + delta;
  while (idx >= 0 && idx < count) {
    if (getItemAt(idx)?.kind === "row") return idx;
    idx += delta;
  }
  return fromIndex;
}

/** Next data-row index from `fromIndex` in `delta` direction, skipping group headers; `fromIndex` when none exists. */
export function adjacentRowIndex(
  items: GroupedItem[],
  fromIndex: number,
  delta: 1 | -1,
): number {
  return adjacentRowIndexFrom((i) => items[i], items.length, fromIndex, delta);
}

/** Keyboard navigation, range extension, edit activation, and clipboard shortcuts for BaseTableGrid. */
export function useBaseTableKeyboard({
  items,
  getItemAt,
  itemCount,
  columnCount,
  anchorCell,
  focusCell,
  editingCell,
  onSelectCell,
  onStartEditCell,
  onToggleCheckboxCell,
  onCycleStatusCell,
  onOpenRow,
  onCopyRange,
  onPasteRange,
  onClearRange,
  scrollToIndex,
}: BaseTableKeyboardOptions): (event: ReactKeyboardEvent<HTMLElement>) => void {
  return (event) => {
    if (editingCell) return;
    const focused = event.target instanceof HTMLElement ? event.target : null;
    if (focused?.isContentEditable || focused?.matches("input, textarea, select")) {
      return;
    }

    const count = itemCount ?? items.length;
    const at = getItemAt ?? ((index: number) => items[index]);
    let firstRow = -1;
    for (let i = 0; i < count; i += 1) {
      if (at(i)?.kind === "row") {
        firstRow = i;
        break;
      }
    }
    if (firstRow === -1 || columnCount === 0) return;

    const currentFocus = focusCell ?? { rowIndex: firstRow, colIndex: 0 };
    const currentAnchor = anchorCell ?? currentFocus;
    const mod = event.ctrlKey || event.metaKey;

    if (mod && event.key.toLowerCase() === "c") {
      if (focusCell) {
        event.preventDefault();
        onCopyRange?.();
      }
      return;
    }

    if (mod && event.key.toLowerCase() === "v") {
      if (focusCell) {
        event.preventDefault();
        onPasteRange?.();
      }
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      if (focusCell) {
        event.preventDefault();
        onClearRange?.();
      }
      return;
    }

    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight"
    ) {
      event.preventDefault();
      let nextRow = currentFocus.rowIndex;
      let nextCol = currentFocus.colIndex;

      if (event.key === "ArrowDown") {
        nextRow = focusCell ? adjacentRowIndexFrom(at, count, currentFocus.rowIndex, 1) : firstRow;
      } else if (event.key === "ArrowUp") {
        nextRow = focusCell ? adjacentRowIndexFrom(at, count, currentFocus.rowIndex, -1) : firstRow;
      } else if (event.key === "ArrowRight") {
        nextCol = Math.min(currentFocus.colIndex + 1, columnCount - 1);
      } else if (event.key === "ArrowLeft") {
        nextCol = Math.max(currentFocus.colIndex - 1, 0);
      }

      const nextFocus: CellCoord = { rowIndex: nextRow, colIndex: nextCol };
      const nextAnchor = event.shiftKey ? currentAnchor : nextFocus;
      onSelectCell(nextAnchor, nextFocus);
      scrollToIndex(nextRow);
      return;
    }

    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      if (focusCell) {
        if (event.key === "Enter" && focusCell.colIndex === 0) {
          const item = at(focusCell.rowIndex);
          if (item?.kind === "row") {
            onOpenRow(item.row);
            return;
          }
        }
        onStartEditCell?.(focusCell);
      } else {
        const item = at(firstRow);
        if (item?.kind === "row") onOpenRow(item.row);
      }
      return;
    }

    if (event.key === " ") {
      if (focusCell) {
        event.preventDefault();
        onToggleCheckboxCell?.(focusCell);
        onCycleStatusCell?.(focusCell);
      }
      return;
    }

    if (event.key === "Escape") {
      onSelectCell(null, null);
    }
  };
}
