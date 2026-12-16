import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { BaseRow } from "../types";

/**
 * Selection coordinate in the flat sparse index space: `rowIndex` counts
 * data rows only (group headers sit outside this space), so the same
 * coordinate addresses the same logical row in every layout. Row identity
 * still lives in `rowKey(row)`; the grid remaps coordinates by that key
 * when a refresh reorders rows.
 */
export interface CellCoord {
  rowIndex: number;
  colIndex: number;
}

interface BaseTableKeyboardOptions {
  /** Flat row total (`virtual row count` in sparse terms). */
  rowCount: number;
  /** Loaded-row accessor by flat index; `undefined` for an unloaded slot. */
  getRowAt?: (flatIndex: number) => BaseRow | undefined;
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
  /** Scrolls the given flat row index into view. */
  scrollToIndex: (flatIndex: number) => void;
  /** Loads the page covering a flat range the keyboard is landing on. */
  onEnsureRange?: (startIndex: number, endIndex: number) => void;
}

/**
 * Keyboard navigation, range extension, edit activation, and clipboard
 * shortcuts for BaseTableGrid. Arrow keys step one flat row at a time and
 * request the landing row's page when its slot is unloaded, so navigation
 * crosses the loaded frontier instead of jumping to the next loaded row.
 */
export function useBaseTableKeyboard({
  rowCount,
  getRowAt,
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
  onEnsureRange,
}: BaseTableKeyboardOptions): (event: ReactKeyboardEvent<HTMLElement>) => void {
  return (event) => {
    if (editingCell) return;
    const focused = event.target instanceof HTMLElement ? event.target : null;
    if (
      focused?.isContentEditable ||
      focused?.matches("input, textarea, select")
    ) {
      return;
    }

    if (rowCount === 0 || columnCount === 0) return;
    const ensureLoaded = (flatIndex: number) => {
      if (getRowAt && !getRowAt(flatIndex))
        onEnsureRange?.(flatIndex, flatIndex);
    };

    const currentFocus = focusCell ?? { rowIndex: 0, colIndex: 0 };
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
        nextRow = focusCell
          ? Math.min(currentFocus.rowIndex + 1, rowCount - 1)
          : 0;
      } else if (event.key === "ArrowUp") {
        nextRow = focusCell ? Math.max(currentFocus.rowIndex - 1, 0) : 0;
      } else if (event.key === "ArrowRight") {
        nextCol = Math.min(currentFocus.colIndex + 1, columnCount - 1);
      } else if (event.key === "ArrowLeft") {
        nextCol = Math.max(currentFocus.colIndex - 1, 0);
      }

      ensureLoaded(nextRow);
      const nextFocus: CellCoord = { rowIndex: nextRow, colIndex: nextCol };
      const nextAnchor = event.shiftKey ? currentAnchor : nextFocus;
      onSelectCell(nextAnchor, nextFocus);
      scrollToIndex(nextRow);
      return;
    }

    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      if (focusCell) {
        ensureLoaded(focusCell.rowIndex);
        if (getRowAt && !getRowAt(focusCell.rowIndex)) return;
        if (event.key === "Enter" && focusCell.colIndex === 0) {
          const row = getRowAt?.(focusCell.rowIndex);
          if (row) {
            onOpenRow(row);
            return;
          }
        }
        onStartEditCell?.(focusCell);
      } else {
        const row = getRowAt?.(0);
        if (row) onOpenRow(row);
        else ensureLoaded(0);
      }
      return;
    }

    if (event.key === " ") {
      if (focusCell) {
        event.preventDefault();
        ensureLoaded(focusCell.rowIndex);
        if (getRowAt && !getRowAt(focusCell.rowIndex)) return;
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
