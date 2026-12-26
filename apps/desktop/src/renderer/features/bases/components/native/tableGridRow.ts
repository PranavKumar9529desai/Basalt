/**
 * Row DOM builder and in-place selection/focus style sync for the native
 * Bases table grid (T38 / #637 proof slice, ADR-0151).
 */
import type { VirtualItem } from "@tanstack/virtual-core";
import { sashBorder } from "@workspace/ui/components/sash";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore, type Signal } from "@workspace/utils/pure";
import type { CellCoord } from "../../lib/cellCoord";
import { propertyEditFromOp } from "../../lib/propertyEditorController";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import { rowKey } from "../../lib/rowIdentity";
import { visualSlotAt, type GroupSegment } from "../../lib/sparseIndexSpace";
import type { BaseCellValue, BaseGroup, BaseResult, BaseRow } from "../../types";
import { groupDropValue } from "../../lib/rowDrag";
import { mountPropertyCell, type PropertyCellHandle } from "./propertyCell";

export type NativeTableRowHeight = "short" | "medium" | "tall" | "extratall";

export const ROW_HEIGHT_PX: Record<NativeTableRowHeight, number> = Object.freeze({
  short: 28,
  medium: 44,
  tall: 68,
  extratall: 96,
});

export const GROUP_HEADER_HEIGHT = 30;

export interface MountedTableRow {
  readonly el: HTMLDivElement;
  readonly cellHandles: PropertyCellHandle[];
  readonly cellEls: HTMLDivElement[];
  readonly disposables: DisposableStore;
  flatIndex: number;
  editingCol: number;
  rowIdentity: string;
  sourceRow?: BaseRow;
  sourceGroup?: BaseGroup;
}

export function inTableCellRange(
  flatIndex: number,
  colIndex: number,
  anchor: CellCoord | null,
  focus: CellCoord | null,
): boolean {
  if (!anchor && !focus) return false;
  const a = anchor ?? focus!;
  const b = focus ?? anchor!;
  return (
    flatIndex >= Math.min(a.rowIndex, b.rowIndex) &&
    flatIndex <= Math.max(a.rowIndex, b.rowIndex) &&
    colIndex >= Math.min(a.colIndex, b.colIndex) &&
    colIndex <= Math.max(a.colIndex, b.colIndex)
  );
}

export function syncTableSelectionStyles(
  mountedRows: ReadonlyMap<string | number, MountedTableRow>,
  anchor: CellCoord | null,
  focus: CellCoord | null,
  editing: CellCoord | null,
  selectedPaths: readonly string[],
): void {
  for (const rec of mountedRows.values()) {
    if (rec.flatIndex < 0) continue;
    rec.el.classList.toggle(
      "bg-[var(--sat-table-selection)]",
      rec.rowIdentity !== "" && selectedPaths.includes(rec.rowIdentity),
    );
    for (let colIndex = 0; colIndex < rec.cellEls.length; colIndex += 1) {
      const cellEl = rec.cellEls[colIndex]!;
      const inRange = inTableCellRange(rec.flatIndex, colIndex, anchor, focus);
      const isFocused =
        focus?.rowIndex === rec.flatIndex && focus?.colIndex === colIndex;
      const isEditing =
        editing?.rowIndex === rec.flatIndex && editing?.colIndex === colIndex;
      if (inRange) cellEl.dataset.selected = "true";
      else delete cellEl.dataset.selected;
      cellEl.classList.toggle(
        "bg-[var(--sat-table-selection)]",
        inRange && !isEditing,
      );
      cellEl.classList.toggle("ring-1", isFocused && !isEditing);
      cellEl.classList.toggle("ring-inset", isFocused && !isEditing);
      cellEl.classList.toggle(
        "ring-[var(--sat-table-focus-ring)]",
        isFocused && !isEditing,
      );
    }
  }
}

export interface BuildTableRowArgs {
  readonly virtualRow: VirtualItem;
  readonly segments: readonly GroupSegment[];
  readonly cols: BaseResult["columns"];
  readonly gridTemplateColumns: string;
  readonly portalContainer?: HTMLElement;
  readonly scrollEl: HTMLDivElement;
  readonly anchorCell: Signal<CellCoord | null>;
  readonly focusCell: Signal<CellCoord | null>;
  readonly editingCell: Signal<CellCoord | null>;
  readonly rowAtFlat: (flatIndex: number) => BaseRow | undefined;
  readonly canEditCoord: (coord: CellCoord) => boolean;
  readonly onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  readonly onRowClick: (row: BaseRow, event?: MouseEvent) => void;
  readonly onOpenPath?: (path: string, event?: MouseEvent) => void;
  readonly onDropToGroup?: (
    rowId: string,
    groupValue: BaseCellValue | null,
  ) => void;
  readonly editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  readonly onTabMove: (direction: 1 | -1) => void;
  readonly renderRows: () => void;
  readonly syncSelection: () => void;
}

export function buildTableRow(args: BuildTableRowArgs): MountedTableRow {
  const {
    virtualRow,
    segments,
    cols,
    gridTemplateColumns,
    portalContainer,
    scrollEl,
    anchorCell,
    focusCell,
    editingCell,
    rowAtFlat,
    canEditCoord,
    onToggleRowSelection,
    onRowClick,
    onOpenPath,
    onDropToGroup,
    editor,
    onTabMove,
    renderRows,
    syncSelection,
  } = args;

  const slot = visualSlotAt(virtualRow.index, segments, false);
  const rowStore = new DisposableStore();
  const cellHandles: PropertyCellHandle[] = [];
  const cellEls: HTMLDivElement[] = [];
  const el = document.createElement("div");
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.width = "100%";
  el.style.height = `${virtualRow.size}px`;
  el.style.transform = `translateY(${virtualRow.start}px)`;

  const emptyMeta = (flatIndex = -1): MountedTableRow => ({
    el,
    cellHandles,
    cellEls,
    disposables: rowStore,
    flatIndex,
    editingCol: -1,
    rowIdentity: "",
  });

  if (!slot || slot.kind === "header") {
    if (slot?.kind === "header") {
      el.dataset.baseGroup = slot.group.id;
      el.className = cn(
        "flex w-full items-center gap-2 bg-[var(--sat-surface-3)] px-3 sat-type-label text-[var(--sat-text-primary)]",
        sashBorder("bottom"),
      );
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = slot.group.label || "(Empty)";
      const count = document.createElement("span");
      count.className = "tabular-nums text-[var(--sat-text-faint)]";
      count.textContent = String(slot.group.count);
      el.append(label, count);
      if (onDropToGroup) {
        rowStore.addEventListener(el, "dragover", (event) => {
          event.preventDefault();
        });
        rowStore.addEventListener(el, "drop", (event) => {
          const dragEvent = event as DragEvent;
          if (!onDropToGroup) return;
          dragEvent.preventDefault();
          const rowId = dragEvent.dataTransfer?.getData(
            "text/basalt-row-path",
          );
          if (rowId) onDropToGroup(rowId, groupDropValue(slot.group));
        });
      }
      return { ...emptyMeta(), sourceGroup: slot.group };
    }
    el.setAttribute("role", "row");
    el.setAttribute("aria-busy", "true");
    el.className = cn("grid w-full", sashBorder("bottom"));
    el.style.gridTemplateColumns = gridTemplateColumns;
    return emptyMeta();
  }

  const row = rowAtFlat(slot.flatIndex);
  if (!row) {
    el.setAttribute("role", "row");
    el.setAttribute("aria-busy", "true");
    el.dataset.tableRowPlaceholder = String(slot.flatIndex);
    el.className = cn("grid w-full", sashBorder("bottom"));
    el.style.gridTemplateColumns = gridTemplateColumns;
    return emptyMeta(slot.flatIndex);
  }

  const key = rowKey(row);
  el.setAttribute("role", "row");
  el.tabIndex = -1;
  el.dataset.tableRow = row.path;
  el.dataset.rowIdentity = key;
  el.className = cn(
    "grid w-full items-center sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]/60",
    sashBorder("bottom"),
  );
  el.style.gridTemplateColumns = gridTemplateColumns;
  el.style.columnGap = "0";
  el.style.padding = "0";

  if (onDropToGroup && !row.is_folder) {
    el.draggable = true;
    rowStore.addEventListener(el, "dragstart", (event) => {
      const dragEvent = event as DragEvent;
      if (!onDropToGroup || row.is_folder || !dragEvent.dataTransfer) return;
      dragEvent.dataTransfer.setData("text/basalt-row-path", key);
      dragEvent.dataTransfer.effectAllowed = "move";
    });
  }

  rowStore.addEventListener(el, "click", (event) => {
    const mouseEvent = event as MouseEvent;
    if ((mouseEvent.metaKey || mouseEvent.ctrlKey) && onToggleRowSelection) {
      onToggleRowSelection(key, mouseEvent.shiftKey);
      return;
    }
    if (!(mouseEvent.target as HTMLElement).closest("[data-cell]")) {
      onRowClick(row, mouseEvent);
    }
  });

  const editing = editingCell.get();
  const editingCol =
    editing?.rowIndex === slot.flatIndex ? editing.colIndex : -1;

  cols.forEach((column, colIndex) => {
    const isEditing =
      editing?.rowIndex === slot.flatIndex && editing?.colIndex === colIndex;
    const cellEl = document.createElement("div");
    cellEl.setAttribute("role", "gridcell");
    cellEl.tabIndex = -1;
    cellEl.dataset.reflowKey = column.id;
    cellEl.dataset.cell = column.id;
    cellEl.className = cn(
      "group/cell flex h-full min-w-0 items-center overflow-hidden px-3",
      sashBorder("end"),
      column.id === "file.name" &&
        colIndex > 0 &&
        "text-[var(--sat-text-muted)]",
    );
    cellEls.push(cellEl);

    rowStore.addEventListener(cellEl, "click", (event) => {
      const mouseEvent = event as MouseEvent;
      if ((mouseEvent.metaKey || mouseEvent.ctrlKey) && onToggleRowSelection) {
        mouseEvent.stopPropagation();
        onToggleRowSelection(key, mouseEvent.shiftKey);
        return;
      }
      const hadEdit = editingCell.get() !== null;
      const coord: CellCoord = { rowIndex: slot.flatIndex, colIndex };
      editingCell.set(null);
      if (mouseEvent.shiftKey && anchorCell.get()) focusCell.set(coord);
      else {
        anchorCell.set(coord);
        focusCell.set(coord);
      }
      if (hadEdit) renderRows();
      else syncSelection();
    });

    rowStore.addEventListener(cellEl, "dblclick", (event) => {
      event.stopPropagation();
      const coord: CellCoord = { rowIndex: slot.flatIndex, colIndex };
      anchorCell.set(coord);
      focusCell.set(coord);
      if (canEditCoord(coord)) editingCell.set(coord);
      renderRows();
    });

    const cellHandle = mountPropertyCell({
      value: row.cells[column.id],
      column,
      rowPath: row.path,
      isFolder: row.is_folder,
      editing: isEditing,
      container: portalContainer,
      onStartEdit: () => {
        const coord: CellCoord = { rowIndex: slot.flatIndex, colIndex };
        anchorCell.set(coord);
        focusCell.set(coord);
        if (canEditCoord(coord)) editingCell.set(coord);
        renderRows();
      },
      onCancelEdit: () => {
        editingCell.set(null);
        renderRows();
        scrollEl.focus();
      },
      onMutate: editor
        ? async (op) => {
            await editor.apply({
              propertyId: column.id,
              rowKeys: [key],
              edit: propertyEditFromOp(op),
            });
          }
        : undefined,
      onOpenPath:
        onOpenPath ??
        ((path, ev) => onRowClick({ path, cells: {}, group: null }, ev)),
      valueOptions:
        isEditing && editor
          ? editor.options({
              propertyId: column.id,
              rowKey: key,
              currentValue: row.cells[column.id],
            })
          : undefined,
      onTabMove: isEditing ? onTabMove : undefined,
    });
    cellHandles.push(cellHandle);
    cellEl.appendChild(cellHandle.element);
    el.appendChild(cellEl);
  });

  return {
    el,
    cellHandles,
    cellEls,
    disposables: rowStore,
    flatIndex: slot.flatIndex,
    editingCol,
    rowIdentity: key,
    sourceRow: row,
  };
}
