/** Shared row drag payload and group-drop helpers for Bases boards and cards. */
import { pathFromRowId, rowKey } from "./rowIdentity";
import { formatCell } from "./formatCell";
import type { BaseCellValue, BaseGroup, BaseRow } from "../types";
import type { PropertyEdit } from "./propertyEditorController";

export const ROW_PATH_DRAG_TYPE = "text/basalt-row-path";

export type GroupDropHandler = (
  rowId: string,
  groupValue: BaseCellValue | null,
) => void;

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

export function startRowDrag(event: DragEvent, row: BaseRow): void {
  event.dataTransfer?.setData(ROW_PATH_DRAG_TYPE, rowKey(row));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}
