import type { FileResult } from "../types";

/** One visible result row. The list is flat — no section header rows. */
export interface SwitcherRow {
  key: string;
  result: FileResult;
  fileIndex: number;
}

/**
 * Recent files are already ordered first by the caller's MRU pass, so this is
 * just a stable-keyed projection for the virtualizer.
 */
export function buildSwitcherRows(results: readonly FileResult[]): SwitcherRow[] {
  return results.map((result, fileIndex) => ({
    key: `file:${result.path}`,
    result,
    fileIndex,
  }));
}
