import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@workspace/ui/components/ui/button";
import { formatCell } from "../lib/formatCell";
import type { BaseRow, BaseResult } from "../types";
import { useNoteActions } from "../hooks/useNoteActions";

const ROW_HEIGHT = 28;

export function ListBody({ rows, columns }: { rows: BaseRow[]; columns: BaseResult["columns"] }) {
  const { openNote } = useNoteActions();
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });
  if (rows.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>;
  }
  const id = columns[0]?.id ?? "file.name";
  return (
    <div ref={parentRef} className="h-full overflow-auto">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-3 py-1.5 sat-type-label text-[var(--sat-text-muted)]">
        <span aria-hidden>ⓘ</span>
        {columns[0]?.name ?? "file name"}
      </div>
      <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              className="absolute left-0 top-0 flex w-full items-center border-b border-[var(--sat-layout-border)]/60 px-3"
              style={{ height: item.size, transform: `translateY(${item.start}px)` }}
            >
              <Button
                type="button"
                variant="ghost"
                className="h-auto justify-start p-0 sat-type-compact text-[var(--sat-text-primary)] underline"
                onClick={() => openNote(row.path)}
              >
                {formatCell(row.cells[id]) || row.path}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
