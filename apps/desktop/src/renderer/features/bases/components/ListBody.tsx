/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized rows are CSS-positioned divs; native <option> cannot host the row drag surface */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { folderUriFor, stemOf, type LeafMode } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { useNoteActions } from "../hooks/useNoteActions";
import type { PropertyEditorActions } from "../hooks/usePropertyEditor";
import { rowKey } from "../lib/rowIdentity";
import type { BaseResult, BaseRow } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import {
  FolderEntryMenu,
  resolveEntryMenuAnchor,
  type FolderEntryMenuTarget,
} from "./FolderEntryMenuItems";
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
const DRAG_PILL_WIDTH = 220;
const DRAG_PILL_HEIGHT = 40;

interface ListBodyProps {
  rows: BaseRow[];
  columns: BaseResult["columns"];
  identityProperty?: string;
  sort?: BaseSort[];
  folderPath?: string;
  onRefresh?: () => Promise<void>;
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onDeleteRow?: (row: BaseRow) => Promise<void> | void;
  allowReorder?: boolean;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder?: (sourcePaths: string[], targetFolderPath: string) => void;
  selectedPaths?: string[];
  onExtendSelection?: (path: string, fromPath?: string) => void;
  onOpenPath?: (path: string, eventOrMode?: ReactMouseEvent | LeafMode) => void;
  onOpenRow?: (row: BaseRow, event?: ReactMouseEvent) => void;
  onRenameRow?: (row: BaseRow) => void;
  onDuplicateRow?: (row: BaseRow) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
}

export function ListBody({
  rows,
  columns,
  identityProperty = "file.name",
  sort = [],
  folderPath,
  onRefresh,
  onSortColumn,
  onDeleteRow,
  allowReorder = false,
  onReorder,
  onMoveToFolder,
  onMoveSelectedToFolder,
  selectedPaths = [],
  onExtendSelection,
  onOpenPath,
  onOpenRow,
  onRenameRow,
  onDuplicateRow,
  editor,
  onVisibleRangeChange,
}: ListBodyProps) {
  const services = useViewServices();
  const { openNote: fallbackOpenNote } = useNoteActions();
  const openPath = onOpenPath ?? fallbackOpenNote;
  const parentRef = useRef<HTMLDivElement>(null);
  const rowsContainerRef = useRef<HTMLDivElement>(null);
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(null);
  const [editingCell, setEditingCell] = useState<{ key: string; colId: string } | null>(null);
  const refresh = onRefresh ?? (async () => undefined);
  const externalDrop = useExternalFileDrop({
    folderPath,
    refresh,
    onError: (message) => services.showNotice?.(message),
  });

  const {
    orderedItems: orderedRows,
    itemsByPath: rowsByPath,
    dragState,
    handleCardPointerDown,
  } = useGridCardDrag({
    items: rows,
    gridContainerRef: rowsContainerRef,
    scrollContainerRef: parentRef,
    virtualLayout: {
      columnCount: 1,
      // One-column list: slot width only bounds hit-testing, so any live pane
      // width (or a generous fallback before measurement) is correct.
      itemWidth: parentRef.current?.clientWidth || 100_000,
      itemHeight: ROW_HEIGHT,
      gap: 0,
      paddingInline: 0,
      paddingTop: ROW_HEIGHT,
    },
    fallbackWidth: parentRef.current?.clientWidth || 480,
    fallbackHeight: ROW_HEIGHT,
    allowReorder,
    onReorder,
    onMoveToFolder,
    onMoveSelectedToFolder,
    selectedPaths,
    folderZoneAxis: "vertical",
  });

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

  const virtualizer = useVirtualizer({
    count: orderedRows.length,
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

  const orderedPaths = useMemo(
    () => orderedRows.map((row) => row.path),
    [orderedRows],
  );

  const cursor = useFolderCursor({
    orderedPaths,
    columnCount: 1,
    containerRef: parentRef,
    scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: "auto" }),
    onActivate: (path) => {
      const row = rowsByPath.get(path);
      if (!row) return;
      if (onOpenRow) onOpenRow(row);
      else openPath(row.is_folder ? folderUriFor(row.path) : row.path);
    },
    onExtendSelection,
    onOpenMenu: (path, anchor) => {
      const row = rowsByPath.get(path);
      if (row) setMenuState({ row, anchor });
    },
  });

  if (rows.length === 0) {
    return (
      <div className="relative h-full w-full" {...externalDrop.handlers}>
        <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
          No results.
        </div>
        {externalDrop.isDragOver && (
          <ExternalDropOverlay label="Drop files into this folder" />
        )}
      </div>
    );
  }

  const primarySort = sort[0];
  const draggedRow = dragState !== null ? rowsByPath.get(dragState.sourcePath) : undefined;
  const openTargetFor = (row: BaseRow) =>
    row.is_folder ? folderUriFor(row.path) : row.path;

  const handleHeaderClick = (columnId: string) => {
    onSortColumn?.(columnId, nextColumnSort(sort, columnId));
  };

  const activeMenuRow = menuState?.row ?? null;

  return (
    <div className="relative h-full w-full">
      <div
        ref={parentRef}
        className="h-full overflow-auto"
        {...externalDrop.handlers}
      >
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

      <div
        ref={rowsContainerRef}
        role="listbox"
        tabIndex={-1}
        aria-label="Folder contents"
        aria-multiselectable={selectedPaths.length > 0 ? true : undefined}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
        onKeyDown={cursor.handleKeyDown}
        onFocusCapture={cursor.handleFocusCapture}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = orderedRows[item.index];
          if (!row) return null;
          const title = listRowTitle(row, identityProperty);
          const isMenuOpenForRow =
            activeMenuRow != null && rowKey(activeMenuRow) === rowKey(row);
          const isSelected = selectedPaths.includes(rowKey(row));
          const isDragged = dragState?.sourcePath === row.path;
          const isDropTarget =
            dragState !== null && row.is_folder && dragState.dropTargetPath === row.path;

          return (
            <div
              key={item.key}
              role="option"
              tabIndex={-1}
              aria-selected={isSelected}
              data-row-path={row.path}
              data-row-kind={row.is_folder ? "folder" : "note"}
              data-selected={isSelected ? "true" : undefined}
              data-dragging-row={isDragged ? "true" : undefined}
              data-drop-target={isDropTarget ? "true" : undefined}
              onPointerDown={(event) => handleCardPointerDown(row, event)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const anchor = resolveEntryMenuAnchor(event.currentTarget);
                setTimeout(() => setMenuState({ row, anchor }), 0);
              }}
              className={cn(
                "group absolute left-0 top-0 w-full transition-colors",
                isDragged && "opacity-25",
              )}
              style={{
                height: item.size,
                transform: `translateY(${item.start}px)`,
              }}
            >
              {/* The keyed slot stays untransformed so drag snapshots read its settled rect. */}
              <div
                data-grid-card-key={rowKey(row)}
                className={cn(
                  "grid h-full w-full items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70",
                  isMenuOpenForRow && "bg-[var(--sat-surface-3)]/70",
                  (isSelected || isDropTarget) &&
                    "bg-[var(--sat-table-selection)] ring-1 ring-inset ring-[var(--sat-table-focus-ring)]",
                )}
                style={{
                  gridTemplateColumns: headerGridTemplate,
                  columnGap: 0,
                }}
              >
                {/* oxlint-disable-next-line basalt/no-aria-pressed-on-button -- row selection, not a binary toggle (spec §6.1) */}
                <Button
                  type="button"
                  variant="ghost"
                  data-card-surface="true"
                  tabIndex={cursor.tabIndexFor(rowKey(row), item.index)}
                  aria-pressed={isSelected}
                  onClick={(event) => onOpenRow ? onOpenRow(row, event) : openPath(openTargetFor(row), event)}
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
                            {listRowTitle(row)}
                          </span>
                        </div>
                      );
                    }
                    if (column.id === "file.mtime" || column.id === "file.ctime") {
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
                      editingCell?.key === rowKey(row) && editingCell?.colId === column.id;
                    const isIdentityCell =
                      column.id === identityProperty && identityProperty !== "file.name";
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
                          isFolder={row.is_folder}
                          editing={isEditing}
                          onStartEdit={
                            editor
                              ? () => setEditingCell({ key: rowKey(row), colId: column.id })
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

                <div className="flex items-center justify-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    data-entry-menu-trigger="true"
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
            </div>
          );
        })}
      </div>
    </div>

      {externalDrop.isDragOver && (
        <ExternalDropOverlay label="Drop files into this folder" />
      )}

      {dragState !== null && draggedRow !== undefined && (
        <div
          data-drag-ghost={dragState.sourcePath}
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-50 flex items-center gap-2 overflow-hidden rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 shadow-lg"
          style={{
            width: DRAG_PILL_WIDTH,
            height: DRAG_PILL_HEIGHT,
            transform: `translate3d(${dragState.currentX - DRAG_PILL_WIDTH / 2}px, ${dragState.currentY - DRAG_PILL_HEIGHT / 2 + dragState.magneticY}px, 0)`,
          }}
        >
          <Icon
            name={draggedRow.is_folder ? "folder" : "file-text"}
            size={14}
            className="shrink-0 text-[var(--sat-text-muted)]"
          />
          <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
            {listRowTitle(draggedRow)}
          </span>
          {dragState.movingCount > 1 && (
            <span
              data-drag-count={dragState.movingCount}
              className="ml-auto shrink-0 rounded-full bg-[var(--sat-accent-fill)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-primary)]"
            >
              {dragState.movingCount}
            </span>
          )}
        </div>
      )}

      {/* Single shared row menu avoids per-row portals/listeners (CONVENTIONS §7). */}
      <FolderEntryMenu
        target={menuState}
        folderRows={orderedRows.filter((item) => item.is_folder)}
        onClose={() => setMenuState(null)}
        openTarget={(target, mode) => openPath(target, mode)}
        onRenameRow={onRenameRow}
        onDuplicateRow={onDuplicateRow}
        onMoveToFolder={onMoveToFolder}
        onDeleteRow={
          onDeleteRow
            ? (target) => {
                void onDeleteRow(target);
              }
            : undefined
        }
        side="bottom"
      />
    </div>
  );
}
