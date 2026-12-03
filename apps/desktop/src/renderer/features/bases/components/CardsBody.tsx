import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { Icon } from "@workspace/ui/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import { useGridCardDrag, useGridFlip } from "../hooks/useGridFlip";
import { useNoteActions } from "../hooks/useNoteActions";
import { previewVersionFor, subscribePreviewInvalidation } from "../lib/previewCache";
import type { BaseResult, BaseRow } from "../types";
import { FolderCard } from "./FolderCard";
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
const DRAG_SCALE = 1.03;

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
  onRefresh: () => Promise<void>;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
}

function renderCardContent({
  row,
  columns,
  cardWidth,
  imageProperty,
  isDropTarget,
  onOpen,
  onOpenMenu,
  onRefresh,
}: {
  row: BaseRow;
  columns: BaseResult["columns"];
  cardWidth: number;
  imageProperty?: string;
  isDropTarget: boolean;
  onOpen: (path: string, event?: ReactMouseEvent) => void;
  onOpenMenu: (row: BaseRow, anchor: HTMLElement) => void;
  onRefresh: () => Promise<void>;
}) {
  return row.is_folder ? (
    <FolderCard
      row={row}
      cardWidth={cardWidth}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
      onRefresh={onRefresh}
      isDropTarget={isDropTarget}
    />
  ) : (
    <NoteCard
      row={row}
      columns={columns}
      cardWidth={cardWidth}
      mtime={previewVersionFor(row)}
      imageProperty={imageProperty}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />
  );
}

export function CardsBody({
  rows,
  columns,
  cardSize,
  imageProperty,
  imageAspectRatio,
  onRefresh,
  onReorder,
  onMoveToFolder,
}: CardsBodyProps) {
  const { openNote } = useNoteActions();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_VIEWPORT_WIDTH);
  const [menuState, setMenuState] = useState<CardMenuState | null>(null);
  const [, setInvalidationTick] = useState(0);

  useEffect(() => {
    return subscribePreviewInvalidation(() => setInvalidationTick((prev) => prev + 1));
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

  const {
    orderedItems: orderedRows,
    itemsByPath: rowsByPath,
    dragState,
    handleCardPointerDown,
  } = useGridCardDrag({
    items: rows,
    gridContainerRef,
    fallbackWidth: actualCardWidth,
    fallbackHeight: cardHeight,
    onReorder,
    onMoveToFolder,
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

  const draggedRow = dragState !== null ? rowsByPath.get(dragState.sourcePath) : undefined;

  if (rows.length === 0) {
    return (
      <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>
    );
  }

  return (
    <>
      <div ref={scrollRef} className="h-full w-full overflow-auto">
        <div
          ref={gridContainerRef}
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const startIndex = virtualRow.index * columnCount;
            const slice = orderedRows.slice(startIndex, startIndex + columnCount);
            return (
              <div
                key={virtualRow.key}
                className="absolute left-0 top-0 grid w-full"
                style={{
                  transform: `translateY(${virtualRow.start}px)`,
                  paddingInline: GRID_PADDING,
                  gap: gridGap,
                  gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                }}
              >
                {slice.map((row) => {
                  const isDragged = dragState?.sourcePath === row.path;
                  const isDropTarget =
                    dragState !== null &&
                    !dragState.isFolder &&
                    Boolean(row.is_folder) &&
                    dragState.dropTargetPath === row.path;
                  return (
                    <div
                      key={row.path}
                      data-grid-card-key={row.path}
                      data-dragging-card={isDragged ? "true" : undefined}
                      onPointerDown={(event) => handleCardPointerDown(row, event)}
                      className={
                        isDragged ? "relative h-full w-full opacity-25" : "relative h-full w-full"
                      }
                      style={{ aspectRatio: "5 / 6" }}
                    >
                      {renderCardContent({
                        row,
                        columns,
                        cardWidth: actualCardWidth,
                        imageProperty: effectiveImageProperty,
                        isDropTarget,
                        onOpen: openNote,
                        onOpenMenu: handleOpenMenu,
                        onRefresh,
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {dragState !== null && draggedRow !== undefined && (
        <div
          data-drag-ghost={dragState.sourcePath}
          aria-hidden="true"
          className={
            draggedRow.is_folder
              ? "pointer-events-none fixed left-0 top-0 z-50"
              : "pointer-events-none fixed left-0 top-0 z-50 rounded-[var(--sat-radius-xl)] shadow-[var(--sat-shadow-lg)]"
          }
          style={{
            width: dragState.width,
            height: dragState.height,
            transform: `translate3d(${dragState.currentX - dragState.offsetX}px, ${dragState.currentY - dragState.offsetY}px, 0) rotate(${DRAG_TILT_DEG}deg) scale(${DRAG_SCALE})`,
            transformOrigin: "center center",
            ...(draggedRow.is_folder ? { filter: "drop-shadow(var(--sat-shadow-lg))" } : {}),
          }}
        >
          {renderCardContent({
            row: draggedRow,
            columns,
            cardWidth: actualCardWidth,
            imageProperty: effectiveImageProperty,
            isDropTarget: false,
            onOpen: openNote,
            onOpenMenu: handleOpenMenu,
            onRefresh,
          })}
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
            <>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "current");
                }}
              >
                <Icon name="file-text" className="size-3.5" />
                Open
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "tab");
                }}
              >
                <Icon name="link-new-tab" className="size-3.5" />
                Open in new tab
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  openNote(target, "split");
                }}
              >
                <Icon name="square-split-horizontal" className="size-3.5" />
                Open to the right
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  const target = menuState.row.path;
                  setMenuState(null);
                  void navigator.clipboard?.writeText(target);
                }}
              >
                <Icon name="copy" className="size-3.5" />
                Copy path
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
