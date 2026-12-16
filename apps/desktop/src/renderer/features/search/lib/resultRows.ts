import type { FileMatch, LineMatch } from "../types";

/** One selectable search hit. `gi` is the global match index the store's
 * `searchSelectedIndex` points at. */
export interface MatchRow {
  file: FileMatch;
  match: LineMatch;
  gi: number;
}

function rowKey(path: string, lineNumber: number): string {
  return `${path}\u0000${lineNumber}`;
}

/**
 * Rows for the modal list — one per unique `(path, line)`, in result order.
 *
 * The index can emit the same line more than once (same path, same line
 * number, different snippet window). Rendering both duplicates the React key
 * and desynchronises the selection from the match count, so the flat model and
 * the count are derived here, together, from the deduplicated sequence.
 */
export function flattenMatchRows(results: FileMatch[]): MatchRow[] {
  const rows: MatchRow[] = [];
  const seen = new Set<string>();

  for (const file of results) {
    // A tag/property-only hit has no body line; give it one synthetic row so
    // the file is selectable and the preview can load (line 0 = no line).
    if (file.matches.length === 0) {
      rows.push({
        file,
        match: {
          lineNumber: 0,
          text: "",
          highlights: [],
          contextBefore: [],
          contextAfter: [],
        },
        gi: rows.length,
      });
      continue;
    }
    for (const match of file.matches) {
      const key = rowKey(file.path, match.lineNumber);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ file, match, gi: rows.length });
    }
  }

  return rows;
}

/** Number of selectable rows — the store's selection bound. */
export function countMatchRows(results: FileMatch[]): number {
  return flattenMatchRows(results).length;
}

/** A dock search list row: one file header, then its match rows. */
export type DockSearchRow =
  | {
      kind: "file-header";
      key: string;
      file: FileMatch;
      collapsed: boolean;
    }
  | {
      kind: "match";
      key: string;
      file: FileMatch;
      match: LineMatch;
      propertyOnly: boolean;
    };

/**
 * Virtual-list rows for the dock's results tree.
 *
 * Headers appear once per distinct path in encounter order; a collapsed file
 * contributes only its header. Matches are the same deduplicated rows the
 * modal uses, so the rendered list and the count agree.
 */
export function buildDockSearchRows(
  sorted: FileMatch[],
  isCollapsed: (path: string) => boolean,
): DockSearchRow[] {
  const rows: DockSearchRow[] = [];
  let currentPath: string | null = null;

  for (const { file, match } of flattenMatchRows(sorted)) {
    if (file.path !== currentPath) {
      currentPath = file.path;
      rows.push({
        kind: "file-header",
        key: `file:${file.path}`,
        file,
        collapsed: isCollapsed(file.path),
      });
    }
    if (isCollapsed(file.path)) continue;
    rows.push({
      kind: "match",
      key: `match:${file.path}:${match.lineNumber}`,
      file,
      match,
      propertyOnly: file.matches.length === 0,
    });
  }

  return rows;
}
