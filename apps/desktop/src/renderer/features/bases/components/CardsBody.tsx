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
import { Icon } from "@workspace/ui/components/icons";
import { useViewServices } from "@workspace/views";
import {
  DropdownMenu,
  DropdownMenuContent,
} from "@workspace/ui/components/ui/dropdown-menu";
import { createUntitledNoteInFolder } from "../hooks/useFolderBaseActions";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { useGridFlip } from "../hooks/useGridFlip";
import { useNoteActions } from "../hooks/useNoteActions";
import { formatCell } from "../lib/formatCell";
import { previewVersionFor, subscribePreviewInvalidation } from "../lib/previewCache";
import type { BaseResult, BaseRow } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import { FolderCard } from "./FolderCard";
import { FolderEntryMenuItems } from "./FolderEntryMenuItems";
import { NoteCard } from "./NoteCard";

const DEFAULT_CARD_WIDTH = 220;
const CARD_MIN_WIDTH = 140;
const CARD_MAX_WIDTH = 800;
const GRID_GAP = 16;
const GRID_GAP_WITH_FOLDERS = 24;
const GRID_PADDING = 16;
const DEFAULT_VIEWPORT_WIDTH = 800;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const DRAG_TILT_DEG = 2;
const COMPACT_PAPER_WIDTH = 110;
const COMPACT_PAPER_HEIGHT = 123;
const COMPACT_PILL_WIDTH = 220;
const COMPACT_PILL_HEIGHT = 40;
const ARRIVAL_MS = 300;

interface CardMenuState {
  row: BaseRow;
  anchorEl: HTMLElement;
}

export interface CardsBodyProps {
  rows: BaseRow[];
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
  const [menuState, setMenuState] = useState<CardMenuState | null>(null);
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

  const targetCardWidth = Math.min(
    Math.max(cardSize ?? DEFAULT_CARD_WIDTH, CARD_MIN_WIDTH),
    CARD_MAX_WIDTH,
  );
  const innerWidth = Math.max(CARD_MIN_WIDTH, containerWidth - GRID_PADDING * 2);
  const gridGap = rows.some((row) => row.is_folder) ? GRID_GAP_WITH_FOLDERS : GRID_GAP;
  const columnCount = Math.max(
    1,
    Math.floor((innerWidth + gridGap) / (targetCardWidth + gridGap)),
  );
  const actualCardWidth = Math.max(
    CARD_MIN_WIDTH,
    (innerWidth - gridGap * (columnCount - 1)) / columnCount,
  );
  const cardHeight = Math.round((actualCardWidth * 6) / 5);
  const rowStride = cardHeight + gridGap;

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
      paddingInline: GRID_PADDING,
      paddingTop: GRID_PADDING,
    },
    fallbackWidth: actualCardWidth,
    fallbackHeight: cardHeight,
    allowReorder,
    onReorder,
    onMoveToFolder: onMoveToFolder ? handleMoveToFolder : undefined,
    onMoveSelectedToFolder: onMoveSelectedToFolder ? handleMoveSelectedToFolder : undefined,
    selectedPaths,
  });

  const rowCount = Math.ceil(orderedRows.length / columnCount);
  const orderKey = useMemo(
    () => `${orderedRows.map((row) => row.path).join("\u0000")}|${columnCount}`,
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
    estimateSize: () => rowStride,
    overscan: 2,
    paddingStart: GRID_PADDING,
    paddingEnd: GRID_PADDING,
    initialRect: { width: DEFAULT_VIEWPORT_WIDTH, height: DEFAULT_VIEWPORT_HEIGHT },
    observeElementRect,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowStride, rowCount]);

  const effectiveImageProperty = useMemo(
    () => (imageAspectRatio > 0 ? imageProperty : undefined),
    [imageAspectRatio, imageProperty],
  );

  const handleOpenMenu = useCallback((row: BaseRow, anchorEl: HTMLElement) => {
    setMenuState({ row, anchorEl });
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

  const draggedRow = dragState !== null ? rowsByPath.get(dragState.sourcePath) : undefined;
  const ghostLabel = draggedRow
    ? formatCell(draggedRow.cells["file.name"]) || basename(draggedRow.path)
    : "";
  const dragGhostPill =
    dragState !== null && (dragState.isFolder || dragState.movingCount > 1);
  const ghostWidth = dragGhostPill ? COMPACT_PILL_WIDTH : COMPACT_PAPER_WIDTH;
  const ghostHeight = dragGhostPill ? COMPACT_PILL_HEIGHT : COMPACT_PAPER_HEIGHT;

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
              const startIndex = virtualRow.index * columnCount;
              const slice = orderedRows.slice(startIndex, startIndex + columnCount);
              return (
                // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized grid rows cannot be native <tr>; CSS grid positions them
                <div
                  key={virtualRow.key}
                  role="row"
                  className="absolute left-0 top-0 grid w-full"
                  style={{
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingInline: GRID_PADDING,
                    gap: gridGap,
                    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                  }}
                >
                  {slice.map((row, columnIndex) => {
                    const itemIndex = startIndex + columnIndex;
                    const isDragged = dragState?.sourcePath === row.path;
                    const isSelected = selectedPaths.includes(row.path);
                    const isDropTarget =
                      dragState !== null &&
                      Boolean(row.is_folder) &&
                      dragState.dropTargetPath === row.path;
                    return (
                      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized grid cell holds a card button; native <td> cannot carry the drag surface
                      <div
                        key={row.path}
                        role="gridcell"
                        aria-selected={isSelected}
                        data-grid-card-key={row.path}
                        data-dragging-card={isDragged ? "true" : undefined}
                        data-selected={isSelected ? "true" : undefined}
                        onPointerDown={(event) => handleCardPointerDown(row, event)}
                        className={cn(
                          "relative h-full w-full",
                          isDragged && "opacity-25",
                          isSelected && "rounded-[var(--sat-radius-xl)] ring-2 ring-[var(--sat-accent-primary)]",
                        )}
                        style={{ aspectRatio: "5 / 6" }}
                      >
                        {renderCardContent(
                          row,
                          isDropTarget,
                          cursor.tabIndexFor(row.path, itemIndex),
                        )}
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

      {dragState !== null && draggedRow !== undefined && (
        <div
          data-drag-ghost={dragState.sourcePath}
          aria-hidden="true"
          className={cn(
            "pointer-events-none fixed left-0 top-0 z-50 flex overflow-hidden border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] shadow-lg",
            dragGhostPill
              ? "items-center gap-2 rounded-full px-3"
              : "flex-col gap-1.5 rounded-[var(--sat-radius-md)] p-2",
          )}
          style={{
            width: ghostWidth,
            height: ghostHeight,
            transform: `translate3d(${dragState.currentX + dragState.magneticX - ghostWidth / 2}px, ${dragState.currentY + dragState.magneticY - ghostHeight / 2}px, 0) rotate(${dragGhostPill ? 0 : DRAG_TILT_DEG}deg) scale(1.02)`,
            transformOrigin: "center center",
          }}
        >
          <div className="flex w-full min-w-0 items-center gap-1.5">
            <Icon
              name={draggedRow.is_folder ? "folder" : "file-text"}
              size={14}
              className="shrink-0 text-[var(--sat-text-muted)]"
            />
            <span className="truncate sat-type-micro font-medium text-[var(--sat-text-primary)]">
              {ghostLabel}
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
          {!dragGhostPill && (
            <div className="w-full space-y-1 opacity-50" aria-hidden="true">
              <span className="block h-1 w-4/5 rounded bg-[var(--sat-surface-3)]" />
              <span className="block h-1 w-full rounded bg-[var(--sat-surface-3)]" />
              <span className="block h-1 w-2/3 rounded bg-[var(--sat-surface-3)]" />
            </div>
          )}
        </div>
      )}

      <DropdownMenu
        open={menuState !== null}
        onOpenChange={(open) => {
          if (!open) setMenuState(null);
        }}
      >
        <DropdownMenuContent anchor={menuState?.anchorEl} align="end" sideOffset={4}>
          {menuState && (
            <FolderEntryMenuItems
              row={menuState.row}
              folderRows={orderedRows.filter((item) => item.is_folder)}
              closeMenu={() => setMenuState(null)}
              openTarget={(target, mode) => openPath(target, mode)}
              onRenameRow={onRenameRow}
              onDuplicateRow={onDuplicateRow}
              onMoveToFolder={onMoveToFolder}
              onDeleteRow={onDeleteRow}
            />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
