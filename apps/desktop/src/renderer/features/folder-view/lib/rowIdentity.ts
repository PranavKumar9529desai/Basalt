import type { FolderPathRow } from "../types";

/** Identity of a folder-view entry: its vault path (folders have no row id). */
export function rowKey(row: Pick<FolderPathRow, "path">): string {
  return row.path;
}

export function pathForRowKey(
  rows: readonly Pick<FolderPathRow, "path">[],
  key: string,
): string {
  return rows.find((row) => row.path === key)?.path ?? key;
}
