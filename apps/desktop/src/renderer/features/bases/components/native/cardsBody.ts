/**
 * Native Bases Cards layout (ADR-0151): responsive virtualized card grid
 * over `@tanstack/virtual-core`, grouped section headers with drag-to-group
 * drops, sparse flat-total sizing, and note-card reuse across updates.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
} from "@tanstack/virtual-core";
import { DisposableStore } from "@workspace/utils/pure";
import {
  buildCardVirtualRows,
  formatCell,
  type CardVirtualRow,
} from "../../lib/formatCell";
import { openBasesNote } from "../../lib/noteActions";
import { rowKey } from "../../lib/rowIdentity";
import { groupDropValue, type GroupDropHandler } from "../../lib/rowDrag";
import {
  groupSegments,
  segmentsFromLoadedRows,
  type GroupSegment,
} from "../../lib/sparseIndexSpace";
import type { BaseGroup, BaseRow, BaseResult } from "../../types";
import { mountNoteCard, type NativeNoteCardHandle, type NoteCardEditor } from "./noteCard";
import { createPointerDragController } from "./pointerDrag";
import { attachRowDragPointer } from "./rowDragPointer";

const DEFAULT_VIEWPORT_WIDTH = 800;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const GROUP_HEADER_HEIGHT = 32;
const DEFAULT_CARD_WIDTH = 240;
const GRID_GAP = 20;
const GRID_PADDING = 16;

interface CardGridLayout {
  columnCount: number;
  rowStride: number;
  gridGap: number;
  gridPadding: number;
}

interface SparseCardSlot {
  flatIndex: number;
  row: BaseRow | undefined;
}

type SparseCardVisualRow =
  | { kind: "header"; group: NonNullable<GroupSegment["group"]>; key: string }
  | { kind: "cards"; slots: SparseCardSlot[]; key: string };

export interface NativeCardsBodyInput {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups?: BaseGroup[];
  columns: BaseResult["columns"];
  identityProperty?: string;
  cardSize?: number;
  imageProperty?: string;
  imageAspectRatio: number;
  onDropToGroup?: GroupDropHandler;
  editor?: NoteCardEditor;
  portalContainer?: HTMLElement;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  onOpenPath?: (path: string, event?: MouseEvent) => void;
  onOpenRow?: (row: BaseRow, event?: MouseEvent) => void;
}

export interface NativeCardsBodyHandle {
  readonly element: HTMLElement;
  update(next: NativeCardsBodyInput): void;
  destroy(): void;
}

function segmentCardRowCount(segment: GroupSegment, columnCount: number): number {
  return segment.count === 0 ? 0 : Math.ceil(segment.count / columnCount);
}

function sparseCardVisualCount(
  segments: readonly GroupSegment[],
  columnCount: number,
): number {
  let total = 0;
  for (const segment of segments) {
    total += (segment.group ? 1 : 0) + segmentCardRowCount(segment, columnCount);
  }
  return total;
}

function locateSparseCardVisualRow(
  visualIndex: number,
  segments: readonly GroupSegment[],
  columnCount: number,
): { segment: GroupSegment; header: boolean; chunkStart: number } | undefined {
  if (visualIndex < 0) return undefined;
  let offset = visualIndex;
  for (const segment of segments) {
    const headerSlots = segment.group ? 1 : 0;
    if (offset < headerSlots) return { segment, header: true, chunkStart: 0 };
    offset -= headerSlots;
    const cardRows = segmentCardRowCount(segment, columnCount);
    if (offset < cardRows) {
      return { segment, header: false, chunkStart: offset * columnCount };
    }
    offset -= cardRows;
  }
  return undefined;
}

function sparseCardVisualRowAt(
  visualIndex: number,
  segments: readonly GroupSegment[],
  columnCount: number,
  rowAtFlat: (flatIndex: number) => BaseRow | undefined,
): SparseCardVisualRow | undefined {
  const located = locateSparseCardVisualRow(visualIndex, segments, columnCount);
  if (!located) return undefined;
  const { segment } = located;
  if (located.header) {
    return {
      kind: "header",
      group: segment.group!,
      key: `group-${segment.group!.id}`,
    };
  }
  const slots: SparseCardSlot[] = [];
  for (let i = 0; i < columnCount; i++) {
    const flatIndex = segment.flatStart + located.chunkStart + i;
    if (flatIndex >= segment.flatStart + segment.count) break;
    slots.push({ flatIndex, row: rowAtFlat(flatIndex) });
  }
  const key = segment.group
    ? `group-${segment.group.id}-cards-${located.chunkStart}`
    : `cards-${segment.flatStart + located.chunkStart}`;
  return { kind: "cards", slots, key };
}

function computeCardGridLayout(containerWidth: number, cardSize?: number): CardGridLayout {
  const targetWidth = cardSize && cardSize > 0 ? cardSize : DEFAULT_CARD_WIDTH;
  const innerWidth = Math.max(targetWidth, containerWidth - GRID_PADDING * 2);
  const columnCount = Math.max(
    1,
    Math.floor((innerWidth + GRID_GAP) / (targetWidth + GRID_GAP)),
  );
  const cardWidth = Math.max(
    1,
    (innerWidth - GRID_GAP * (columnCount - 1)) / columnCount,
  );
  const cardHeight = Math.round((cardWidth * 6) / 5);
  return {
    columnCount,
    rowStride: cardHeight + GRID_GAP,
    gridGap: GRID_GAP,
    gridPadding: GRID_PADDING,
  };
}

export function mountCardsBody(
  initial: NativeCardsBodyInput,
): NativeCardsBodyHandle {
  let current: NativeCardsBodyInput = { ...initial };
  let disposed = false;
  let containerWidth = DEFAULT_VIEWPORT_WIDTH;
  let layout = computeCardGridLayout(containerWidth, current.cardSize);
  let segments: GroupSegment[] | null = null;
  let cardVirtualRows: CardVirtualRow[] = [];
  let sparseFlatTotal = 0;
  let rowCount = 0;
  let renderStore = new DisposableStore();
  let virtualizerReady = false;
  const noteCards = new Map<string, NativeNoteCardHandle>();

  const root = document.createElement("div");
  root.className = "relative h-full w-full";
  const empty = document.createElement("div");
  empty.className =
    "h-full w-full p-4 sat-type-compact text-[var(--sat-text-muted)]";
  empty.textContent = "No results.";
  const scrollEl = document.createElement("div");
  scrollEl.setAttribute("role", "grid");
  scrollEl.tabIndex = -1;
  scrollEl.setAttribute("aria-label", "Base contents");
  scrollEl.className = "h-full w-full overflow-auto";
  const scrollStore = new DisposableStore();
  const dragController = createPointerDragController();
  scrollStore.add(() => dragController.destroy());
  scrollStore.addEventListener(scrollEl, "scroll", () => {
    for (const card of noteCards.values()) {
      if (card.isEditing()) card.cancelEdit();
    }
  });
  const innerEl = document.createElement("div");
  innerEl.className = "relative w-full";
  scrollEl.appendChild(innerEl);

  const rowAtFlat = (flatIndex: number): BaseRow | undefined =>
    current.sparseRows?.[flatIndex];

  const recompute = () => {
    const groups = current.groups ?? [];
    layout = computeCardGridLayout(containerWidth, current.cardSize);
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;
    segments =
      sparseMode && current.sparseRows && current.totalCount !== undefined
        ? groupSegments(groups, current.totalCount) ??
          segmentsFromLoadedRows(
            current.sparseRows.filter((row): row is BaseRow => row !== undefined),
            groups,
          )
        : null;
    sparseFlatTotal = segments
      ? segments.reduce((sum, segment) => sum + segment.count, 0)
      : 0;
    cardVirtualRows = buildCardVirtualRows(
      current.rows,
      groups,
      layout.columnCount,
    );
    rowCount =
      sparseMode && segments
        ? sparseCardVisualCount(segments, layout.columnCount)
        : cardVirtualRows.length;
  };
  recompute();

  let virtualizer: Virtualizer<HTMLDivElement, Element> | null = null;
  let render = (): void => {};
  const emitRect = (
    width: number,
    height: number,
    cb: (rect: { width: number; height: number }) => void,
  ) => {
    const nextWidth = width > 0 ? Math.round(width) : 0;
    if (nextWidth > 0 && Math.abs(nextWidth - containerWidth) >= 1) {
      containerWidth = nextWidth;
      recompute();
      if (virtualizerReady && virtualizer) {
        virtualizer.setOptions({
          ...virtualizer.options,
          count: rowCount,
          estimateSize,
        });
        virtualizer._willUpdate();
        virtualizer.measure();
        render();
      }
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
  const estimateSize = (index: number): number => {
    if (segments && current.sparseRows !== undefined && current.totalCount !== undefined) {
      return locateSparseCardVisualRow(index, segments, layout.columnCount)?.header
        ? GROUP_HEADER_HEIGHT
        : layout.rowStride;
    }
    return cardVirtualRows[index]?.kind === "header"
      ? GROUP_HEADER_HEIGHT
      : layout.rowStride;
  };

  virtualizer = new Virtualizer<HTMLDivElement, Element>({
    count: rowCount,
    getScrollElement: () => scrollEl,
    estimateSize,
    overscan: 2,
    paddingStart: layout.gridPadding,
    paddingEnd: layout.gridPadding,
    initialRect: {
      width: DEFAULT_VIEWPORT_WIDTH,
      height: DEFAULT_VIEWPORT_HEIGHT,
    },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      const initial = el.getBoundingClientRect();
      emitRect(
        initial.width || el.clientWidth,
        initial.height || el.clientHeight,
        cb,
      );
      if (typeof ResizeObserver === "undefined") return undefined;
      const observer = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        emitRect(box?.width ?? el.clientWidth, box?.height ?? el.clientHeight, cb);
      });
      observer.observe(el);
      return () => observer.disconnect();
    },
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  });
  const detachVirtualizer = virtualizer._didMount();
  virtualizer._willUpdate();
  virtualizerReady = true;

  const cardInput = (row: BaseRow, flatIndex: number) => ({
    row,
    columns: current.columns,
    identityProperty: current.identityProperty,
    imageProperty:
      current.imageAspectRatio > 0 ? current.imageProperty : undefined,
    onOpen: (_path: string, event?: MouseEvent) =>
      current.onOpenRow
        ? current.onOpenRow(row, event)
        : (current.onOpenPath ?? openBasesNote)(row.path, event),
    editor: current.editor,
    portalContainer: current.portalContainer,
    tabIndex: flatIndex === 0 ? 0 : -1,
  });

  render = () => {
    if (disposed || !virtualizer) return;
    if ((segments ? sparseFlatTotal : current.rows.length) === 0) {
      for (const card of noteCards.values()) card.destroy();
      noteCards.clear();
      root.replaceChildren(empty);
      return;
    }
    if (!scrollEl.isConnected) root.replaceChildren(scrollEl);
    renderStore.dispose();
    renderStore = new DisposableStore();
    innerEl.replaceChildren();
    innerEl.style.height = `${virtualizer.getTotalSize()}px`;
    const items = virtualizer.getVirtualItems();
    const activeCards = new Set<string>();
    let minIdx = Infinity;
    let maxIdx = -1;
    const sparseMode =
      current.sparseRows !== undefined && current.totalCount !== undefined;

    for (const virtualRow of items) {
      const sparseItem =
        sparseMode && segments
          ? sparseCardVisualRowAt(
              virtualRow.index,
              segments,
              layout.columnCount,
              rowAtFlat,
            )
          : undefined;
      const denseItem = sparseItem ? undefined : cardVirtualRows[virtualRow.index];
      const vItem = sparseItem ?? denseItem;
      if (!vItem) continue;
      if (vItem.kind === "header") {
        const header = document.createElement("div");
        header.dataset.baseGroup = vItem.group.id;
        header.dataset.baseDropGroup = vItem.group.id;
        header.className =
          "absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/80 px-4 sat-type-label text-[var(--sat-text-primary)] data-[drop-target=true]:bg-[var(--sat-table-selection)] data-[drop-target=true]:outline data-[drop-target=true]:outline-1 data-[drop-target=true]:outline-[var(--sat-accent-primary)]";
        header.style.height = `${GROUP_HEADER_HEIGHT}px`;
        header.style.transform = `translateY(${virtualRow.start}px)`;
        const label = document.createElement("span");
        label.className = "truncate";
        label.textContent = vItem.group.label || "(Empty)";
        const count = document.createElement("span");
        count.className = "tabular-nums text-[var(--sat-text-faint)]";
        count.textContent = String(vItem.group.count);
        header.append(label, count);
        innerEl.appendChild(header);
        continue;
      }
      const slots: SparseCardSlot[] =
        sparseItem?.kind === "cards"
          ? sparseItem.slots
          : denseItem?.kind === "cards"
            ? denseItem.rows.map((row, columnIndex) => ({
                flatIndex: denseItem.startIndex + columnIndex,
                row,
              }))
            : [];
      const gridRow = document.createElement("div");
      gridRow.setAttribute("role", "row");
      gridRow.className = "absolute left-0 top-0 grid w-full";
      gridRow.style.transform = `translateY(${virtualRow.start}px)`;
      gridRow.style.paddingInline = `${layout.gridPadding}px`;
      gridRow.style.gap = `${layout.gridGap}px`;
      gridRow.style.gridTemplateColumns = `repeat(${layout.columnCount}, minmax(0, 1fr))`;
      for (const { flatIndex, row } of slots) {
        const cell = document.createElement("div");
        cell.setAttribute("role", "gridcell");
        cell.tabIndex = -1;
        cell.className = "relative h-full w-full";
        cell.style.aspectRatio = "5 / 6";
        if (!row) {
          cell.setAttribute("aria-busy", "true");
          cell.setAttribute("aria-label", `Loading row ${flatIndex + 1}`);
          cell.dataset.baseRowPlaceholder = String(flatIndex);
          gridRow.appendChild(cell);
          continue;
        }
        minIdx = Math.min(minIdx, flatIndex);
        maxIdx = Math.max(maxIdx, flatIndex);
        const key = rowKey(row);
        activeCards.add(key);
        cell.dataset.gridCardKey = key;
        renderStore.add(
          attachRowDragPointer(cell, () =>
            current.onDropToGroup
              ? {
                  controller: dragController,
                  root,
                  scrollEl,
                  rowId: key,
                  label: formatCell(row.cells["file.name"]) || row.path,
                  onDropGroup: (groupId) => {
                    const group =
                      segments?.find((segment) => segment.group?.id === groupId)
                        ?.group ??
                      current.groups?.find((entry) => entry.id === groupId);
                    current.onDropToGroup?.(
                      key,
                      group ? groupDropValue(group) : null,
                    );
                  },
                }
              : null,
          ),
        );
        let card = noteCards.get(key);
        const input = cardInput(row, flatIndex);
        if (card) card.update(input);
        else {
          card = mountNoteCard(input);
          noteCards.set(key, card);
        }
        cell.appendChild(card.element);
        gridRow.appendChild(cell);
      }
      innerEl.appendChild(gridRow);
    }
    for (const [key, card] of noteCards) {
      if (activeCards.has(key)) continue;
      noteCards.delete(key);
      card.destroy();
    }
    if (current.onVisibleRangeChange && maxIdx >= minIdx) {
      current.onVisibleRangeChange(minIdx, maxIdx);
    }
  };

  render();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      current = { ...next };
      recompute();
      if (virtualizer) {
        virtualizer.setOptions({
          ...virtualizer.options,
          count: rowCount,
          estimateSize,
        });
        virtualizer._willUpdate();
        virtualizer.measure();
        render();
      }
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      detachVirtualizer();
      scrollStore.dispose();
      dragController.destroy();
      renderStore.dispose();
      for (const card of noteCards.values()) card.destroy();
      noteCards.clear();
      root.remove();
    },
  };
}
