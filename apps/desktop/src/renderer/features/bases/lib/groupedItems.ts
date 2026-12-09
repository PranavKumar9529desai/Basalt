import type { BaseGroup, BaseResult, BaseRow } from "../types";
import { rowKey } from "./rowIdentity";

export type GroupedItem =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "row"; row: BaseRow; key: string };

export function groupedBaseRows(
  viewType: string,
  rows: BaseRow[],
  groups: BaseResult["groups"],
): GroupedItem[] {
  if (viewType !== "table") return [];
  if (rows.length === 0 || groups.length === 0) {
    return rows.map((row) => ({ kind: "row", row, key: rowKey(row) }));
  }
  const byId = new Map(groups.map((group) => [group.id, group]));
  const flat: GroupedItem[] = [];
  let lastGroup: string | null | undefined;
  rows.forEach((row, index) => {
    if (index === 0 || row.group !== lastGroup) {
      const id = row.group ?? "";
      const fallback: BaseResult["groups"][number] = {
        id,
        label: id || "(Empty)",
        count: rows.filter((item) => item.group === id).length,
        key: { type: "null" } as BaseResult["groups"][number]["key"],
      };
      flat.push({ kind: "header", group: byId.get(id) ?? fallback, key: `group-${id}` });
      lastGroup = row.group;
    }
    flat.push({ kind: "row", row, key: rowKey(row) });
  });
  return flat;
}
