import type { DragEvent as ReactDragEvent } from "react";
import { useCallback, useMemo } from "react";
import type { PropertyEdit } from "../hooks/usePropertyEditor";
import { formatCell } from "../lib/formatCell";
import { pathFromRowId, rowKey } from "../lib/rowIdentity";
import type { BaseCellValue, BaseGroup, BaseRow, BaseResult } from "../types";
import { useNoteActions } from "../hooks/useNoteActions";
import { KanbanColumn } from "./KanbanColumn";

export const ROW_PATH_DRAG_TYPE = "text/basalt-row-path";

export type GroupDropHandler = (rowId: string, groupValue: BaseCellValue | null) => void;

/** Typed key value carried by a group drop. */
export function groupDropValue(group: BaseGroup): BaseCellValue {
  return group.key;
}

export type GroupDropAction =
  | { kind: "apply"; propertyId: string; rowId: string; edit: PropertyEdit }
  | { kind: "move-to-folder"; path: string; folderValue: string }
  | { kind: "notice"; message: string };

/** Resolve a group drop to the typed write it performs for the group's key value. */
export function resolveGroupDrop(
  groupByProp: string | null,
  rowId: string,
  groupValue: BaseCellValue | null,
  editable: boolean,
): GroupDropAction | null {
  if (!groupByProp) return null;
  const path = pathFromRowId(rowId);
  if (groupByProp === "file.folder") {
    return path !== rowId
      ? {
          kind: "notice",
          message:
            "Tasks cannot be moved into a folder from a group drop; move the containing note instead.",
        }
      : {
          kind: "move-to-folder",
          path,
          folderValue: groupValue ? formatCell(groupValue) : "",
        };
  }
  if (!editable) return null;
  const isEmptyGroup =
    !groupValue ||
    groupValue.type === "null" ||
    (groupValue.type === "text" && groupValue.value === "");
  return {
    kind: "apply",
    propertyId: groupByProp,
    rowId,
    edit: isEmptyGroup ? { kind: "clear" } : { kind: "set", value: groupValue },
  };
}

export function startRowDrag(event: ReactDragEvent, row: BaseRow): void {
  event.dataTransfer.setData(ROW_PATH_DRAG_TYPE, rowKey(row));
  event.dataTransfer.effectAllowed = "move";
}

export function groupDropProps(
  groupValue: BaseCellValue | null,
  onDropToGroup: GroupDropHandler,
): { onDragOver: (event: ReactDragEvent) => void; onDrop: (event: ReactDragEvent) => void } {
  return {
    onDragOver: (event) => event.preventDefault(),
    onDrop: (event) => {
      event.preventDefault();
      const rowId = event.dataTransfer.getData(ROW_PATH_DRAG_TYPE);
      if (rowId) onDropToGroup(rowId, groupValue);
    },
  };
}

export function KanbanBody({
  result,
  visibleRows,
  columns,
  onDropToGroup,
}: {
  result: BaseResult | null;
  visibleRows: BaseRow[];
  columns: BaseResult["columns"];
  onDropToGroup?: GroupDropHandler;
}) {
  const { openRow } = useNoteActions();
  const identityProperty = result?.identity_property ?? "file.name";
  const firstColumnId = columns[0]?.id ?? "";
  const handleOpenRow = useCallback((row: BaseRow) => openRow(row), [openRow]);
  const handleDragStart = useCallback(
    (event: ReactDragEvent, row: BaseRow) => startRowDrag(event, row),
    [],
  );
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
          const group = byId.get(column.id);
          return (
            <KanbanColumn
              key={column.id}
              columnId={column.id}
              rows={rows}
              identityProperty={identityProperty}
              firstColumnId={firstColumnId}
              dropProps={
                onDropToGroup
                  ? groupDropProps(
                      group ? groupDropValue(group) : null,
                      onDropToGroup,
                    )
                  : undefined
              }
              onOpenRow={handleOpenRow}
              onDragStart={handleDragStart}
            />
          );
        })}
      </div>
    </div>
  );
}
