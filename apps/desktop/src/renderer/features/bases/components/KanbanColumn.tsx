import {
  memo,
  useEffect,
  useRef,
  type DragEvent as ReactDragEvent,
} from "react";
import {
  observeElementRect,
  useVirtualizer,
  type Rect,
} from "@tanstack/react-virtual";
import { stemOf } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { formatCell } from "../lib/formatCell";
import { identityTitle, rowKey } from "../lib/rowIdentity";
import type { BaseRow } from "../types";

const ROW_HEIGHT = 46;
const INITIAL_RECT: Rect = { width: 300, height: 600 };

/** Keep the initial viewport until the column is actually laid out: a
 *  zero-size measurement (hidden column, jsdom) would otherwise collapse
 *  the window to nothing. */
const observeLaidOutRect: typeof observeElementRect = (instance, callback) =>
  observeElementRect(instance, (rect) => {
    if (rect.width > 0 && rect.height > 0) callback(rect);
  });

interface KanbanBaseRowCardProps {
  row: BaseRow;
  identityProperty: string;
  firstColumnId: string;
  draggable: boolean;
  onOpenRow: (row: BaseRow) => void;
  onDragStart: (event: ReactDragEvent, row: BaseRow) => void;
}

/** One virtualized kanban row: the board's card button markup, unchanged
 *  except for `w-full` so it fills the column. */
const KanbanBaseRowCard = memo(function KanbanBaseRowCard({
  row,
  identityProperty,
  firstColumnId,
  draggable,
  onOpenRow,
  onDragStart,
}: KanbanBaseRowCardProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left"
      draggable={draggable}
      onDragStart={(event) => onDragStart(event, row)}
      onClick={() => onOpenRow(row)}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate sat-type-compact text-[var(--sat-text-primary)]">
          {identityTitle(row, identityProperty) ??
            formatCell(row.cells[firstColumnId])}
        </span>
        {identityProperty !== "file.name" && (
          <span className="block truncate sat-type-micro text-[var(--sat-text-muted)]">
            {stemOf(row.path)}
          </span>
        )}
      </span>
    </Button>
  );
});

export interface KanbanColumnProps {
  rows: readonly (BaseRow | undefined)[];
  /** Flat index space offset of `rows[0]` in sparse mode. */
  flatStart?: number;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  columnId: string;
  identityProperty: string;
  firstColumnId: string;
  dropProps?: {
    onDragOver: (event: ReactDragEvent) => void;
    onDrop: (event: ReactDragEvent) => void;
  };
  onOpenRow: (row: BaseRow) => void;
  onDragStart: (event: ReactDragEvent, row: BaseRow) => void;
}

/** One kanban group column with its own virtualized scroll container. */
export function KanbanColumn({
  rows,
  flatStart = 0,
  onVisibleRangeChange,
  columnId,
  identityProperty,
  firstColumnId,
  dropProps,
  onOpenRow,
  onDragStart,
}: KanbanColumnProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: INITIAL_RECT,
    observeElementRect: observeLaidOutRect,
  });

  const virtualItems = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!onVisibleRangeChange || virtualItems.length === 0) return;
    const first = flatStart + virtualItems[0]!.index;
    const last = flatStart + virtualItems[virtualItems.length - 1]!.index;
    onVisibleRangeChange(first, last);
  }, [flatStart, onVisibleRangeChange, virtualItems]);

  return (
    <div
      data-kanban-column={columnId}
      className="flex min-h-0 w-[300px] shrink-0 flex-col gap-2 rounded-lg bg-[var(--sat-surface-3)] p-2"
      {...dropProps}
    >
      <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
        <div
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index];
            if (!row) {
              return (
                <div
                  key={`placeholder-${flatStart + virtualRow.index}`}
                  aria-busy="true"
                  data-kanban-row-placeholder={flatStart + virtualRow.index}
                  className="absolute w-full pb-2"
                  style={{
                    top: 0,
                    left: 0,
                    transform: `translateY(${virtualRow.start}px)`,
                    height: virtualRow.size,
                  }}
                />
              );
            }
            return (
              <div
                key={rowKey(row)}
                className="absolute w-full pb-2"
                style={{
                  top: 0,
                  left: 0,
                  transform: `translateY(${virtualRow.start}px)`,
                  height: virtualRow.size,
                }}
              >
                <KanbanBaseRowCard
                  row={row}
                  identityProperty={identityProperty}
                  firstColumnId={firstColumnId}
                  draggable={Boolean(dropProps) && !row.is_folder}
                  onOpenRow={onOpenRow}
                  onDragStart={onDragStart}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
