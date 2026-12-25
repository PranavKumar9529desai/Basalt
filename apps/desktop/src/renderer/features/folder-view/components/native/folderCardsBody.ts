import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
} from "@tanstack/virtual-core";
import { basename, DisposableStore, RunOnceScheduler } from "@workspace/utils";
import { createContainerRectObserver } from "./folderGridObserve";
import {
  createCardCell,
  destroyCardCell,
  syncCardCell,
  type MountedCardCell,
} from "./folderCardsCell";
import {
  mountExternalDropOverlay,
  createGridDragOverlay,
} from "./folderOverlays";
import {
  type FolderBodyHandle,
  type FolderBodyOptions,
} from "./folderBodyTypes";
import { isAppendOnlyOrder } from "../../lib/folderKeyNav";
import { computeCardGridLayout } from "../../lib/gridLayout";
import { createVirtualFolderCursor } from "../../lib/folderCursor";
import { createGridFlip } from "../../lib/gridFlip";
import { createGridCardDrag } from "../../lib/gridCardDrag";
import { createExternalFileDrop } from "../../lib/externalFileDrop";
import type { FolderViewEntry } from "../../types";

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;

/** Native virtualized card-grid body over the folder sparse index space. */
export function mountFolderCardsBody(
  container: HTMLElement,
  options: FolderBodyOptions,
): FolderBodyHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let containerWidth = DEFAULT_WIDTH;
  let layout = computeCardGridLayout(containerWidth);
  let layoutDirty = true;

  let currentEntries: readonly FolderViewEntry[] = options.data.items.get();
  let currentOrdered: FolderViewEntry[] = [...currentEntries];
  let currentSparse = false;
  let currentEffectiveTotal = options.data.totalCount.get();
  let currentItemsByPath = new Map<string, FolderViewEntry>();
  let currentDenseIndexByPath = new Map<string, number>();
  let arrivingPath: string | null = null;

  const root = document.createElement("div");
  root.className = "relative h-full w-full";
  const scrollEl = document.createElement("div");
  scrollEl.setAttribute("role", "grid");
  scrollEl.tabIndex = -1;
  scrollEl.setAttribute("aria-label", "Folder contents");
  scrollEl.className = "h-full w-full overflow-auto";
  const gridEl = document.createElement("div");
  gridEl.className = "relative w-full";
  scrollEl.appendChild(gridEl);
  const emptyEl = document.createElement("div");
  emptyEl.className = "p-4 sat-type-compact text-[var(--sat-text-muted)]";
  emptyEl.textContent = "No results.";
  root.append(scrollEl, emptyEl);
  container.appendChild(root);

  const currentFolderPath = (): string =>
    options.data.result.peek()?.folder_path ?? options.folderPath;
  const dropLabel = () =>
    `Drop files into ${basename(currentFolderPath()) || "Vault"}`;
  const externalOverlay = mountExternalDropOverlay(dropLabel());
  const externalDrop = createExternalFileDrop({
    folderPath: currentFolderPath(),
    refresh: options.onRefresh,
    onError: (message) => options.onNotice(message),
    services: options.services,
  });
  externalDrop.attach(root);

  const updateExternalOverlay = () => {
    if (externalDrop.isDragOver.get()) {
      if (!externalOverlay.element.isConnected) {
        root.appendChild(externalOverlay.element);
      }
    } else {
      externalOverlay.element.remove();
    }
  };
  disposables.add(externalDrop.isDragOver.subscribe(updateExternalOverlay));

  const arrivingScheduler = new RunOnceScheduler(() => {
    arrivingPath = null;
    scheduleRender();
  }, 300);
  disposables.add(() => arrivingScheduler.dispose());

  const cellCallbacks = {
    onOpen: (path: string, event?: MouseEvent) => {
      let index: number | undefined;
      const target = event?.target instanceof Element ? event.target : null;
      const slotEl = target?.closest<HTMLElement>("[data-virtual-index]");
      if (slotEl) {
        const parsed = Number.parseInt(
          slotEl.dataset.virtualIndex ?? "",
          10,
        );
        if (Number.isFinite(parsed)) index = parsed;
      }
      if (index === undefined) {
        const dense = currentDenseIndexByPath.get(path);
        if (dense !== undefined) index = dense;
        else if (currentSparse) {
          const found = options.data.indexForPath(path);
          if (found >= 0) index = found;
        }
      }
      const entry =
        (index !== undefined
          ? options.data.getEntryAt(index)
          : undefined) ??
        currentItemsByPath.get(path) ??
        currentEntries.find((candidate) => candidate.path === path);
      if (entry) options.onOpenEntry(entry, event, index);
    },
    onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => {
      options.onOpenMenu(entry, anchor);
    },
    onRefresh: options.onRefresh,
    onCreateNoteInFolder: (folderPath: string) =>
      options.onCreateNoteInFolder(folderPath),
    thumbnailRuntime: options.thumbnailRuntime,
    services: options.services,
    onPointerDown: (entry: FolderViewEntry, event: PointerEvent) => {
      drag.handleCardPointerDown(entry, event);
    },
  };

  let drag = createGridCardDrag<FolderViewEntry>({
    getItems: () => currentEntries,
    getSelectedPaths: () => options.selection.selectedPaths.get(),
    getGridContainer: () => gridEl,
    getScrollContainer: () => scrollEl,
    getVirtualLayout: () => ({
      columnCount: layout.columnCount,
      itemWidth: layout.cardWidth,
      itemHeight: layout.cardHeight,
      gap: layout.gridGap,
      paddingInline: layout.gridPadding,
      paddingTop: layout.gridPadding,
      getOrigin: () => {
        const rect = scrollEl.getBoundingClientRect();
        return { left: rect.left, top: rect.top, scrollTop: scrollEl.scrollTop };
      },
    }),
    getFallbackWidth: () => layout.cardWidth,
    getFallbackHeight: () => layout.cardHeight,
    getAllowReorder: () => !currentSparse,
    getOnReorder: () =>
      currentSparse
        ? undefined
        : (orderedPaths) => options.onReorder(orderedPaths),
    getOnMoveToFolder: () => (sourcePath, targetFolderPath) => {
      markArriving(targetFolderPath);
      options.onMoveToFolder(sourcePath, targetFolderPath);
    },
    getOnMoveSelectedToFolder: () => (sourcePaths, targetFolderPath) => {
      markArriving(targetFolderPath);
      options.onMoveSelectedToFolder(sourcePaths, targetFolderPath);
    },
    folderZoneAxis: "both",
  });
  disposables.add(() => drag.destroy());

  const dragOverlay = createGridDragOverlay({
    dragState: drag.dragState,
    settlingDrag: drag.settlingDrag,
    getLabel: () => {
      const sourcePath = drag.dragState.get()?.sourcePath;
      if (!sourcePath) return "";
      const entry = currentEntries.find((item) => item.path === sourcePath);
      return entry?.name || sourcePath;
    },
    onSettleComplete: () => drag.clearSettlingDrag(),
  });
  disposables.add(() => dragOverlay.destroy());

  const flip = createGridFlip(() => gridEl);
  disposables.add(() => flip.destroy());

  const cursor = createVirtualFolderCursor<FolderViewEntry>({
    sparse: () => currentSparse,
    virtualTotal: () => currentEffectiveTotal,
    densePaths: () => currentOrdered.map((entry) => entry.path),
    columnCount: () => layout.columnCount,
    getContainer: () => scrollEl,
    entryAt: (index) => options.data.getEntryAt(index),
    scrollToVirtualIndex: (index) => {
      virtualizer.scrollToIndex(Math.floor(index / layout.columnCount), {
        align: "auto",
      });
    },
    resolveEntry: (path, index) =>
      currentSparse
        ? options.data.getEntryAt(index)
        : currentItemsByPath.get(path) ?? currentEntries.find(
            (entry) => entry.path === path,
          ),
    onActivate: (entry, index) => options.onOpenEntry(entry, undefined, index),
    onExtendSelection: options.onExtendSelection,
    onOpenMenu: (entry, _index, anchor) => options.onOpenMenu(entry, anchor),
    onVisibleRangeChange: options.onVisibleRangeChange,
  });
  disposables.add(() => cursor.destroy());
  disposables.addEventListener(scrollEl, "keydown", cursor.handleKeyDown);
  disposables.addEventListener(scrollEl, "focusin", cursor.handleFocusCapture);

  const mountedCells = new Map<string, MountedCardCell>();
  const mountedRows = new Map<number, HTMLDivElement>();

  const markArriving = (path: string) => {
    arrivingPath = path;
    scheduleRender();
    arrivingScheduler.schedule();
  };

  const getRow = (index: number): HTMLDivElement => {
    let row = mountedRows.get(index);
    if (!row) {
      row = document.createElement("div");
      row.setAttribute("role", "row");
      row.className = "absolute left-0 top-0 grid w-full";
      mountedRows.set(index, row);
      gridEl.appendChild(row);
    }
    return row;
  };

  const destroyCell = (key: string, cell: MountedCardCell) => {
    mountedCells.delete(key);
    destroyCardCell(cell);
  };

  const createCell = (
    key: string,
    kind: MountedCardCell["kind"],
    entry: FolderViewEntry | undefined,
    row: HTMLDivElement,
    itemIndex: number,
  ): MountedCardCell => {
    const cell = createCardCell(key, kind, entry, row, itemIndex, cellCallbacks);
    mountedCells.set(key, cell);
    return cell;
  };

  let virtualizer!: Virtualizer<HTMLDivElement, Element>;
  const ensureCard = (
    cell: MountedCardCell,
    entry: FolderViewEntry,
    itemIndex: number,
  ) => {
    syncCardCell(
      cell,
      entry,
      itemIndex,
      {
        layout,
        selectedPaths: options.selection.selectedPaths.get(),
        dragState: drag.dragState.get(),
        arrivingPath,
        tabIndex: cursor.tabIndexFor(entry.path, itemIndex),
      },
      cellCallbacks,
    );
  };

  const observe = createContainerRectObserver(
    { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
    (width) => {
      if (width > 0 && Math.abs(containerWidth - width) >= 1) {
        containerWidth = width;
        layout = computeCardGridLayout(containerWidth);
        layoutDirty = true;
      }
    },
  );

  virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: 0,
    getScrollElement: () => scrollEl,
    estimateSize: () => layout.rowStride,
    overscan: 2,
    paddingStart: layout.gridPadding,
    paddingEnd: layout.gridPadding,
    initialRect: { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
    observeElementRect: observe,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => scheduleRender(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();
  disposables.add(() => detachVirtualizer());

  let rendering = false;
  let pendingRender = false;
  let lastRangeKey = "";
  let lastFlipSignature = "";
  let previousOrderPaths: string[] = [];

  const renderOnce = () => {
    if (destroyed) return;
    currentEntries = options.data.items.get();
    currentEffectiveTotal = options.data.totalCount.get();
    currentSparse = currentEffectiveTotal > currentEntries.length;
    currentOrdered = currentSparse
      ? [...currentEntries]
      : drag.orderItems(currentEntries);
    currentItemsByPath = new Map(
      currentEntries.map((entry) => [entry.path, entry]),
    );
    currentDenseIndexByPath = new Map(
      currentOrdered.map((entry, index) => [entry.path, index]),
    );

    scrollEl.hidden = currentEffectiveTotal === 0;
    emptyEl.hidden = currentEffectiveTotal !== 0;

    const rowCount = currentSparse
      ? Math.ceil(currentEffectiveTotal / layout.columnCount)
      : Math.ceil(currentOrdered.length / layout.columnCount);
    const optionsCount = (virtualizer.options as { count: number }).count;
    if (layoutDirty || optionsCount !== rowCount) {
      layoutDirty = false;
      virtualizer.setOptions({
        ...virtualizer.options,
        count: rowCount,
        estimateSize: () => layout.rowStride,
        paddingStart: layout.gridPadding,
        paddingEnd: layout.gridPadding,
      });
      virtualizer._willUpdate();
      virtualizer.measure();
    }
    gridEl.style.height = `${virtualizer.getTotalSize()}px`;
    const virtualItems = virtualizer.getVirtualItems();
    const seenCells = new Set<string>();
    const seenRows = new Set<number>();

    for (const virtualRow of virtualItems) {
      seenRows.add(virtualRow.index);
      const row = getRow(virtualRow.index);
      row.style.transform = `translateY(${virtualRow.start}px)`;
      row.style.paddingInline = `${layout.gridPadding}px`;
      row.style.gap = `${layout.gridGap}px`;
      row.style.gridTemplateColumns = `repeat(${layout.columnCount}, minmax(0, 1fr))`;
      const startIndex = virtualRow.index * layout.columnCount;
      const count =
        currentSparse
          ? Math.min(
              layout.columnCount,
              Math.max(0, currentEffectiveTotal - startIndex),
            )
          : Math.min(
              layout.columnCount,
              Math.max(0, currentOrdered.length - startIndex),
            );
      for (let col = 0; col < count; col += 1) {
        const itemIndex = startIndex + col;
        const entry = currentSparse
          ? options.data.getEntryAt(itemIndex)
          : currentOrdered[itemIndex];
        if (!entry) {
          if (!currentSparse) continue;
          const key = `placeholder:${itemIndex}`;
          seenCells.add(key);
          let cell = mountedCells.get(key);
          if (!cell) cell = createCell(key, "placeholder", undefined, row, itemIndex);
          cell.slot.dataset.virtualIndex = String(itemIndex);
          row.appendChild(cell.slot);
          continue;
        }
        const key = `entry:${entry.path}`;
        seenCells.add(key);
        let cell = mountedCells.get(key);
        if (!cell) cell = createCell(key, entry.is_folder ? "folder" : "note", entry, row, itemIndex);
        row.appendChild(cell.slot);
        ensureCard(cell, entry, itemIndex);
      }
    }

    for (const [key, cell] of mountedCells) {
      if (!seenCells.has(key)) destroyCell(key, cell);
    }
    for (const [index, row] of mountedRows) {
      if (!seenRows.has(index)) {
        mountedRows.delete(index);
        row.remove();
      }
    }

    const orderedPaths = currentOrdered.map((entry) => entry.path);
    const orderKey = currentSparse
      ? "sparse"
      : `${orderedPaths.join("\u0000")}|${layout.columnCount}`;
    const appendOnly = isAppendOnlyOrder(previousOrderPaths, orderedPaths);
    const flipSignature = `${orderKey}|${layout.cardWidth}|${layout.columnCount}`;
    if (flipSignature !== lastFlipSignature) {
      lastFlipSignature = flipSignature;
      flip.update(orderKey, currentSparse || appendOnly);
    }
    previousOrderPaths = orderedPaths;

    if (virtualItems.length > 0) {
      let first: number;
      let last: number;
      if (currentSparse) {
        first = virtualItems[0]!.index * layout.columnCount;
        last = Math.min(
          currentEffectiveTotal - 1,
          (virtualItems[virtualItems.length - 1]!.index + 1) *
            layout.columnCount -
            1,
        );
      } else {
        let min = Number.POSITIVE_INFINITY;
        let max = -1;
        for (const item of virtualItems) {
          const start = item.index * layout.columnCount;
          min = Math.min(min, start);
          max = Math.max(
            max,
            Math.min(currentOrdered.length - 1, start + layout.columnCount - 1),
          );
        }
        first = min;
        last = max;
      }
      if (last >= first) {
        const rangeKey = `${first}:${last}`;
        if (rangeKey !== lastRangeKey) {
          lastRangeKey = rangeKey;
          void options.onVisibleRangeChange?.(first, last);
        }
      }
    }
    updateExternalOverlay();
  };

  const render = () => {
    if (destroyed) return;
    if (rendering) {
      pendingRender = true;
      return;
    }
    let iterations = 0;
    do {
      pendingRender = false;
      rendering = true;
      try {
        renderOnce();
      } finally {
        rendering = false;
      }
      iterations += 1;
    } while (pendingRender && iterations < 4 && !destroyed);
  };
  const scheduleRender = () => {
    if (destroyed) return;
    render();
  };

  disposables.add(options.data.result.subscribe(scheduleRender));
  disposables.add(options.selection.selectedPaths.subscribe(scheduleRender));
  disposables.add(drag.dragState.subscribe(scheduleRender));
  disposables.add(drag.settlingDrag.subscribe(scheduleRender));
  disposables.add(drag.overrideOrder.subscribe(scheduleRender));
  disposables.add(cursor.focusedPath.subscribe(scheduleRender));

  render();

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const [key, cell] of mountedCells) {
        destroyCell(key, cell);
      }
      mountedRows.clear();
      externalDrop.destroy();
      externalOverlay.destroy();
      disposables.dispose();
      root.remove();
    },
  };
}
