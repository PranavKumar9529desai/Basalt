import { useMemo } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { formatCell } from "../lib/formatCell";
import { rowKey } from "../lib/rowIdentity";
import type { BaseRow, BaseResult } from "../types";
import { useNoteActions } from "../hooks/useNoteActions";

export function KanbanBody({
  result,
  visibleRows,
  columns,
  onDropToGroup,
}: {
  result: BaseResult | null;
  visibleRows: BaseRow[];
  columns: BaseResult["columns"];
  onDropToGroup?: (rowId: string, groupKey: string) => void;
}) {
  const { openNote } = useNoteActions();
  const byId = useMemo(
    () => new Map(result?.groups.map((group) => [group.id, group]) ?? []),
    [result],
  );
  const buckets = useMemo(() => {
    const out = new Map<string, BaseRow[]>();
    for (const row of visibleRows) {
      const id = row.group ?? "";
      const bucket = out.get(id) ?? [];
      bucket.push(row);
      out.set(id, bucket);
    }
    return out;
  }, [visibleRows]);
  const columnNames = useMemo(() => {
    const ids = [...buckets.keys()];
    return ids.map((id) => ({ id, label: byId.get(id)?.label || "(Empty)" }));
  }, [buckets, byId]);

  return (
    <div className="flex h-full w-full flex-col gap-3 p-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {columnNames.map((column) => (
          <span key={column.id} className="sat-type-label text-[var(--sat-text-primary)]">
            {column.label} ({buckets.get(column.id)?.length ?? 0})
          </span>
        ))}
      </div>
      <div className="flex flex-1 gap-3 overflow-x-auto">
        {columnNames.map((column) => {
          const rows = buckets.get(column.id) ?? [];
          return (
            <div
              key={column.id}
              data-kanban-column={column.id}
              className="flex w-[300px] shrink-0 flex-col gap-2 rounded-lg bg-[var(--sat-surface-3)] p-2"
              onDragOver={onDropToGroup ? (event) => event.preventDefault() : undefined}
              onDrop={
                onDropToGroup
                  ? (event) => {
                      const rowId = event.dataTransfer.getData("text/basalt-row-path");
                      if (rowId) onDropToGroup(rowId, column.id);
                    }
                  : undefined
              }
            >
              {rows.map((row) => (
                <Button
                  key={rowKey(row)}
                  type="button"
                  variant="ghost"
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                  draggable={Boolean(onDropToGroup) && !row.is_folder}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/basalt-row-path", rowKey(row));
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => openNote(row.path)}
                >
                  <span className="truncate sat-type-compact text-[var(--sat-text-primary)]">
                    {formatCell(row.cells[columns[0]?.id ?? ""])}
                  </span>
                </Button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
