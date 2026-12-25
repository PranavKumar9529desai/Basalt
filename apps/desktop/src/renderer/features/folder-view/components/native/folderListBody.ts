import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
} from "@tanstack/virtual-core";
import { createIconSvg } from "@workspace/icons";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import {
  type FolderBodyHandle,
  type FolderBodyOptions,
} from "./folderBodyTypes";
import {
  createGridDragOverlay,
  mountExternalDropOverlay,
} from "./folderOverlays";
import { createExternalFileDrop } from "../../lib/externalFileDrop";
import { createVirtualFolderCursor } from "../../lib/folderCursor";
import { createGridCardDrag } from "../../lib/gridCardDrag";
import {
  createFolderListRow,
  metadataFor,
  type ListRow,
} from "./folderListRow";
import type { FolderViewEntry } from "../../types";

const ROW_HEIGHT = 32;
const LIST_WIDTH = 800;
const LIST_HEIGHT = 400;

/** Native virtualized list body over the folder sparse index space. */
export function mountFolderListBody(
  container: HTMLElement,
  options: FolderBodyOptions,
): FolderBodyHandle {
  const disposables = new DisposableStore();
  let destroyed = false;

  let currentEntries: readonly FolderViewEntry[] = options.data.items.get();
  let currentOrdered: FolderViewEntry[] = [...currentEntries];
  let currentSparse = false;
  let currentEffectiveTotal = options.data.totalCount.get();
  let currentItemsByPath = new Map<string, FolderViewEntry>();
  let currentDenseIndexByPath = new Map<string, number>();

  const root = document.createElement("div");
  root.className = "relative h-full w-full";
  const scrollEl = document.createElement("div");
  scrollEl.className = "h-full overflow-auto";
  const rowsEl = document.createElement("div");
  rowsEl.setAttribute("role", "listbox");
  rowsEl.tabIndex = -1;
  rowsEl.setAttribute("aria-label", "Folder contents");
  rowsEl.className = "relative";
  scrollEl.appendChild(rowsEl);
  const emptyEl = document.createElement("div");
  emptyEl.className = "p-4 sat-type-compact text-[var(--sat-text-muted)]";
  emptyEl.textContent = "No results.";
  root.append(scrollEl, emptyEl);
  container.appendChild(root);

  const externalDrop = createExternalFileDrop({
    folderPath: options.folderPath,
    refresh: options.onRefresh,
    onError: (message) => options.onNotice(message),
    services: options.services,
  });
  externalDrop.attach(scrollEl);
  const overlay = mountExternalDropOverlay("Drop files into this folder");
  const updateOverlay = () => {
    if (externalDrop.isDragOver.get()) {
      if (!overlay.element.isConnected) root.appendChild(overlay.element);
    } else {
      overlay.element.remove();
    }
  };
  disposables.add(externalDrop.isDragOver.subscribe(updateOverlay));

  const resolveOpenIndex = (
    path: string,
    event?: MouseEvent,
  ): number | undefined => {
    const target = event?.target instanceof Element ? event.target : null;
    const indexEl = target?.closest<HTMLElement>("[data-virtual-index]");
    if (indexEl) {
      const parsed = Number.parseInt(indexEl.dataset.virtualIndex ?? "", 10);
      if (Number.isFinite(parsed)) return parsed;
    }
    const dense = currentDenseIndexByPath.get(path);
    if (dense !== undefined) return dense;
    if (currentSparse) {
      const found = options.data.indexForPath(path);
      if (found >= 0) return found;
    }
    return undefined;
  };

  let drag = createGridCardDrag<FolderViewEntry>({
    getItems: () => currentEntries,
    getSelectedPaths: () => options.selection.selectedPaths.get(),
    getGridContainer: () => rowsEl,
    getScrollContainer: () => scrollEl,
    getVirtualLayout: () => ({
      columnCount: 1,
      itemWidth: scrollEl.clientWidth || 100_000,
      itemHeight: ROW_HEIGHT,
      gap: 0,
      paddingInline: 0,
      paddingTop: ROW_HEIGHT,
      getOrigin: () => {
        const rect = scrollEl.getBoundingClientRect();
        return { left: rect.left, top: rect.top, scrollTop: scrollEl.scrollTop };
      },
    }),
    getFallbackWidth: () => scrollEl.clientWidth || 480,
    getFallbackHeight: () => ROW_HEIGHT,
    getAllowReorder: () => !currentSparse,
    getOnReorder: () =>
      currentSparse
        ? undefined
        : (orderedPaths) => options.onReorder(orderedPaths),
    getOnMoveToFolder: () => (sourcePath, targetFolderPath) =>
      options.onMoveToFolder(sourcePath, targetFolderPath),
    getOnMoveSelectedToFolder: () => (sourcePaths, targetFolderPath) =>
      options.onMoveSelectedToFolder(sourcePaths, targetFolderPath),
    folderZoneAxis: "vertical",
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

  const cursor = createVirtualFolderCursor<FolderViewEntry>({
    sparse: () => currentSparse,
    virtualTotal: () => currentEffectiveTotal,
    densePaths: () => currentOrdered.map((entry) => entry.path),
    columnCount: () => 1,
    getContainer: () => scrollEl,
    entryAt: (index) => options.data.getEntryAt(index),
    scrollToVirtualIndex: (index) => {
      virtualizer.scrollToIndex(index, { align: "auto" });
    },
    resolveEntry: (path, index) =>
      currentSparse
        ? options.data.getEntryAt(index)
        : currentItemsByPath.get(path) ??
          currentEntries.find((entry) => entry.path === path),
    onActivate: (entry, index) => options.onOpenEntry(entry, undefined, index),
    onExtendSelection: options.onExtendSelection,
    onOpenMenu: (entry, _index, anchor) => options.onOpenMenu(entry, anchor),
    onVisibleRangeChange: options.onVisibleRangeChange,
  });
  disposables.add(() => cursor.destroy());
  disposables.addEventListener(rowsEl, "keydown", cursor.handleKeyDown);
  disposables.addEventListener(rowsEl, "focusin", cursor.handleFocusCapture);

  const mountedRows = new Map<number, ListRow>();
  let virtualizer!: Virtualizer<HTMLDivElement, Element>;

  const createRow = (itemIndex: number): ListRow =>
    createFolderListRow(itemIndex, {
      resolveOpenIndex: (path, event) => resolveOpenIndex(path, event),
      onOpenEntry: options.onOpenEntry,
      onOpenMenu: options.onOpenMenu,
      onPointerDown: (entry, event) => drag.handleCardPointerDown(entry, event),
    });

  const destroyRow = (index: number, row: ListRow) => {
    mountedRows.delete(index);
    row.store.dispose();
    row.rowEl.remove();
  };

  const observe = (
    instance: Virtualizer<HTMLDivElement, Element>,
    cb: (rect: { width: number; height: number }) => void,
  ) => {
    const el = instance.scrollElement;
    if (!el) return undefined;
    const emit = (width: number, height: number) => {
      if (width <= 0 && height <= 0) {
        cb({ width: LIST_WIDTH, height: LIST_HEIGHT });
        return;
      }
      cb({
        width: Math.round(width || LIST_WIDTH),
        height: Math.round(height || LIST_HEIGHT),
      });
    };
    const rect = el.getBoundingClientRect();
    emit(rect.width || el.clientWidth, rect.height || el.clientHeight);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      emit(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  };

  virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: 0,
    getScrollElement: () => scrollEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: LIST_WIDTH, height: LIST_HEIGHT },
    observeElementRect: observe,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();
  disposables.add(() => detachVirtualizer());

  let rendering = false;
  let pendingRender = false;
  let lastRangeKey = "";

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
    const virtualCount = currentSparse
      ? currentEffectiveTotal
      : currentOrdered.length;
    scrollEl.hidden = currentEffectiveTotal === 0;
    emptyEl.hidden = currentEffectiveTotal !== 0;
    const optionsCount = (virtualizer.options as { count: number }).count;
    if (optionsCount !== virtualCount) {
      virtualizer.setOptions({
        ...virtualizer.options,
        count: virtualCount,
      });
      virtualizer._willUpdate();
      virtualizer.measure();
    }
    rowsEl.style.height = `${virtualizer.getTotalSize()}px`;
    const virtualItems = virtualizer.getVirtualItems();
    const selectedSet = new Set(options.selection.selectedPaths.get());
    const dragState = drag.dragState.get();
    const seen = new Set<number>();
    for (const item of virtualItems) {
      seen.add(item.index);
      const entry = currentSparse
        ? options.data.getEntryAt(item.index)
        : currentOrdered[item.index];
      let row = mountedRows.get(item.index);
      if (!row) {
        row = createRow(item.index);
        mountedRows.set(item.index, row);
        rowsEl.appendChild(row.rowEl);
      }
      row.entry = entry;
      row.index = item.index;
      row.rowEl.style.height = `${item.size}px`;
      row.rowEl.style.transform = `translateY(${item.start}px)`;
      if (!entry) {
        row.rowEl.dataset.rowPath = "";
        delete row.rowEl.dataset.rowKind;
        row.rowEl.setAttribute("aria-label", "Loading item");
        row.rowEl.setAttribute("aria-busy", "true");
        delete row.rowEl.dataset.selected;
        delete row.rowEl.dataset.draggingRow;
        delete row.rowEl.dataset.dropTarget;
        row.rowEl.className =
          "group absolute left-0 top-0 w-full transition-colors";
        row.innerEl.dataset.gridCardKey = "";
        delete row.innerEl.dataset.gridCardKey;
        row.innerEl.className =
          "grid h-full w-full grid-cols-[minmax(0,1fr)_180px_28px] items-center border-b border-[var(--sat-layout-border)]/60";
        continue;
      }
      delete row.rowEl.dataset.loadingItem;
      row.rowEl.removeAttribute("aria-busy");
      row.rowEl.setAttribute("role", "option");
      row.rowEl.dataset.rowPath = entry.path;
      row.rowEl.dataset.rowKind = entry.kind;
      const isSelected = selectedSet.has(entry.path);
      const isDragged = dragState?.sourcePath === entry.path;
      const isDropTarget =
        dragState !== null &&
        entry.is_folder &&
        dragState.dropTargetPath === entry.path;
      row.rowEl.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.rowEl.dataset.selected = isSelected ? "true" : undefined;
      if (!isSelected) delete row.rowEl.dataset.selected;
      if (isDragged) row.rowEl.dataset.draggingRow = "true";
      else delete row.rowEl.dataset.draggingRow;
      if (isDropTarget) row.rowEl.dataset.dropTarget = "true";
      else delete row.rowEl.dataset.dropTarget;
      row.rowEl.className = cn(
        "group absolute left-0 top-0 w-full transition-colors",
        isDragged && "opacity-25",
      );
      row.innerEl.dataset.gridCardKey = entry.path;
      row.innerEl.dataset.virtualIndex = String(item.index);
      row.innerEl.className = cn(
        "grid h-full w-full grid-cols-[minmax(0,1fr)_180px_28px] items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70",
        (isSelected || isDropTarget) &&
          "bg-[var(--sat-table-selection)] ring-1 ring-inset ring-[var(--sat-table-focus-ring)]",
      );
      const iconName = entry.is_folder
        ? "folder"
        : entry.kind === "asset"
          ? "paperclip"
          : "file-text";
      const icon = createIconSvg(iconName, { size: 14 });
      row.iconWrap.replaceChildren(...(icon ? [icon] : []));
      row.labelEl.textContent = entry.name;
      row.metaEl.textContent = metadataFor(entry);
      row.surfaceBtn.update({
        ariaLabel: undefined,
        attributes: {
          "data-card-surface": "true",
          tabIndex: cursor.tabIndexFor(entry.path, item.index),
          "aria-pressed": isSelected ? "true" : "false",
        },
      });
      row.menuBtn.update({ ariaLabel: `Actions for ${entry.name}` });
    }
    for (const [index, row] of mountedRows) {
      if (!seen.has(index)) destroyRow(index, row);
    }
    if (virtualItems.length > 0) {
      const first = virtualItems[0]!.index;
      const last = virtualItems[virtualItems.length - 1]!.index;
      const rangeKey = `${first}:${last}`;
      if (rangeKey !== lastRangeKey) {
        lastRangeKey = rangeKey;
        void options.onVisibleRangeChange?.(first, last);
      }
    }
    updateOverlay();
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

  disposables.add(options.data.result.subscribe(render));
  disposables.add(options.selection.selectedPaths.subscribe(render));
  disposables.add(drag.dragState.subscribe(render));
  disposables.add(drag.settlingDrag.subscribe(render));
  disposables.add(drag.overrideOrder.subscribe(render));
  disposables.add(cursor.focusedPath.subscribe(render));

  render();

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const [index, row] of mountedRows) {
        destroyRow(index, row);
      }
      externalDrop.destroy();
      overlay.destroy();
      disposables.dispose();
      root.remove();
    },
  };
}
