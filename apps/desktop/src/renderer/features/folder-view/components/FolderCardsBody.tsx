/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid rows/cells are CSS-positioned divs; native table elements cannot host the drag surface */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { basename } from "@workspace/utils";
import { cn } from "@workspace/ui/lib/utils";
import { useViewServices } from "@workspace/views";
import { useExternalFileDrop } from "../hooks/useExternalFileDrop";
import { useFolderCursor } from "../hooks/useFolderCursor";
import { useGridCardDrag } from "../hooks/useGridCardDrag";
import { useGridFlip } from "../hooks/useGridFlip";
import { createUntitledNoteInFolder } from "../hooks/useFolderViewActions";
import { sparseIndexForPath } from "../lib/folderKeyNav";
import { computeCardGridLayout } from "../lib/gridLayout";
import type { FolderViewEntry } from "../types";
import { ExternalDropOverlay } from "./ExternalDropOverlay";
import { FolderCard } from "./FolderCard";
import { FolderEntryMenu, resolveEntryMenuAnchor, type FolderEntryMenuTarget } from "./FolderEntryMenuItems";
import { FolderNoteCard } from "./FolderNoteCard";
import { GridDragOverlay } from "./GridDragOverlay";

const DEFAULT_W = 800;
const DEFAULT_H = 600;

export interface FolderCardsBodyProps {
  entries: FolderViewEntry[];
  sparseItems?: readonly (FolderViewEntry | undefined)[];
  totalCount?: number;
  folderPath: string;
  onRefresh: () => Promise<void>;
  onReorder: (orderedPaths: string[]) => void;
  onMoveToFolder: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder: (sourcePaths: string[], targetFolderPath: string) => void;
  selectedPaths: string[];
  onExtendSelection: (path: string, fromPath?: string) => void;
  onOpenEntry: (entry: FolderViewEntry, event?: ReactMouseEvent) => void;
  openTarget: (path: string, mode: "current" | "tab" | "split") => void;
  onRename: (entry: FolderViewEntry) => void;
  onDelete: (entry: FolderViewEntry) => void;
  onDuplicate: (entry: FolderViewEntry) => void;
  onVisibleRangeChange?: (start: number, end: number) => void;
}

export function FolderCardsBody(props: FolderCardsBodyProps) {
  const { entries, folderPath, onRefresh, selectedPaths } = props;
  const services = useViewServices();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_W);
  const [menuState, setMenuState] = useState<FolderEntryMenuTarget | null>(null);
  const [arrivingPath, setArrivingPath] = useState<string | null>(null);
  const arrivalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (arrivalTimer.current) clearTimeout(arrivalTimer.current); }, []);

  const markArriving = useCallback((path: string) => {
    setArrivingPath(path);
    if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
    arrivalTimer.current = setTimeout(() => setArrivingPath(null), 300);
  }, []);

  const { columnCount, cardWidth, cardHeight, rowStride, gridGap, gridPadding } =
    computeCardGridLayout(containerWidth);

  const externalDrop = useExternalFileDrop({
    folderPath,
    refresh: onRefresh,
    onError: (m) => services.showNotice?.(m),
  });

  // Sparse window not yet fully loaded: manual reorder would persist a
  // partial order, so only folder-drop drags run in this mode.
  const hasSparseTotal =
    props.sparseItems !== undefined &&
    props.totalCount !== undefined &&
    props.totalCount > entries.length;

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
    onMoveToFolder: (src, dst) => { markArriving(dst); props.onMoveToFolder(src, dst); },
    onMoveSelectedToFolder: (srcs, dst) => { markArriving(dst); props.onMoveSelectedToFolder(srcs, dst); },
    selectedPaths,
  });

  const virtualRows = useMemo(() => {
    const rows: { key: string; startIndex: number; slice: FolderViewEntry[] }[] = [];
    for (let i = 0; i < ordered.length; i += columnCount) {
      rows.push({ key: `r${i}`, startIndex: i, slice: ordered.slice(i, i + columnCount) });
    }
    return rows;
  }, [columnCount, ordered]);

  const orderKey = useMemo(
    () => `${ordered.map((e) => e.path).join("\u0000")}|${columnCount}`,
    [columnCount, ordered],
  );
  useGridFlip({ containerRef: gridRef, orderKey });

  const observeElementRect = useCallback(
    (instance: Virtualizer<HTMLDivElement, Element>, cb: (rect: { width: number; height: number }) => void) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const emit = (w: number, h: number) => {
        if (w > 0) setContainerWidth((p) => (Math.abs(p - w) >= 1 ? w : p));
        if (w <= 0 && h <= 0) { cb({ width: DEFAULT_W, height: DEFAULT_H }); return; }
        cb({ width: Math.round(w || DEFAULT_W), height: Math.round(h || DEFAULT_H) });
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
    ? Math.ceil(props.totalCount! / columnCount)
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

  useEffect(() => { virtualizer.measure(); }, [virtualizer, rowStride, virtualRowCount]);

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!props.onVisibleRangeChange || virtualItems.length === 0) return;
    if (useSparse) {
      const first = virtualItems[0]!.index * columnCount;
      const last = Math.min(
        props.totalCount! - 1,
        (virtualItems[virtualItems.length - 1]!.index + 1) * columnCount - 1,
      );
      if (last >= first) props.onVisibleRangeChange(first, last);
      return;
    }
    let min = Infinity;
    let max = -1;
    for (const v of virtualItems) {
      const row = virtualRows[v.index];
      if (row) { min = Math.min(min, row.startIndex); max = Math.max(max, row.startIndex + row.slice.length - 1); }
    }
    if (max >= min) props.onVisibleRangeChange(min, max);
  }, [columnCount, props, useSparse, virtualItems, virtualRows]);

  const handleOpenMenu = useCallback((entry: FolderViewEntry, anchor: HTMLElement) => {
    setMenuState({ entry, anchor });
  }, []);

  const orderedPaths = useMemo(() => ordered.map((e) => e.path), [ordered]);
  const cursor = useFolderCursor({
    orderedPaths,
    columnCount,
    containerRef: scrollRef,
    scrollToIndex: (index) => {
      // Cursor indices are dense; the sparse virtualizer is sized to
      // `totalCount`, so map through the sparse window when active.
      const virtualIndex = useSparse
        ? (orderedPaths[index]
            ? sparseIndexForPath(props.sparseItems ?? [], orderedPaths[index]!)
            : -1)
        : index;
      if (virtualIndex < 0) return;
      virtualizer.scrollToIndex(Math.floor(virtualIndex / columnCount), { align: "auto" });
    },
    onActivate: (path) => {
      const entry = itemsByPath.get(path);
      if (entry) props.onOpenEntry(entry);
    },
    onExtendSelection: props.onExtendSelection,
    onOpenMenu: (path, anchor) => {
      const entry = itemsByPath.get(path);
      if (entry) handleOpenMenu(entry, anchor);
    },
  });

  const handleCreateNote = useCallback(
    (targetFolder: string) => { void createUntitledNoteInFolder(targetFolder, services, onRefresh); },
    [onRefresh, services],
  );

  const activePath = (dragState ?? settlingDrag)?.sourcePath ?? null;
  const dragged = activePath ? itemsByPath.get(activePath) : undefined;
  const ghostLabel = dragged ? dragged.name : "";
  const dropLabel = `Drop files into ${folderPath ? basename(folderPath) : "Vault"}`;

  if (entries.length === 0) {
    return (
      <div className="relative h-full w-full" {...externalDrop.handlers}>
        <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>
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
          <div ref={gridRef} className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const startIndex = virtualRow.index * columnCount;
              const slots: Array<FolderViewEntry | undefined> | null = useSparse
                ? Array.from(
                    {
                      length: Math.min(
                        columnCount,
                        Math.max(0, props.totalCount! - startIndex),
                      ),
                    },
                    (_, col) => props.sparseItems?.[startIndex + col],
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
                      dragState !== null && Boolean(entry.is_folder) && dragState.dropTargetPath === entry.path;
                    return (
                      <div
                        key={entry.path}
                        role="gridcell"
                        tabIndex={-1}
                        aria-selected={isSelected}
                        data-grid-card-key={entry.path}
                        data-dragging-card={isDragged ? "true" : undefined}
                        data-selected={isSelected ? "true" : undefined}
                        onPointerDown={(event) => handleCardPointerDown(entry, event)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          const anchor = resolveEntryMenuAnchor(event.currentTarget);
                          setTimeout(() => setMenuState({ entry, anchor }), 0);
                        }}
                        className={cn(
                          "relative h-full w-full",
                          isDragged && "rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)]/45",
                          isSelected &&
                            "rounded-[var(--sat-radius-xl)] ring-1 ring-[color-mix(in_srgb,var(--sat-accent-primary)_55%,transparent)]",
                        )}
                        style={{ aspectRatio: "5 / 6" }}
                      >
                        <div className={cn("h-full w-full", isDragged && "pointer-events-none opacity-0")}>
                          {entry.is_folder ? (
                            <FolderCard
                              entry={entry}
                              cardWidth={cardWidth}
                              onOpen={(_path, event) => props.onOpenEntry(entry, event)}
                              onOpenMenu={handleOpenMenu}
                              onRefresh={onRefresh}
                              onCreateNoteInFolder={handleCreateNote}
                              isDropTarget={isDropTarget}
                              isArriving={arrivingPath === entry.path}
                              tabIndex={cursor.tabIndexFor(entry.path, itemIndex)}
                            />
                          ) : (
                            <FolderNoteCard
                              entry={entry}
                              cardWidth={cardWidth}
                              onOpen={(_path, event) => props.onOpenEntry(entry, event)}
                              onOpenMenu={handleOpenMenu}
                              tabIndex={cursor.tabIndexFor(entry.path, itemIndex)}
                            />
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
      <GridDragOverlay dragState={dragState} settlingDrag={settlingDrag} label={ghostLabel} onSettleComplete={clearSettlingDrag} />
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
}
