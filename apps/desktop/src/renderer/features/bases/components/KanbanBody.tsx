import type { DragEvent as ReactDragEvent } from "react";
import { useMemo } from "react";
import { stemOf } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import type { PropertyEdit } from "../hooks/usePropertyEditor";
import { formatCell, isMutableProperty } from "../lib/formatCell";
import { identityTitle, pathFromRowId, rowKey } from "../lib/rowIdentity";
import type { BaseCellValue, BaseGroup, BaseRow, BaseResult } from "../types";
import { useNoteActions } from "../hooks/useNoteActions";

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
  if (!isMutableProperty(groupByProp)) return null;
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
            <div
              key={column.id}
              data-kanban-column={column.id}
              className="flex w-[300px] shrink-0 flex-col gap-2 rounded-lg bg-[var(--sat-surface-3)] p-2"
              {...(onDropToGroup
                ? groupDropProps(group ? groupDropValue(group) : null, onDropToGroup)
                : {})}
            >
              {rows.map((row) => (
                <Button
                  key={rowKey(row)}
                  type="button"
                  variant="ghost"
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                  draggable={Boolean(onDropToGroup) && !row.is_folder}
                  onDragStart={(event) => startRowDrag(event, row)}
                  onClick={() => openRow(row)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate sat-type-compact text-[var(--sat-text-primary)]">
                      {identityTitle(row, identityProperty) ??
                        formatCell(row.cells[columns[0]?.id ?? ""])}
                    </span>
                    {identityProperty !== "file.name" && (
                      <span className="block truncate sat-type-micro text-[var(--sat-text-muted)]">
                        {stemOf(row.path)}
                      </span>
                    )}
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
