import type { FileResult } from "../types";

export type SwitcherRow =
  | { kind: "group"; key: string; label: string }
  | { kind: "file"; key: string; result: FileResult; fileIndex: number };

/**
 * Only the empty query has a real Recent section; filtered results stay in one
 * ranked list.
 */
export function buildSwitcherRows(
  results: readonly FileResult[],
  recentPaths: readonly string[],
  query: string,
): SwitcherRow[] {
  if (results.length === 0) return [];

  const fileRows = results.map(
    (result, fileIndex): SwitcherRow => ({
      kind: "file",
      key: `file:${result.path}`,
      result,
      fileIndex,
    }),
  );

  if (query.trim()) {
    return [
      { kind: "group", key: "group:all", label: "All files" },
      ...fileRows,
    ];
  }

  const recent = new Set(recentPaths);
  const recentRows = fileRows.filter(
    (row) => row.kind === "file" && recent.has(row.result.path),
  );
  const otherRows = fileRows.filter(
    (row) => row.kind === "file" && !recent.has(row.result.path),
  );

  const rows: SwitcherRow[] = [];
  if (recentRows.length > 0) {
    rows.push(
      { kind: "group", key: "group:recent", label: "Recent" },
      ...recentRows,
    );
  }
  if (otherRows.length > 0) {
    rows.push(
      { kind: "group", key: "group:all", label: "All files" },
      ...otherRows,
    );
  }
  return rows;
}

export function flatIndexForFile(
  rows: readonly SwitcherRow[],
  fileIndex: number,
): number | undefined {
  const index = rows.findIndex(
    (row) => row.kind === "file" && row.fileIndex === fileIndex,
  );
  return index === -1 ? undefined : index;
}
