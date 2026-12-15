/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized rows are CSS-positioned divs; native <option> cannot host the row drag surface */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { stemOf, type LeafMode } from "@workspace/utils";
import { useNoteActions } from "../hooks/useNoteActions";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import { rowKey } from "../lib/rowIdentity";
import type { BaseResult, BaseRow } from "../types";
import {
  type BaseSort,
  formatListCell,
  listDataGridTemplate,
  listHeaderGridTemplate,
  listRowTitle,
  nextColumnSort,
  resolveListColumns,
} from "./ListBody.helpers";
import { propertyEditFromOp } from "./NoteCard";
import { PropertyCell } from "./PropertyCell";

const ROW_HEIGHT = 32;

interface ListBodyProps {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  columns: BaseResult["columns"];
  identityProperty?: string;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onOpenPath?: (path: string, eventOrMode?: ReactMouseEvent | LeafMode) => void;
  onOpenRow?: (row: BaseRow, event?: ReactMouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
}

export function ListBody({
  rows,
  sparseRows,
  totalCount,
  columns,
  identityProperty = "file.name",
  sort = [],
  onSortColumn,
  onOpenPath,
  onOpenRow,
  editor,
  onVisibleRangeChange,
}: ListBodyProps) {
  const { openNote: fallbackOpenNote } = useNoteActions();
  const openPath = onOpenPath ?? fallbackOpenNote;
  const parentRef = useRef<HTMLDivElement>(null);
  const [editingCell, setEditingCell] = useState<{
    key: string;
    colId: string;
  } | null>(null);

  const listColumns = useMemo(
    () => resolveListColumns(columns, identityProperty),
    [columns, identityProperty],
  );
  const headerGridTemplate = useMemo(
    () => listHeaderGridTemplate(listColumns),
    [listColumns],
  );
  const dataGridTemplate = useMemo(
    () => listDataGridTemplate(listColumns),
    [listColumns],
  );

  const sparseMode = sparseRows !== undefined && totalCount !== undefined;
  const rowCount = sparseMode ? totalCount : rows.length;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 800, height: 400 },
  });

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    const first = virtualItems[0]!.index;
    const last = virtualItems[virtualItems.length - 1]!.index;
    onVisibleRangeChange(first, last);
  }, [onVisibleRangeChange, virtualItems]);

  if (rowCount === 0) {
    return (
      <div className="h-full w-full p-4 sat-type-compact text-[var(--sat-text-muted)]">
        No results.
      </div>
    );
  }

  const primarySort = sort[0];

  const handleHeaderClick = (columnId: string) => {
    onSortColumn?.(columnId, nextColumnSort(sort, columnId));
  };

  return (
    <div className="relative h-full w-full">
      <div ref={parentRef} className="h-full overflow-auto">
        <div
          className="sticky top-0 z-10 grid items-center border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-label text-[var(--sat-text-muted)]"
          style={{ gridTemplateColumns: headerGridTemplate, columnGap: 0 }}
        >
          {listColumns.map((column) => {
            const isSorted = primarySort?.property === column.id;
            const direction = isSorted ? primarySort.direction : undefined;
            return (
              <Button
                key={column.id}
                type="button"
                variant="ghost"
                size="xs"
                aria-label={`Sort by ${column.name}`}
                data-sort-direction={direction}
                onClick={() => handleHeaderClick(column.id)}
                className={cn(
                  "h-8 w-full justify-start gap-1 rounded-none px-3 font-medium text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
                  isSorted && "text-[var(--sat-text-primary)]",
                )}
              >
                <span className="truncate">{column.name}</span>
                {isSorted && (
                  <Icon
                    name={direction === "desc" ? "chevron-down" : "chevron-up"}
                    size={12}
                    className="shrink-0 text-[var(--sat-text-secondary)]"
                  />
                )}
              </Button>
            );
          })}
        </div>

        <div
          role="listbox"
          tabIndex={-1}
          aria-label="Base contents"
          className="relative"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = sparseMode ? sparseRows[item.index] : rows[item.index];
            if (!row) {
              return (
                <div
                  key={item.key}
                  role="option"
                  aria-busy="true"
                  aria-label={`Loading row ${item.index + 1}`}
                  aria-selected={false}
                  data-list-row-placeholder={item.index}
                  className="absolute left-0 top-0 w-full border-b border-[var(--sat-layout-border)]/60"
                  style={{
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  }}
                />
              );
            }
            const title = listRowTitle(row, identityProperty);

            return (
              <div
                key={item.key}
                role="option"
                tabIndex={-1}
                aria-selected={false}
                data-row-path={row.path}
                className="group absolute left-0 top-0 w-full transition-colors"
                style={{
                  height: item.size,
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <div
                  data-grid-card-key={rowKey(row)}
                  className="grid h-full w-full items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70"
                  style={{
                    gridTemplateColumns: headerGridTemplate,
                    columnGap: 0,
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    data-card-surface="true"
                    tabIndex={item.index === 0 ? 0 : -1}
                    aria-label={title}
                    onClick={(event) =>
                      onOpenRow
                        ? onOpenRow(row, event)
                        : openPath(row.path, event)
                    }
                    className="grid h-full w-full items-center justify-start rounded-none p-0 text-left font-normal hover:bg-transparent"
                    style={{
                      gridColumn: "1 / -1",
                      gridTemplateColumns: dataGridTemplate,
                      columnGap: 0,
                      padding: 0,
                    }}
                  >
                    {listColumns.map((column) => {
                      if (column.id === "file.name") {
                        return (
                          <div
                            key={column.id}
                            className="flex min-w-0 items-center gap-2 px-3"
                          >
                            <Icon
                              name="file-text"
                              size={14}
                              className="shrink-0 text-[var(--sat-text-muted)]"
                            />
                            <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
                              {listRowTitle(row)}
                            </span>
                          </div>
                        );
                      }
                      if (
                        column.id === "file.mtime" ||
                        column.id === "file.ctime"
                      ) {
                        const formatted = formatListCell(row.cells[column.id]);
                        return (
                          <div
                            key={column.id}
                            className={cn(
                              "truncate px-3 sat-type-compact tabular-nums",
                              formatted
                                ? "text-[var(--sat-text-secondary)]"
                                : "text-[var(--sat-text-faint)]",
                            )}
                          >
                            {formatted || "—"}
                          </div>
                        );
                      }
                      const isEditing =
                        editingCell?.key === rowKey(row) &&
                        editingCell?.colId === column.id;
                      const isIdentityCell =
                        column.id === identityProperty &&
                        identityProperty !== "file.name";
                      return (
                        <div
                          key={column.id}
                          data-list-cell={column.id}
                          className={cn(
                            "min-w-0 truncate px-3",
                            isIdentityCell && "flex items-center gap-2",
                          )}
                        >
                          <PropertyCell
                            value={row.cells[column.id]}
                            column={column}
                            rowPath={row.path}
                            editing={isEditing}
                            onStartEdit={
                              editor
                                ? () =>
                                    setEditingCell({
                                      key: rowKey(row),
                                      colId: column.id,
                                    })
                                : undefined
                            }
                            onCancelEdit={() => setEditingCell(null)}
                            onMutate={
                              editor
                                ? async (op) => {
                                    await editor.apply({
                                      propertyId: column.id,
                                      rowKeys: [rowKey(row)],
                                      edit: propertyEditFromOp(op),
                                    });
                                  }
                                : undefined
                            }
                            valueOptions={
                              isEditing && editor
                                ? editor.options({
                                    propertyId: column.id,
                                    rowKey: rowKey(row),
                                    currentValue: row.cells[column.id],
                                  })
                                : undefined
                            }
                            className="text-[var(--sat-text-secondary)]"
                          />
                          {isIdentityCell && (
                            <span className="shrink-0 truncate sat-type-compact text-[var(--sat-text-faint)]">
                              {stemOf(row.path)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
