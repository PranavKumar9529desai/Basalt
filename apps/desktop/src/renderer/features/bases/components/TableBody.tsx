import type { Virtualizer } from "@tanstack/react-virtual";
import { Button } from "@workspace/ui/components/ui/button";
import { formatCell } from "../lib/formatCell";
import type { BaseGroup, BaseRow, BaseResult } from "../types";

export type DisplayItem =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "row"; row: BaseRow; key: string };

export function TableBody({
  items,
  virtualizer,
  columns,
  gridTemplateColumns,
  onRowClick,
  onCellClick,
  selectedIndex,
}: {
  items: DisplayItem[];
  virtualizer: Pick<Virtualizer<HTMLDivElement, Element>, "getVirtualItems" | "getTotalSize">;
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  onRowClick: (row: BaseRow, event?: React.MouseEvent) => void;
  onCellClick: (row: BaseRow, column: BaseResult["columns"][number], event?: React.MouseEvent) => void;
  selectedIndex?: number | null;
}) {
  if (columns.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No columns to display.</div>;
  }
  return (
    <div className="h-full">
      <div
        className="sticky top-0 z-10 grid border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-label text-[var(--sat-text-muted)]"
        style={{ gridTemplateColumns, columnGap: 0 }}
      >
        {columns.map((column) => (
          <div key={column.id} className="truncate px-4 py-2">
            {column.name}
          </div>
        ))}
      </div>
      <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          if (!item) return null;
          const style = {
            height: virtualRow.size,
            transform: `translateY(${virtualRow.start}px)`,
          };
          if (item.kind === "header") {
            return (
              <div
                key={item.key}
                data-base-group={item.group.id}
                className="absolute left-0 top-0 flex w-full items-center gap-2 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-3 sat-type-label text-[var(--sat-text-primary)]"
                style={style}
              >
                <span className="truncate">{item.group.label || "(Empty)"}</span>
                <span className="tabular-nums text-[var(--sat-text-faint)]">{item.group.count}</span>
              </div>
            );
          }
          return (
            <Button
              key={item.key}
              type="button"
              variant="ghost"
              className={`absolute left-0 top-0 grid h-auto w-full justify-start text-left rounded-none border-b border-[var(--sat-layout-border)]/50 p-0 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] ${selectedIndex === virtualRow.index ? "bg-[var(--sat-accent-fill)]/10" : ""}`}
              // Button's variant injects gap-1.5 and px-3; the header grid has
              // neither, so cells would drift right of their own column label.
              style={{ ...style, gridTemplateColumns, columnGap: 0, padding: 0 }}
              onClick={(event) => {
                const cell = (event.target as HTMLElement).closest("[data-cell]");
                const id = cell?.getAttribute("data-cell");
                const column = columns.find((entry) => entry.id === id);
                if (column) onCellClick(item.row, column, event);
                else onRowClick(item.row, event);
              }}
            >
              {columns.map((column) => (
                <div key={column.id} data-cell={column.id} className="truncate px-4 py-1.5">
                  {formatCell(item.row.cells[column.id])}
                </div>
              ))}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

