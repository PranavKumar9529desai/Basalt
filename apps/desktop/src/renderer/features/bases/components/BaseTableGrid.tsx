import { useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { useBaseTableKeyboard } from "../hooks/useBaseTableKeyboard";
import { groupedBaseRows } from "../lib/groupedItems";
import type { BaseResult, BaseRow } from "../types";
import { TableBody } from "./TableBody";

const ROW_HEIGHT = 28;

interface BaseTableGridProps {
  rows: BaseRow[];
  groups: BaseResult["groups"];
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  onCellClick: (
    row: BaseRow,
    column: BaseResult["columns"][number],
    event?: ReactMouseEvent,
  ) => void;
  onRefresh: () => Promise<void>;
}

/** Virtualized table grid with keyboard row navigation and context menu. */
export function BaseTableGrid({
  rows,
  groups,
  columns,
  gridTemplateColumns,
  onRowClick,
  onCellClick,
  onRefresh,
}: BaseTableGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const groupedItems = useMemo(
    () => groupedBaseRows("table", rows, groups),
    [rows, groups],
  );

  const virtualizer = useVirtualizer({
    count: groupedItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const handleKeyDown = useBaseTableKeyboard({
    items: groupedItems,
    selectedIndex: selection,
    onSelectIndex: setSelection,
    onOpenRow: (row) => onRowClick(row),
    scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: "auto" }),
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger className="min-h-0 flex-1">
        <div
          ref={scrollRef}
          tabIndex={0}
          role="grid"
          aria-label="Base results"
          onKeyDown={handleKeyDown}
          className="h-full overflow-auto focus:outline-none"
        >
          <TableBody
            items={groupedItems}
            virtualizer={virtualizer}
            columns={columns}
            gridTemplateColumns={gridTemplateColumns}
            onRowClick={onRowClick}
            onCellClick={onCellClick}
            selectedIndex={selection}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="sat-type-compact">
        <ContextMenuItem
          disabled={selection === null}
          onClick={() => {
            const item = groupedItems[selection ?? -1];
            if (item?.kind === "row") onRowClick(item.row);
          }}
        >
          Open selected note
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void onRefresh()}>
          Refresh results
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
