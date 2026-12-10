/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid rows/cells are CSS-positioned divs; native table elements cannot host sticky/drag/virtualized geometry */
import { useCallback, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import { UnstyledButton } from "@workspace/ui/components/ui/button";
import { useListReflow } from "@workspace/ui/lib/useListReflow";
import { cn } from "@workspace/ui/lib/utils";
import type { CellCoord } from "../hooks/useBaseTableKeyboard";
import { useColumnDrag } from "../hooks/useColumnDrag";
import { ColumnDragGhost } from "./ColumnDragGhost";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import { orderColumnsByIds } from "../lib/columnDrag";
import { formatCell } from "../lib/formatCell";
import type { GroupedItem } from "../lib/groupedItems";
import { rowKey } from "../lib/rowIdentity";
import type { BaseCellValue, BaseResult, BaseRow } from "../types";
import { type BaseSort, nextColumnSort } from "./ListBody.helpers";
import { groupDropValue } from "./KanbanBody";
import { propertyEditFromOp } from "./NoteCard";
import { PropertyCell } from "./PropertyCell";

export type DisplayItem = GroupedItem;

export interface CellRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

export function normalizeCellRange(
  anchor: CellCoord | null,
  focus: CellCoord | null,
): CellRange | null {
  if (!anchor && !focus) return null;
  const a = anchor ?? focus!;
  const b = focus ?? anchor!;
  return {
    minRow: Math.min(a.rowIndex, b.rowIndex),
    maxRow: Math.max(a.rowIndex, b.rowIndex),
    minCol: Math.min(a.colIndex, b.colIndex),
    maxCol: Math.max(a.colIndex, b.colIndex),
  };
}

interface TableBodyProps {
  items: DisplayItem[];
  virtualizer: Pick<Virtualizer<HTMLDivElement, Element>, "getVirtualItems" | "getTotalSize">;
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  rowHeightPx?: number;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number) => void;
  previewColumnIds?: string[] | null;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  onOpenPath?: (path: string, event?: ReactMouseEvent) => void;
  onCellClick?: (
    row: BaseRow,
    column: BaseResult["columns"][number],
    rowIndex: number,
    colIndex: number,
    event: ReactMouseEvent,
  ) => void;
  onCellDoubleClick?: (
    row: BaseRow,
    column: BaseResult["columns"][number],
    rowIndex: number,
    colIndex: number,
  ) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "options">;
  onCancelEdit?: () => void;
  anchorCell?: CellCoord | null;
  focusCell?: CellCoord | null;
  editingCell?: CellCoord | null;
  selectedPaths?: readonly string[];
  onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  onTabMove?: (direction: 1 | -1) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
}

/** Virtualized table body with sticky sortable/resizable headers and inline PropertyCell editing. */
export function TableBody({
  items,
  virtualizer,
  columns,
  gridTemplateColumns,
  rowHeightPx = 28,
  sort = [],
  onSortColumn,
  onResizeColumn,
  previewColumnIds,
  onPreviewColumnOrder,
  onReorderColumns,
  onRowClick,
  onOpenPath,
  onCellClick,
  onCellDoubleClick,
  editor,
  onCancelEdit,
  anchorCell = null,
  focusCell = null,
  editingCell = null,
  selectedPaths = [],
  onToggleRowSelection,
  onTabMove,
  onDropToGroup,
}: TableBodyProps) {
  const headerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const displayColumns = useMemo(
    () => orderColumnsByIds(columns, previewColumnIds),
    [columns, previewColumnIds],
  );
  const getHeaderRects = useCallback(
    () =>
      displayColumns.flatMap((column) => {
        const el = headerRefs.current[column.id];
        if (!el) return [];
        const rect = el.getBoundingClientRect();
        return [{ id: column.id, left: rect.left, width: rect.width }];
      }),
    [displayColumns],
  );
  const getColumnCells = useCallback(
    (columnId: string) =>
      items
        .filter((item) => item.kind === "row")
        .slice(0, 40)
        .map((item) => (item.kind === "row" ? formatCell(item.row.cells[columnId]) : "")),
    [items],
  );
  const getPanelHeight = useCallback(
    (top: number) => Math.max(160, window.innerHeight - top),
    [],
  );
  const columnDrag = useColumnDrag({
    columns,
    cellHeight: rowHeightPx,
    getHeaderRects,
    getPanelHeight,
    getColumnCells,
    onPreviewOrder: onPreviewColumnOrder ?? (() => {}),
    onCommitOrder: onReorderColumns ?? (() => {}),
  });
  const insertionLeft =
    columnDrag.insertionX !== null && rootRef.current
      ? columnDrag.insertionX - rootRef.current.getBoundingClientRect().left
      : null;
  useListReflow(
    rootRef,
    displayColumns.map((column) => column.id),
    true,
  );

  if (columns.length === 0) {
    return (
      <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
        No columns to display.
      </div>
    );
  }

  const range = normalizeCellRange(anchorCell, focusCell);
  const selectedPathSet = new Set(selectedPaths);

  const handleResizePointerDown = (
    columnId: string,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!onResizeColumn) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const headerEl = headerRefs.current[columnId];
    const startWidth = headerEl?.getBoundingClientRect().width ?? 160;
    let latestWidth = startWidth;

    const onMove = (moveEvent: PointerEvent) => {
      latestWidth = Math.max(80, Math.round(startWidth + (moveEvent.clientX - startX)));
      onResizeColumn(columnId, latestWidth);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onResizeColumn(columnId, latestWidth);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <>
    <div ref={rootRef} className="relative min-w-full w-max">
      <div
        role="rowgroup"
        className="sticky top-0 z-10 grid border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-compact font-medium text-[var(--sat-text-secondary)]"
        style={{ gridTemplateColumns, columnGap: 0 }}
      >
        {displayColumns.map((column) => {
          const activeSort = sort.find((entry) => entry.property === column.id);
          const displayLabel = column.name;
          return (
            <div
              key={column.id}
              data-reflow-key={column.id}
              ref={(el) => {
                headerRefs.current[column.id] = el;
              }}
              onPointerDown={(event) => {
                const el = headerRefs.current[column.id];
                if (el) columnDrag.onHeaderPointerDown(column.id, event, el);
              }}
              className={cn(
                "group/col relative flex min-w-0 items-center border-r border-[var(--sat-layout-border)]/40 last:border-r-0",
                columnDrag.draggingId === column.id && "opacity-40",
              )}
            >
              {onSortColumn ? (
                <UnstyledButton
                  aria-label={`Sort by ${displayLabel}`}
                  className="flex min-w-0 flex-1 items-center gap-1.5 truncate px-3 py-2 text-left transition-colors hover:bg-[var(--sat-surface-3)]/50 hover:text-[var(--sat-text-primary)]"
                  onClick={() => {
                    if (columnDrag.consumeClickSuppression()) return;
                    onSortColumn(column.id, nextColumnSort(sort, column.id));
                  }}
                  onKeyDown={(event) => {
                    if (!event.altKey || !onReorderColumns) return;
                    const direction =
                      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
                    if (direction === 0) return;
                    event.preventDefault();
                    const ids = columns.map((c) => c.id);
                    const from = ids.indexOf(column.id);
                    const to = from + direction;
                    if (from < 0 || to < 0 || to >= ids.length) return;
                    onReorderColumns(reorderIds(ids, from, to));
                  }}
                >
                  <span className="truncate">{displayLabel}</span>
                  {activeSort && (
                    <Icon
                      name={activeSort.direction === "desc" ? "arrow-down" : "arrow-up"}
                      size={11}
                      className="shrink-0 text-[var(--sat-accent-primary)]"
                    />
                  )}
                </UnstyledButton>
              ) : (
                <div className="truncate px-3 py-2">{displayLabel}</div>
              )}
              {onResizeColumn && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize ${column.name}`}
                  onPointerDown={(event) => handleResizePointerDown(column.id, event)}
                  className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize opacity-0 transition-opacity hover:bg-[var(--sat-accent-fill)] hover:opacity-100"
                />
              )}
            </div>
          );
        })}
      </div>

      {insertionLeft !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px] bg-[var(--sat-accent-primary)]"
          style={{ left: insertionLeft }}
        />
      )}

      <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          if (!item) return null;
          const style = {
            height: virtualRow.size,
            transform: `translateY(${virtualRow.start}px)`,
          };

          if (item.kind === "header") {
            return (
              <div
                key={item.key}
                data-base-group={item.group.id}
                onDragOver={(event) => {
                  if (onDropToGroup) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!onDropToGroup) return;
                  event.preventDefault();
                  const rowId = event.dataTransfer.getData("text/basalt-row-path");
                  if (rowId) onDropToGroup(rowId, groupDropValue(item.group));
                }}
                className="absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-3 sat-type-label text-[var(--sat-text-primary)]"
                style={style}
              >
                <span className="truncate">{item.group.label || "(Empty)"}</span>
                <span className="tabular-nums text-[var(--sat-text-faint)]">
                  {item.group.count}
                </span>
              </div>
            );
          }

          const isRowSelected = selectedPathSet.has(rowKey(item.row));

          return (
            <div
              key={item.key}
              role="row"
              tabIndex={-1}
              data-table-row={item.row.path}
              draggable={Boolean(onDropToGroup) && !item.row.is_folder}
              onDragStart={(event) => {
                if (!onDropToGroup || item.row.is_folder) return;
                event.dataTransfer.setData("text/basalt-row-path", rowKey(item.row));
                event.dataTransfer.effectAllowed = "move";
              }}
              className={cn(
                "absolute left-0 top-0 grid w-full items-center border-b border-[var(--sat-layout-border)]/50 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]/60",
                isRowSelected && "bg-[var(--sat-accent-fill)]/15",
              )}
              style={{ ...style, gridTemplateColumns, columnGap: 0, padding: 0 }}
              onClick={(event) => {
                if ((event.metaKey || event.ctrlKey) && onToggleRowSelection) {
                  onToggleRowSelection(rowKey(item.row), event.shiftKey);
                  return;
                }
                const cellEl = (event.target as HTMLElement).closest("[data-cell]");
                if (!cellEl) onRowClick(item.row, event);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.target === event.currentTarget) {
                  onRowClick(item.row);
                }
              }}
            >
              {displayColumns.map((column, colIndex) => {
                const inRange =
                  range !== null &&
                  virtualRow.index >= range.minRow &&
                  virtualRow.index <= range.maxRow &&
                  colIndex >= range.minCol &&
                  colIndex <= range.maxCol;
                const isFocused =
                  focusCell?.rowIndex === virtualRow.index &&
                  focusCell?.colIndex === colIndex;
                const isEditing =
                  editingCell?.rowIndex === virtualRow.index &&
                  editingCell?.colIndex === colIndex;

                return (
                  <div
                    key={column.id}
                    role="gridcell"
                    tabIndex={-1}
                    data-reflow-key={column.id}
                    data-cell={column.id}
                    data-selected={inRange ? "true" : undefined}
                    className={cn(
                      "group/cell flex h-full min-w-0 items-center overflow-hidden border-r border-[var(--sat-layout-border)]/30 px-3 last:border-r-0",
                      columnDrag.draggingId === column.id && "opacity-40",
                      // File name is context, not identity, when it is not
                      // the leading column (task rows).
                      column.id === "file.name" &&
                        colIndex > 0 &&
                        "text-[var(--sat-text-muted)]",
                      inRange && "bg-[var(--sat-accent-fill)]/15",
                      isFocused &&
                        "ring-1 ring-inset ring-[var(--sat-accent-primary)]",
                    )}
                    onClick={(event) => {
                      if ((event.metaKey || event.ctrlKey) && onToggleRowSelection) {
                        event.stopPropagation();
                        onToggleRowSelection(rowKey(item.row), event.shiftKey);
                        return;
                      }
                      onCellClick?.(
                        item.row,
                        column,
                        virtualRow.index,
                        colIndex,
                        event,
                      );
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "F2") {
                        event.preventDefault();
                        onCellDoubleClick?.(item.row, column, virtualRow.index, colIndex);
                      }
                    }}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onCellDoubleClick?.(
                        item.row,
                        column,
                        virtualRow.index,
                        colIndex,
                      );
                    }}
                  >
                    <PropertyCell
                      value={item.row.cells[column.id]}
                      column={column}
                      rowPath={item.row.path}
                      isFolder={item.row.is_folder}
                      editing={isEditing}
                      onStartEdit={() =>
                        onCellDoubleClick?.(
                          item.row,
                          column,
                          virtualRow.index,
                          colIndex,
                        )
                      }
                      onCancelEdit={onCancelEdit}
                      onMutate={
                        editor
                          ? async (op) => {
                              await editor.apply({
                                propertyId: column.id,
                                rowKeys: [rowKey(item.row)],
                                edit: propertyEditFromOp(op),
                              });
                            }
                          : undefined
                      }
                      onOpenPath={onOpenPath}
                      valueOptions={
                        isEditing && editor
                          ? editor.options({
                              propertyId: column.id,
                              rowKey: rowKey(item.row),
                              currentValue: item.row.cells[column.id],
                            })
                          : undefined
                      }
                      onTabMove={isEditing ? onTabMove : undefined}
                      className={
                        column.id === "file.name" && colIndex > 0
                          ? "text-[var(--sat-text-muted)]"
                          : undefined
                      }
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
    {columnDrag.ghost && (
      <ColumnDragGhost ghost={columnDrag.ghost} onSettleComplete={columnDrag.clearGhost} />
    )}
    </>
  );
}
