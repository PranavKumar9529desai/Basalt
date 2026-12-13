/* eslint-disable jsx-a11y/prefer-tag-over-role -- virtualized grid rows/cells are CSS-positioned divs; native table elements cannot host the drag surface */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import type { LeafMode } from "@workspace/utils";
import { useNoteActions } from "../hooks/useNoteActions";
import { buildCardVirtualRows } from "../lib/formatCell";
import { rowKey } from "../lib/rowIdentity";
import type { BaseCellValue, BaseGroup, BaseResult, BaseRow } from "../types";
import { groupDropProps, groupDropValue, startRowDrag } from "./KanbanBody";
import { NoteCard, type NoteCardEditor } from "./NoteCard";

const DEFAULT_VIEWPORT_WIDTH = 800;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const GROUP_HEADER_HEIGHT = 32;
const EMPTY_GROUPS: BaseGroup[] = [];
const DEFAULT_CARD_WIDTH = 240;
const GRID_GAP = 20;
const GRID_PADDING = 16;

interface CardGridLayout {
  columnCount: number;
  cardWidth: number;
  cardHeight: number;
  rowStride: number;
  gridGap: number;
  gridPadding: number;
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
    cardWidth,
    cardHeight,
    rowStride: cardHeight + GRID_GAP,
    gridGap: GRID_GAP,
    gridPadding: GRID_PADDING,
  };
}

export interface CardsBodyProps {
  rows: BaseRow[];
  groups?: BaseGroup[];
  columns: BaseResult["columns"];
  identityProperty?: string;
  cardSize?: number;
  imageProperty?: string;
  imageAspectRatio: number;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  editor?: NoteCardEditor;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  onOpenPath?: (path: string, eventOrMode?: ReactMouseEvent | LeafMode) => void;
  onOpenRow?: (row: BaseRow, event?: ReactMouseEvent) => void;
}

export function CardsBody({
  rows,
  groups = EMPTY_GROUPS,
  columns,
  identityProperty,
  cardSize,
  imageProperty,
  imageAspectRatio,
  onDropToGroup,
  editor,
  onVisibleRangeChange,
  onOpenPath,
  onOpenRow,
}: CardsBodyProps) {
  const { openNote: fallbackOpenNote } = useNoteActions();
  const openPath = onOpenPath ?? fallbackOpenNote;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_VIEWPORT_WIDTH);

  const { columnCount, rowStride, gridGap, gridPadding } = computeCardGridLayout(
    containerWidth,
    cardSize,
  );

  const cardVirtualRows = useMemo(
    () => buildCardVirtualRows(rows, groups, columnCount),
    [columnCount, groups, rows],
  );

  const rowCount = cardVirtualRows.length;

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

  if (rows.length === 0) {
    return (
      <div className="h-full w-full p-4 sat-type-compact text-[var(--sat-text-muted)]">
        No results.
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <div
        ref={scrollRef}
        role="grid"
        tabIndex={-1}
        aria-label="Base contents"
        className="h-full w-full overflow-auto"
      >
        <div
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
                  {...(onDropToGroup
                    ? groupDropProps(groupDropValue(vItem.group), onDropToGroup)
                    : {})}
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
                  return (
                    // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized grid cell holds a card button; native <td> cannot carry the drag surface
                    <div
                      key={rowKey(row)}
                      role="gridcell"
                      tabIndex={-1}
                      data-grid-card-key={rowKey(row)}
                      draggable={Boolean(onDropToGroup)}
                      onDragStart={(event) => {
                        if (!onDropToGroup) return;
                        startRowDrag(event, row);
                      }}
                      className="relative h-full w-full"
                      style={{ aspectRatio: "5 / 6" }}
                    >
                      <NoteCard
                        row={row}
                        columns={columns}
                        identityProperty={identityProperty}
                        imageProperty={effectiveImageProperty}
                        onOpen={(_path, event) =>
                          onOpenRow
                            ? onOpenRow(row, event)
                            : openPath(row.path, event)
                        }
                        editor={editor}
                        tabIndex={itemIndex === 0 ? 0 : -1}
                      />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
