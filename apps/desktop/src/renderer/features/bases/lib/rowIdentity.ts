import type { BaseRow } from "../types";

/** Stable identity for a base row: producer row_id, path for file rows. */
export function rowKey(row: Pick<BaseRow, "path" | "row_id">): string {
  return row.row_id ?? row.path;
}

/**
 * File path embedded in a row id: strips a trailing `#<line>` task suffix
 * (mirrors Rust `parse_row_id`); bare paths pass through unchanged.
 */
export function pathFromRowId(rowId: string): string {
  const hash = rowId.lastIndexOf("#");
  if (hash > 0) {
    const suffix = rowId.slice(hash + 1);
    const line = Number(suffix);
    if (/^\d+$/.test(suffix) && line > 0 && line <= 4294967295) {
      return rowId.slice(0, hash);
    }
  }
  return rowId;
}

/** File path for a row key, or the path embedded in the key itself. */
export function pathForRowKey(
  rows: readonly Pick<BaseRow, "path" | "row_id">[],
  key: string,
): string {
  return rows.find((row) => rowKey(row) === key)?.path ?? pathFromRowId(key);
}
