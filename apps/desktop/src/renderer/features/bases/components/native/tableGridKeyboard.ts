/**
 * Keyboard navigation, sparse-range Backspace/Delete clear, inline edit
 * activation, checkbox/status Space toggle, and Escape handling for the
 * native Bases table grid (T38 / #637 proof slice, ADR-0151).
 */
import { cycleStatus } from "@workspace/editor/task-signifier-schema";
import type { Signal } from "@workspace/utils/pure";
import type { CellCoord } from "../../lib/cellCoord";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import { formatCell, resolvePropertyType } from "../../lib/formatCell";
import { rowKey, resolveEditRowKeys } from "../../lib/rowIdentity";
import type { BaseResult, BaseRow } from "../../types";

export interface TableGridKeyArgs {
  readonly event: KeyboardEvent;
  readonly anchorCell: Signal<CellCoord | null>;
  readonly focusCell: Signal<CellCoord | null>;
  readonly editingCell: Signal<CellCoord | null>;
  readonly flatTotal: number;
  readonly cols: BaseResult["columns"];
  readonly rowAtFlat: (flatIndex: number) => BaseRow | undefined;
  readonly canEditCoord: (coord: CellCoord) => boolean;
  readonly identityProperty?: string;
  readonly getSelectedRowKeys?: () => readonly string[];
  readonly onClearRowSelection?: () => void;
  readonly onSelectAllRows?: () => void;
  readonly scrollToFlatIndex: (flatIndex: number) => void;
  readonly renderRows: () => void;
  readonly editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  readonly onRowClick: (row: BaseRow, event?: MouseEvent) => void;
  readonly onEnsureRange?: (flatIndex: number) => void;
  readonly onCopyRange?: () => void;
  readonly onPasteRange?: () => void;
  readonly onClearRange?: () => void;
}

export function handleTableGridKeyDown(args: TableGridKeyArgs): void {
  const {
    event: keyEvent,
    anchorCell,
    focusCell,
    editingCell,
    flatTotal,
    cols,
    rowAtFlat,
    canEditCoord,
    identityProperty = "file.name",
    getSelectedRowKeys,
    onClearRowSelection,
    onSelectAllRows,
    scrollToFlatIndex,
    renderRows,
    editor,
    onRowClick,
    onEnsureRange,
    onCopyRange,
    onPasteRange,
    onClearRange,
  } = args;

  if (editingCell.get()) {
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      editingCell.set(null);
      renderRows();
    }
    return;
  }
  const focused =
    keyEvent.target instanceof HTMLElement ? keyEvent.target : null;
  if (
    focused?.isContentEditable ||
    focused?.matches("input, textarea, select")
  ) {
    return;
  }
  const colCount = cols.length;
  if (flatTotal === 0 || colCount === 0) return;

  const currentFocus = focusCell.get() ?? { rowIndex: 0, colIndex: 0 };
  const currentAnchor = anchorCell.get() ?? currentFocus;

  const mod = keyEvent.ctrlKey || keyEvent.metaKey;
  if (mod && keyEvent.key.toLowerCase() === "c") {
    if (focusCell.get()) {
      keyEvent.preventDefault();
      onCopyRange?.();
    }
    return;
  }
  if (mod && keyEvent.key.toLowerCase() === "v") {
    if (focusCell.get()) {
      keyEvent.preventDefault();
      onPasteRange?.();
    }
    return;
  }
  if (mod && keyEvent.key.toLowerCase() === "a") {
    keyEvent.preventDefault();
    onSelectAllRows?.();
    return;
  }

  if (keyEvent.key === "Backspace" || keyEvent.key === "Delete") {
    const fc = focusCell.get();
    if (!fc) return;
    keyEvent.preventDefault();
    const row = rowAtFlat(fc.rowIndex);
    const col = cols[fc.colIndex];
    const selected = getSelectedRowKeys?.() ?? [];
    if (row && col && editor && selected.length > 1) {
      const rowKeys = resolveEditRowKeys({
        selectedRowKeys: selected,
        clickedRowKey: rowKey(row),
        isIdentityColumn: col.id === identityProperty,
      });
      if (rowKeys.length > 1) {
        void editor.apply({
          propertyId: col.id,
          rowKeys,
          edit: { kind: "clear" },
        });
        return;
      }
    }
    onClearRange?.();
    return;
  }

  if (
    keyEvent.key === "ArrowDown" ||
    keyEvent.key === "ArrowUp" ||
    keyEvent.key === "ArrowLeft" ||
    keyEvent.key === "ArrowRight"
  ) {
    if (keyEvent.altKey || keyEvent.ctrlKey || keyEvent.metaKey) return;
    keyEvent.preventDefault();
    let nextRow = currentFocus.rowIndex;
    let nextCol = currentFocus.colIndex;
    if (keyEvent.key === "ArrowDown") {
      nextRow = focusCell.get()
        ? Math.min(currentFocus.rowIndex + 1, flatTotal - 1)
        : 0;
    } else if (keyEvent.key === "ArrowUp") {
      nextRow = focusCell.get() ? Math.max(currentFocus.rowIndex - 1, 0) : 0;
    } else if (keyEvent.key === "ArrowRight") {
      nextCol = Math.min(currentFocus.colIndex + 1, colCount - 1);
    } else if (keyEvent.key === "ArrowLeft") {
      nextCol = Math.max(currentFocus.colIndex - 1, 0);
    }
    if (!rowAtFlat(nextRow)) onEnsureRange?.(nextRow);
    const nextFocus: CellCoord = { rowIndex: nextRow, colIndex: nextCol };
    const nextAnchor = keyEvent.shiftKey ? currentAnchor : nextFocus;
    anchorCell.set(nextAnchor);
    focusCell.set(nextFocus);
    scrollToFlatIndex(nextRow);
    renderRows();
    return;
  }

  if (keyEvent.key === "Enter" || keyEvent.key === "F2") {
    keyEvent.preventDefault();
    const fc = focusCell.get();
    if (!fc) {
      const first = rowAtFlat(0);
      if (first) onRowClick(first);
      return;
    }
    if (!rowAtFlat(fc.rowIndex)) {
      onEnsureRange?.(fc.rowIndex);
      return;
    }
    if (canEditCoord(fc)) {
      editingCell.set(fc);
      renderRows();
      return;
    }
    if (keyEvent.key === "Enter" && fc.colIndex === 0) {
      const row = rowAtFlat(fc.rowIndex);
      if (row) {
        onRowClick(row);
      }
    }
    return;
  }

  if (keyEvent.key === " ") {
    const fc = focusCell.get();
    if (!fc || !editor || !canEditCoord(fc)) return;
    const row = rowAtFlat(fc.rowIndex);
    const col = cols[fc.colIndex];
    if (!row || !col) return;
    keyEvent.preventDefault();
    const current = row.cells[col.id];
    const rowKeys = resolveEditRowKeys({
      selectedRowKeys: getSelectedRowKeys?.() ?? [],
      clickedRowKey: rowKey(row),
      isIdentityColumn: col.id === identityProperty,
    });
    if (resolvePropertyType(col.kind, current) === "checkbox") {
      const checked = current?.type === "checkbox" ? current.value : false;
      void editor.apply({
        propertyId: col.id,
        rowKeys,
        edit: { kind: "set", value: { type: "checkbox", value: !checked } },
      });
    } else if (col.id === "status" && rowKey(row) !== row.path) {
      void editor.apply({
        propertyId: col.id,
        rowKeys,
        edit: {
          kind: "set",
          value: { type: "text", value: cycleStatus(formatCell(current)) },
        },
      });
    }
    return;
  }

  if (keyEvent.key === "Escape") {
    if ((getSelectedRowKeys?.().length ?? 0) > 0 && onClearRowSelection) {
      onClearRowSelection();
      return;
    }
    anchorCell.set(null);
    focusCell.set(null);
    editingCell.set(null);
    renderRows();
  }
}

export interface TableGridTabMoveArgs {
  readonly anchorCell: Signal<CellCoord | null>;
  readonly focusCell: Signal<CellCoord | null>;
  readonly editingCell: Signal<CellCoord | null>;
  readonly flatTotal: number;
  readonly colCount: number;
  readonly rowAtFlat: (flatIndex: number) => BaseRow | undefined;
  readonly canEditCoord: (coord: CellCoord) => boolean;
  readonly onEnsureRange?: (flatIndex: number) => void;
  readonly scrollToFlatIndex: (flatIndex: number) => void;
  readonly renderRows: () => void;
}

export function moveTableGridEditTab(
  direction: 1 | -1,
  args: TableGridTabMoveArgs,
): void {
  const current = args.editingCell.get();
  if (!current || args.flatTotal === 0 || args.colCount === 0) return;
  const totalCells = args.flatTotal * args.colCount;
  let linear = current.rowIndex * args.colCount + current.colIndex + direction;
  while (linear >= 0 && linear < totalCells) {
    const rowIndex = Math.floor(linear / args.colCount);
    const colIndex = linear % args.colCount;
    if (!args.rowAtFlat(rowIndex)) {
      args.onEnsureRange?.(rowIndex);
      break;
    }
    const coord: CellCoord = { rowIndex, colIndex };
    if (args.canEditCoord(coord)) {
      args.anchorCell.set(coord);
      args.focusCell.set(coord);
      args.editingCell.set(coord);
      args.scrollToFlatIndex(rowIndex);
      args.renderRows();
      return;
    }
    linear += direction;
  }
  args.editingCell.set(null);
  args.renderRows();
}
