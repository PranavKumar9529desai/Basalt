import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import { cn } from "@workspace/ui/lib/utils";
import { dirname, folderUriFor } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useNoteActions } from "../hooks/useNoteActions";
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

const ROW_HEIGHT = 32;

interface ListBodyProps {
  rows: BaseRow[];
  columns: BaseResult["columns"];
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onDeleteRow?: (row: BaseRow) => Promise<void> | void;
}

interface RowMenuState {
  row: BaseRow;
  anchor: HTMLElement;
}

export function ListBody({
  rows,
  columns,
  sort = [],
  onSortColumn,
  onDeleteRow,
}: ListBodyProps) {
  const services = useViewServices();
  const { openNote } = useNoteActions();
  const parentRef = useRef<HTMLDivElement>(null);
  const [menuState, setMenuState] = useState<RowMenuState | null>(null);

  const listColumns = useMemo(() => resolveListColumns(columns), [columns]);
  const headerGridTemplate = useMemo(
    () => listHeaderGridTemplate(listColumns),
    [listColumns],
  );
  const dataGridTemplate = useMemo(
    () => listDataGridTemplate(listColumns),
    [listColumns],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 800, height: 400 },
  });

  if (rows.length === 0) {
    return (
      <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
        No results.
      </div>
    );
  }

  const primarySort = sort[0];
  const openTargetFor = (row: BaseRow) =>
    row.is_folder ? folderUriFor(row.path) : row.path;

  const handleHeaderClick = (columnId: string) => {
    onSortColumn?.(columnId, nextColumnSort(sort, columnId));
  };

  const activeMenuRow = menuState?.row ?? null;

  return (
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
        <div className="h-8" aria-hidden="true" />
      </div>

      <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          if (!row) return null;
          const title = listRowTitle(row);
          const isMenuOpenForRow = activeMenuRow?.path === row.path;

          return (
            <div
              key={item.key}
              data-row-path={row.path}
              data-row-kind={row.is_folder ? "folder" : "note"}
              className={cn(
                "group absolute left-0 top-0 grid w-full items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70",
                isMenuOpenForRow && "bg-[var(--sat-surface-3)]/70",
              )}
              style={{
                height: item.size,
                transform: `translateY(${item.start}px)`,
                gridTemplateColumns: headerGridTemplate,
                columnGap: 0,
              }}
            >
              <Button
                type="button"
                variant="ghost"
                onClick={(event) => openNote(openTargetFor(row), event)}
                className="grid h-full w-full items-center justify-start rounded-none p-0 text-left font-normal hover:bg-transparent"
                style={{
                  gridColumn: "1 / -2",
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
                          name={row.is_folder ? "folder" : "file-text"}
                          size={14}
                          className="shrink-0 text-[var(--sat-text-muted)]"
                        />
                        <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
                          {title}
                        </span>
                      </div>
                    );
                  }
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
                })}
              </Button>

              <div className="flex items-center justify-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Actions for ${title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setMenuState({ row, anchor: event.currentTarget });
                  }}
                  className={cn(
                    "text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:text-[var(--sat-text-primary)] group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
                    isMenuOpenForRow && "opacity-100",
                  )}
                >
                  <Icon name="dots" size={14} />
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Single shared row menu avoids per-row portals/listeners (CONVENTIONS §7). */}
      <DropdownMenu
        open={Boolean(menuState)}
        onOpenChange={(open) => {
          if (!open) setMenuState(null);
        }}
      >
        {menuState && (
          <DropdownMenuContent
            anchor={menuState.anchor}
            align="end"
            side="bottom"
          >
            <DropdownMenuItem
              onClick={() => {
                openNote(openTargetFor(menuState.row), "current");
                setMenuState(null);
              }}
            >
              <Icon name="external-link" size={14} />
              Open
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                openNote(openTargetFor(menuState.row), "tab");
                setMenuState(null);
              }}
            >
              <Icon name="link-new-tab" size={14} />
              Open in new tab
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const target = menuState.row.is_folder
                  ? menuState.row.path
                  : dirname(menuState.row.path);
                services.revealFolder?.(target);
                setMenuState(null);
              }}
            >
              <Icon name="folder-open" size={14} />
              Reveal in file explorer
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void navigator.clipboard?.writeText(menuState.row.path);
                setMenuState(null);
              }}
            >
              <Icon name="copy" size={14} />
              Copy path
            </DropdownMenuItem>
            {onDeleteRow && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    const target = menuState.row;
                    setMenuState(null);
                    void onDeleteRow(target);
                  }}
                >
                  <Icon name="trash" size={14} />
                  Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        )}
      </DropdownMenu>
    </div>
  );
}
