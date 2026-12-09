/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid rows/cells are CSS-positioned divs; native table elements cannot host the drag surface */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { basename, folderUriFor, type LeafMode } from "@workspace/utils";
import { cn } from "@workspace/ui/lib/utils";
import { useViewServices } from "@workspace/views";
import { createUntitledNoteInFolder } from "../hooks/useFolderBaseActions";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { useGridFlip } from "../hooks/useGridFlip";
import { useNoteActions } from "../hooks/useNoteActions";
import type { PropertyMutationOp } from "../lib/commands";
import { buildCardVirtualRows, formatCell } from "../lib/formatCell";
import { computeCardGridLayout } from "../lib/gridLayout";
import { rowKey } from "../lib/rowIdentity";
import { previewVersionFor, subscribePreviewInvalidation } from "../lib/previewCache";
import type { BaseGroup, BaseResult, BaseRow } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import { FolderCard } from "./FolderCard";
import {
  FolderEntryMenu,
  resolveEntryMenuAnchor,
  type FolderEntryMenuTarget,
} from "./FolderEntryMenuItems";
import { GridDragOverlay } from "./GridDragOverlay";
import { NoteCard } from "./NoteCard";

const DEFAULT_VIEWPORT_WIDTH = 800;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const ARRIVAL_MS = 300;
const GROUP_HEADER_HEIGHT = 32;
const EMPTY_GROUPS: BaseGroup[] = [];

export interface CardsBodyProps {
  rows: BaseRow[];
  groups?: BaseGroup[];
  columns: BaseResult["columns"];
  cardSize?: number;
  imageProperty?: string;
  imageAspectRatio: number;
  folderPath?: string;
  onRefresh: () => Promise<void>;
  allowReorder?: boolean;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder?: (sourcePaths: string[], targetFolderPath: string) => void;
  onDropToGroup?: (rowId: string, groupKey: string) => void;
  onMutateCell?: (rowId: string, propertyId: string, op: PropertyMutationOp) => Promise<void>;
  tagSuggestions?: readonly string[];
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  selectedPaths?: string[];
  onExtendSelection?: (path: string, fromPath?: string) => void;
  onOpenPath?: (path: string, eventOrMode?: ReactMouseEvent | LeafMode) => void;
  onOpenRow?: (row: BaseRow, event?: ReactMouseEvent) => void;
  onRenameRow?: (row: BaseRow) => void;
  onDeleteRow?: (row: BaseRow) => void;
  onDuplicateRow?: (row: BaseRow) => void;
}

export function CardsBody({
  rows,
  groups = EMPTY_GROUPS,
  columns,
  cardSize,
  imageProperty,
  imageAspectRatio,
  folderPath,
  onRefresh,
  allowReorder = false,
  onReorder,
  onMoveToFolder,
  onMoveSelectedToFolder,
  onDropToGroup,
  onMutateCell,
  tagSuggestions = [],
  onVisibleRangeChange,
  selectedPaths = [],
  onExtendSelection,
  onOpenPath,
  onOpenRow,
  onRenameRow,
  onDeleteRow,
  onDuplicateRow,
}: CardsBodyProps) {
  const services = useViewServices();
  const { openNote: fallbackOpenNote } = useNoteActions();
  const openPath = onOpenPath ?? fallbackOpenNote;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_VIEWPORT_WIDTH);
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(null);
  const [arrivingPath, setArrivingPath] = useState<string | null>(null);
  const [, setInvalidationTick] = useState(0);
  const arrivalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return subscribePreviewInvalidation(() => setInvalidationTick((prev) => prev + 1));
  }, []);

  useEffect(() => {
    return () => {
      if (arrivalTimerRef.current !== null) clearTimeout(arrivalTimerRef.current);
    };
  }, []);

  const {
    columnCount,
    cardWidth: actualCardWidth,
    cardHeight,
    rowStride,
    gridGap,
    gridPadding,
  } = computeCardGridLayout(containerWidth, cardSize);

  const markArriving = useCallback((path: string) => {
    setArrivingPath(path);
    if (arrivalTimerRef.current !== null) clearTimeout(arrivalTimerRef.current);
    arrivalTimerRef.current = setTimeout(() => {
      arrivalTimerRef.current = null;
      setArrivingPath(null);
    }, ARRIVAL_MS);
  }, []);

  const handleMoveToFolder = useCallback(
    (sourcePath: string, targetFolderPath: string) => {
      markArriving(targetFolderPath);
      onMoveToFolder?.(sourcePath, targetFolderPath);
    },
    [markArriving, onMoveToFolder],
  );

  const handleMoveSelectedToFolder = useCallback(
    (sourcePaths: string[], targetFolderPath: string) => {
      markArriving(targetFolderPath);
      onMoveSelectedToFolder?.(sourcePaths, targetFolderPath);
    },
    [markArriving, onMoveSelectedToFolder],
  );

  const handleCreateNoteInFolder = useCallback(
    (targetFolder: string) => {
      void createUntitledNoteInFolder(targetFolder, services, onRefresh);
    },
    [onRefresh, services],
  );

  const externalDrop = useExternalFileDrop({
    folderPath,
    refresh: onRefresh,
    onError: (message) => services.showNotice?.(message),
  });

  const {
    orderedItems: orderedRows,
    itemsByPath: rowsByPath,
    dragState,
    settlingDrag,
    clearSettlingDrag,
    handleCardPointerDown,
  } = useGridCardDrag({
    items: rows,
    gridContainerRef,
    scrollContainerRef: scrollRef,
    virtualLayout: {
      columnCount,
      itemWidth: actualCardWidth,
      itemHeight: cardHeight,
      gap: gridGap,
      paddingInline: gridPadding,
      paddingTop: gridPadding,
    },
    fallbackWidth: actualCardWidth,
    fallbackHeight: cardHeight,
    allowReorder,
    onReorder,
    onMoveToFolder: onMoveToFolder ? handleMoveToFolder : undefined,
    onMoveSelectedToFolder: onMoveSelectedToFolder ? handleMoveSelectedToFolder : undefined,
    selectedPaths,
  });

  const cardVirtualRows = useMemo(
    () => buildCardVirtualRows(orderedRows, groups, columnCount),
    [columnCount, groups, orderedRows],
  );

  const rowCount = cardVirtualRows.length;
  const orderKey = useMemo(
    () => `${orderedRows.map((row) => rowKey(row)).join("\u0000")}|${columnCount}`,
    [orderedRows, columnCount],
  );
  useGridFlip({ containerRef: gridContainerRef, orderKey });

  const observeElementRect = useCallback(
    (
      instance: Virtualizer<HTMLDivElement, Element>,
      cb: (rect: { width: number; height: number }) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const emit = (width: number, height: number) => {
        if (width > 0) {
          setContainerWidth((prev) => (Math.abs(prev - width) >= 1 ? width : prev));
        }
        if (width <= 0 && height <= 0) {
          cb({ width: DEFAULT_VIEWPORT_WIDTH, height: DEFAULT_VIEWPORT_HEIGHT });
          return;
        }
        cb({
          width: Math.round(width || DEFAULT_VIEWPORT_WIDTH),
          height: Math.round(height || DEFAULT_VIEWPORT_HEIGHT),
        });
      };

      const initial = el.getBoundingClientRect();
      emit(initial.width || el.clientWidth, initial.height || el.clientHeight);
      if (typeof ResizeObserver === "undefined") return undefined;
      const observer = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        emit(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight);
      });
      observer.observe(el);
      return () => observer.disconnect();
    },
    [],
  );

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      cardVirtualRows[index]?.kind === "header" ? GROUP_HEADER_HEIGHT : rowStride,
    overscan: 2,
    paddingStart: gridPadding,
    paddingEnd: gridPadding,
    initialRect: { width: DEFAULT_VIEWPORT_WIDTH, height: DEFAULT_VIEWPORT_HEIGHT },
    observeElementRect,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowStride, rowCount, cardVirtualRows]);

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    let minIdx = Infinity;
    let maxIdx = -1;
    for (const vRow of virtualItems) {
      const item = cardVirtualRows[vRow.index];
      if (item?.kind === "cards") {
        minIdx = Math.min(minIdx, item.startIndex);
        maxIdx = Math.max(maxIdx, item.startIndex + item.rows.length - 1);
      }
    }
    if (maxIdx >= minIdx) {
      onVisibleRangeChange(minIdx, maxIdx);
    }
  }, [cardVirtualRows, onVisibleRangeChange, virtualItems]);

  const effectiveImageProperty = useMemo(
    () => (imageAspectRatio > 0 ? imageProperty : undefined),
    [imageAspectRatio, imageProperty],
  );

  const handleOpenMenu = useCallback((row: BaseRow, anchor: HTMLElement) => {
    setMenuState({ row, anchor });
  }, []);

  const orderedPaths = useMemo(
    () => orderedRows.map((row) => row.path),
    [orderedRows],
  );

  const cursor = useFolderCursor({
    orderedPaths,
    columnCount,
    containerRef: scrollRef,
    scrollToIndex: (index) =>
      virtualizer.scrollToIndex(Math.floor(index / columnCount), { align: "auto" }),
    onActivate: (path) => {
      const row = rowsByPath.get(path);
      if (!row) return;
      if (onOpenRow) onOpenRow(row);
      else openPath(row.is_folder ? folderUriFor(row.path) : row.path);
    },
    onExtendSelection,
    onOpenMenu: (path, anchor) => {
      const row = rowsByPath.get(path);
      if (row) handleOpenMenu(row, anchor);
    },
  });

  const activeOverlayPath = (dragState ?? settlingDrag)?.sourcePath ?? null;
  const draggedRow = activeOverlayPath !== null ? rowsByPath.get(activeOverlayPath) : undefined;
  const ghostLabel = draggedRow
    ? formatCell(draggedRow.cells["file.name"]) || basename(draggedRow.path)
    : "";

  const renderCardContent = (row: BaseRow, isDropTarget = false, tabIndex?: number) =>
    row.is_folder ? (
      <FolderCard
        row={row}
        cardWidth={actualCardWidth}
        onOpen={(_path, event) =>
          onOpenRow ? onOpenRow(row, event) : openPath(folderUriFor(row.path), event)
        }
        onOpenMenu={handleOpenMenu}
        onRefresh={onRefresh}
        onCreateNoteInFolder={handleCreateNoteInFolder}
        isDropTarget={isDropTarget}
        isArriving={arrivingPath === row.path}
        tabIndex={tabIndex}
      />
    ) : (
      <NoteCard
        row={row}
        columns={columns}
        cardWidth={actualCardWidth}
        mtime={previewVersionFor(row)}
        imageProperty={effectiveImageProperty}
        onOpen={(_path, event) =>
          onOpenRow ? onOpenRow(row, event) : openPath(row.path, event)
        }
        onOpenMenu={handleOpenMenu}
        onMutateCell={onMutateCell}
        tagSuggestions={tagSuggestions}
        tabIndex={tabIndex}
      />
    );

  const dropLabel = `Drop files into ${folderPath ? basename(folderPath) : "Vault"}`;

  if (rows.length === 0) {
    return (
      <div className="relative h-full w-full" {...externalDrop.handlers}>
        <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">
          No results.
        </div>
        {externalDrop.isDragOver && <ExternalDropOverlay label={dropLabel} />}
      </div>
    );
  }

  return (
    <>
      <div className="relative h-full w-full">
        <div
          ref={scrollRef}
          role="grid"
          tabIndex={-1}
          aria-label="Folder contents"
          aria-multiselectable={selectedPaths.length > 0 ? true : undefined}
          className="h-full w-full overflow-auto"
          onKeyDown={cursor.handleKeyDown}
          onFocusCapture={cursor.handleFocusCapture}
          {...externalDrop.handlers}
        >
          <div
            ref={gridContainerRef}
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const vItem = cardVirtualRows[virtualRow.index];
              if (!vItem) return null;
              if (vItem.kind === "header") {
                return (
                  <div
                    key={vItem.key}
                    data-base-group={vItem.group.id}
                    onDragOver={(event) => {
                      if (onDropToGroup) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      if (!onDropToGroup) return;
                      event.preventDefault();
                      const rowId = event.dataTransfer.getData("text/basalt-row-path");
                      if (rowId) onDropToGroup(rowId, vItem.group.id);
                    }}
                    className="absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/80 px-4 sat-type-label text-[var(--sat-text-primary)]"
                    style={{
                      height: GROUP_HEADER_HEIGHT,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <span className="truncate">{vItem.group.label || "(Empty)"}</span>
                    <span className="tabular-nums text-[var(--sat-text-faint)]">
                      {vItem.group.count}
                    </span>
                  </div>
                );
              }
              const startIndex = vItem.startIndex;
              const slice = vItem.rows;
              return (
                // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized grid rows cannot be native <tr>; CSS grid positions them
                <div
                  key={virtualRow.key}
                  role="row"
                  className="absolute left-0 top-0 grid w-full"
                  style={{
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingInline: gridPadding,
                    gap: gridGap,
                    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                  }}
                >
                  {slice.map((row, columnIndex) => {
                    const itemIndex = startIndex + columnIndex;
                    const isDragged = dragState?.sourcePath === row.path;
                    const isHiddenSlot = isDragged;
                    const isSelected = selectedPaths.includes(rowKey(row));
                    const isDropTarget =
                      dragState !== null &&
                      Boolean(row.is_folder) &&
                      dragState.dropTargetPath === row.path;
                    return (
                      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized grid cell holds a card button; native <td> cannot carry the drag surface
                      <div
                        key={rowKey(row)}
                        role="gridcell"
                        tabIndex={-1}
                        aria-selected={isSelected}
                        data-grid-card-key={rowKey(row)}
                        data-dragging-card={isDragged ? "true" : undefined}
                        data-selected={isSelected ? "true" : undefined}
                        draggable={Boolean(onDropToGroup) && !row.is_folder}
                        onDragStart={(event) => {
                          if (!onDropToGroup || row.is_folder) return;
                          event.dataTransfer.setData("text/basalt-row-path", rowKey(row));
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onPointerDown={(event) => handleCardPointerDown(row, event)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          const anchor = resolveEntryMenuAnchor(event.currentTarget);
                          setTimeout(() => setMenuState({ row, anchor }), 0);
                        }}
                        className={cn(
                          "relative h-full w-full",
                          isHiddenSlot && "rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/45",
                          isSelected &&
                            "rounded-[var(--sat-radius-xl)] ring-1 ring-[color-mix(in_srgb,var(--sat-accent-primary)_55%,transparent)]",
                        )}
                        style={{ aspectRatio: "5 / 6" }}
                      >
                        <div className={cn("h-full w-full", isHiddenSlot && "pointer-events-none opacity-0")}>
                          {renderCardContent(
                            row,
                            isDropTarget,
                            cursor.tabIndexFor(rowKey(row), itemIndex),
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {externalDrop.isDragOver && <ExternalDropOverlay label={dropLabel} />}
      </div>

      <GridDragOverlay
        dragState={dragState}
        settlingDrag={settlingDrag}
        label={ghostLabel}
        onSettleComplete={clearSettlingDrag}
      />

      <FolderEntryMenu
        target={menuState}
        folderRows={orderedRows.filter((item) => item.is_folder)}
        onClose={() => setMenuState(null)}
        openTarget={(target, mode) => openPath(target, mode)}
        onRenameRow={onRenameRow}
        onDuplicateRow={onDuplicateRow}
        onMoveToFolder={onMoveToFolder}
        onDeleteRow={onDeleteRow}
        sideOffset={4}
      />
    </>
  );
}
