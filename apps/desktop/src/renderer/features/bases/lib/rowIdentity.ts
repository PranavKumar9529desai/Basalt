import type { BaseRow } from "../types";

/** Stable identity for a base row: producer row_id, path for file rows. */
export function rowKey(row: Pick<BaseRow, "path" | "row_id">): string {
  return row.row_id ?? row.path;
}
