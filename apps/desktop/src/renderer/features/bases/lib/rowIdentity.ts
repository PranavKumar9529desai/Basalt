import type { BaseRow } from "../types";

/** Stable identity for a base row: producer row_id, path for file rows. */
export function rowKey(row: Pick<BaseRow, "path" | "row_id">): string {
  return row.row_id ?? row.path;
}

/** File path for a row key, or the key itself when no row matches. */
export function pathForRowKey(
  rows: readonly Pick<BaseRow, "path" | "row_id">[],
  key: string,
): string {
  return rows.find((row) => rowKey(row) === key)?.path ?? key;
}
