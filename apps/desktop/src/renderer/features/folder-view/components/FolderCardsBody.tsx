/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid rows/cells are CSS-positioned divs; native table elements cannot host the drag surface */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { basename } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useVirtualFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { useGridFlip } from "../hooks/useGridFlip";
import { createUntitledNoteInFolder } from "../hooks/useFolderViewActions";
import { isAppendOnlyOrder } from "../lib/folderKeyNav";
import { computeCardGridLayout } from "../lib/gridLayout";
import type { FolderViewEntry } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import { FolderCardSlot } from "./FolderCardSlot";
import {
  FolderEntryMenu,
  resolveEntryMenuAnchor,
  type FolderEntryMenuTarget,
} from "./FolderEntryMenuItems";
import { GridDragOverlay } from "./GridDragOverlay";

const DEFAULT_W = 800;
const DEFAULT_H = 600;

export interface FolderCardsBodyProps {
  /** Dense resident entries (bounded by eviction); rows derive by index. */
  entries: FolderViewEntry[];
  /** Legacy sparse snapshot; `getEntryAt` is the primary index derivation. */
  sparseItems?: readonly (FolderViewEntry | undefined)[];
  /** Full virtual count; the grid spans it even for unloaded pages. */
  totalCount?: number;
  getEntryAt?: (index: number) => FolderViewEntry | undefined;
  folderPath: string;
  onRefresh: () => Promise<void>;
  onReorder: (orderedPaths: string[]) => void;
  onMoveToFolder: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder: (
    sourcePaths: string[],
    targetFolderPath: string,
  ) => void;
  selectedPaths: string[];
  onExtendSelection: (targetIndex: number, anchorIndex: number) => void;
  onOpenEntry: (
    entry: FolderViewEntry,
    event?: ReactMouseEvent,
    index?: number,
  ) => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRename: (entry: FolderViewEntry) => void;
  onDelete: (entry: FolderViewEntry) => void;
  onDuplicate: (entry: FolderViewEntry) => void;
  onVisibleRangeChange?: (
    start: number,
    end: number,
  ) => void | Promise<unknown>;
}

export const FolderCardsBody = memo(function FolderCardsBody(
  props: FolderCardsBodyProps,
) {
  const { entries, folderPath, onRefresh, selectedPaths } = props;
  const services = useViewServices();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_W);
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(
    null,
  );
  const [arrivingPath, setArrivingPath] = useState<string | null>(null);
  const arrivalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
    },
    [],
  );

  const markArriving = useCallback((path: string) => {
    setArrivingPath(path);
    if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
    arrivalTimer.current = setTimeout(() => setArrivingPath(null), 300);
  }, []);

  const {
    columnCount,
    cardWidth,
    cardHeight,
    rowStride,
    gridGap,
    gridPadding,
  } = computeCardGridLayout(containerWidth);

  const externalDrop = useExternalFileDrop({
    folderPath,
    refresh: onRefresh,
    onError: (m) => services.showNotice?.(m),
  });

  // Sparse window not fully resident: the grid spans the full virtual
  // count and derives each row by index, and manual reorder is disabled
  // (it would persist a partial order; only folder-drop drags run).
  const effectiveTotal = props.totalCount ?? entries.length;
  const hasSparseTotal = effectiveTotal > entries.length;
  const getEntryAtProp = props.getEntryAt;
  const sparseItemsProp = props.sparseItems;
  const entryAt = useCallback(
    (index: number): FolderViewEntry | undefined =>
      getEntryAtProp?.(index) ?? sparseItemsProp?.[index],
    [getEntryAtProp, sparseItemsProp],
  );
  const entryAtRef = useRef(entryAt);
  entryAtRef.current = entryAt;

  const {
    orderedItems: ordered,
    itemsByPath,
    dragState,
    settlingDrag,
    clearSettlingDrag,
    handleCardPointerDown,
  } = useGridCardDrag({
    items: entries,
    gridContainerRef: gridRef,
    scrollContainerRef: scrollRef,
    virtualLayout: {
      columnCount,
      itemWidth: cardWidth,
      itemHeight: cardHeight,
      gap: gridGap,
      paddingInline: gridPadding,
      paddingTop: gridPadding,
    },
    fallbackWidth: cardWidth,
    fallbackHeight: cardHeight,
    allowReorder: !hasSparseTotal,
    onReorder: hasSparseTotal ? undefined : props.onReorder,
    onMoveToFolder: (src, dst) => {
      markArriving(dst);
      props.onMoveToFolder(src, dst);
    },
    onMoveSelectedToFolder: (srcs, dst) => {
      markArriving(dst);
      props.onMoveSelectedToFolder(srcs, dst);
    },
    selectedPaths,
  });

  // Dense row slices exist only in dense mode; in sparse mode rows are
  // derived by virtual index from the sparse window, with no dense
  // materialization.
  const virtualRows = useMemo(() => {
    if (hasSparseTotal) return [];
    const rows: {
      key: string;
      startIndex: number;
      slice: FolderViewEntry[];
    }[] = [];
    for (let i = 0; i < ordered.length; i += columnCount) {
      rows.push({
        key: `r${i}`,
        startIndex: i,
        slice: ordered.slice(i, i + columnCount),
      });
    }
    return rows;
  }, [columnCount, hasSparseTotal, ordered]);

  const orderedPathsForFlip = useMemo(
    () => ordered.map((e) => e.path),
    [ordered],
  );
  const prevOrderedPathsRef = useRef<string[]>([]);
  const flipIsAppend = isAppendOnlyOrder(
    prevOrderedPathsRef.current,
    orderedPathsForFlip,
  );
  useEffect(() => {
    prevOrderedPathsRef.current = orderedPathsForFlip;
  }, [orderedPathsForFlip]);

  const orderKey = useMemo(
    () =>
      hasSparseTotal
        ? "sparse"
        : `${orderedPathsForFlip.join("\u0000")}|${columnCount}`,
    [columnCount, hasSparseTotal, orderedPathsForFlip],
  );
  // FLIP animates genuine reorders only — skipped on append (scrolling
  // loads more pages) and in sparse mode, where reorder is disabled.
  useGridFlip({
    containerRef: gridRef,
    orderKey,
    disabled: hasSparseTotal || flipIsAppend,
  });

  const observeElementRect = useCallback(
    (
      instance: Virtualizer<HTMLDivElement, Element>,
      cb: (rect: { width: number; height: number }) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const emit = (w: number, h: number) => {
        if (w > 0) setContainerWidth((p) => (Math.abs(p - w) >= 1 ? w : p));
        if (w <= 0 && h <= 0) {
          cb({ width: DEFAULT_W, height: DEFAULT_H });
          return;
        }
        cb({
          width: Math.round(w || DEFAULT_W),
          height: Math.round(h || DEFAULT_H),
        });
      };
      const initial = el.getBoundingClientRect();
      emit(initial.width || el.clientWidth, initial.height || el.clientHeight);
      if (typeof ResizeObserver === "undefined") return undefined;
      const observer = new ResizeObserver((entries2) => {
        const box = entries2[0]?.contentRect;
        emit(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight);
      });
      observer.observe(el);
      return () => observer.disconnect();
    },
    [],
  );

  const useSparse = hasSparseTotal;
  const virtualRowCount = useSparse
    ? Math.ceil(effectiveTotal / columnCount)
    : virtualRows.length;

  const virtualizer = useVirtualizer({
    count: virtualRowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowStride,
    overscan: 2,
    paddingStart: gridPadding,
    paddingEnd: gridPadding,
    initialRect: { width: DEFAULT_W, height: DEFAULT_H },
    observeElementRect,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowStride, virtualRowCount]);

  const virtualItems = virtualizer.getVirtualItems();
  const onVisibleRangeChange = props.onVisibleRangeChange;
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    if (useSparse) {
      const first = virtualItems[0]!.index * columnCount;
      const last = Math.min(
        effectiveTotal - 1,
        (virtualItems[virtualItems.length - 1]!.index + 1) * columnCount - 1,
      );
      if (last >= first) void onVisibleRangeChange(first, last);
      return;
    }
    let min = Infinity;
    let max = -1;
    for (const v of virtualItems) {
      const row = virtualRows[v.index];
      if (row) {
        min = Math.min(min, row.startIndex);
        max = Math.max(max, row.startIndex + row.slice.length - 1);
      }
    }
    if (max >= min) void onVisibleRangeChange(min, max);
  }, [
    columnCount,
    effectiveTotal,
    onVisibleRangeChange,
    useSparse,
    virtualItems,
    virtualRows,
  ]);

  const handleOpenMenu = useCallback(
    (entry: FolderViewEntry, anchor: HTMLElement) => {
      setMenuState({ entry, anchor });
    },
    [],
  );

  const cursor = useVirtualFolderCursor({
    sparse: useSparse,
    virtualTotal: effectiveTotal,
    densePaths: orderedPathsForFlip,
    columnCount,
    containerRef: scrollRef,
    entryAt,
    scrollToVirtualIndex: (index) => {
      virtualizer.scrollToIndex(Math.floor(index / columnCount), {
        align: "auto",
      });
    },
    resolveEntry: (path, index) =>
      useSparse ? entryAt(index) : itemsByPath.get(path),
    onActivate: (entry, index) => props.onOpenEntry(entry, undefined, index),
    onExtendSelection: props.onExtendSelection,
    onOpenMenu: (entry, _index, anchor) => handleOpenMenu(entry, anchor),
    onVisibleRangeChange,
  });

  // Stable opener for memoized cards: resolves entry and virtual index
  // from the click event so the callback identity stays stable.
  const itemsByPathRef = useRef(itemsByPath);
  itemsByPathRef.current = itemsByPath;
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleCardOpen = useCallback(
    (path: string, event?: ReactMouseEvent) => {
      const slot =
        event?.target instanceof Element
          ? event.target.closest("[data-virtual-index]")
          : null;
      const indexAttr = slot?.getAttribute("data-virtual-index");
      const parsed =
        indexAttr === null || indexAttr === undefined
          ? Number.NaN
          : Number.parseInt(indexAttr, 10);
      const index = Number.isFinite(parsed) ? parsed : undefined;
      const entry =
        (index !== undefined ? entryAtRef.current(index) : undefined) ??
        itemsByPathRef.current.get(path);
      if (entry) propsRef.current.onOpenEntry(entry, event, index);
    },
    [],
  );

  const handleCardPointerDownRef = useRef(handleCardPointerDown);
  handleCardPointerDownRef.current = handleCardPointerDown;
  const handleSlotPointerDown = useCallback(
    (entry: FolderViewEntry, event: ReactPointerEvent<HTMLElement>) => {
      handleCardPointerDownRef.current(entry, event);
    },
    [],
  );
  const handleSlotContextMenu = useCallback(
    (entry: FolderViewEntry, event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const anchor = resolveEntryMenuAnchor(event.currentTarget);
      setTimeout(() => setMenuState({ entry, anchor }), 0);
    },
    [],
  );

  const handleCreateNote = useCallback(
    (targetFolder: string) => {
      void createUntitledNoteInFolder(targetFolder, services, onRefresh);
    },
    [onRefresh, services],
  );

  const activePath = (dragState ?? settlingDrag)?.sourcePath ?? null;
  const dragged = activePath ? itemsByPath.get(activePath) : undefined;
  const ghostLabel = dragged ? dragged.name : "";
  const dropLabel = `Drop files into ${folderPath ? basename(folderPath) : "Vault"}`;

  if (effectiveTotal === 0) {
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
            ref={gridRef}
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const startIndex = virtualRow.index * columnCount;
              const slots: Array<FolderViewEntry | undefined> | null = useSparse
                ? Array.from(
                    {
                      length: Math.min(
                        columnCount,
                        Math.max(0, effectiveTotal - startIndex),
                      ),
                    },
                    (_, col) => entryAt(startIndex + col),
                  )
                : (virtualRows[virtualRow.index]?.slice ?? null);
              if (!slots) return null;
              return (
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
                  {slots.map((entry, columnIndex) => {
                    const itemIndex = startIndex + columnIndex;
                    if (!entry) {
                      return (
                        <div
                          key={`placeholder-${itemIndex}`}
                          role="gridcell"
                          aria-label="Loading item"
                          aria-busy="true"
                          className="relative h-full w-full rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/30"
                          style={{ aspectRatio: "5 / 6" }}
                        />
                      );
                    }
                    const isDragged = dragState?.sourcePath === entry.path;
                    const isSelected = selectedPaths.includes(entry.path);
                    const isDropTarget =
                      dragState !== null &&
                      Boolean(entry.is_folder) &&
                      dragState.dropTargetPath === entry.path;
                    return (
                      <FolderCardSlot
                        key={entry.path}
                        entry={entry}
                        itemIndex={itemIndex}
                        cardWidth={cardWidth}
                        isDragged={isDragged}
                        isSelected={isSelected}
                        isDropTarget={isDropTarget}
                        isArriving={arrivingPath === entry.path}
                        tabIndex={cursor.tabIndexFor(entry.path, itemIndex)}
                        onPointerDown={handleSlotPointerDown}
                        onOpen={handleCardOpen}
                        onOpenMenu={handleOpenMenu}
                        onRefresh={onRefresh}
                        onCreateNoteInFolder={handleCreateNote}
                        onContextMenu={handleSlotContextMenu}
                      />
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
        folderRows={ordered.filter((item) => item.is_folder)}
        onClose={() => setMenuState(null)}
        openTarget={props.openTarget}
        onRenameRow={props.onRename}
        onDuplicateRow={props.onDuplicate}
        onMoveToFolder={props.onMoveToFolder}
        onDeleteRow={props.onDelete}
        sideOffset={4}
      />
    </>
  );
});
