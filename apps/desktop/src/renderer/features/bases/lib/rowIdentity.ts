import type { BaseRow } from "../types";
import { formatCell } from "./formatCell";

export { resolveEditRowKeys } from "./resolveEditRowKeys";
export type { ResolveEditRowKeysArgs } from "./resolveEditRowKeys";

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

/** Task line embedded in a `path#line` row id, when the row carries one. */
export function lineFromRowId(row: Pick<BaseRow, "path" | "row_id">): number | undefined {
  const rowId = row.row_id;
  if (!rowId) return undefined;
  const hash = rowId.lastIndexOf("#");
  if (hash <= 0) return undefined;
  const suffix = rowId.slice(hash + 1);
  const line = Number(suffix);
  return /^\d+$/.test(suffix) && line > 0 && line <= 4294967295 ? line : undefined;
}

/**
 * Display title from the row's identity property (task text for task rows,
 * file name for file rows), falling back to the stamped line description
 * when a view hides the identity column.
 */
export function identityTitle(row: BaseRow, identityProperty: string): string | undefined {
  const fromCell = formatCell(row.cells[identityProperty]);
  if (fromCell) return fromCell;
  return row.line_description || undefined;
}

/** File path for a row key, or the path embedded in the key itself. */
export function pathForRowKey(
  rows: readonly Pick<BaseRow, "path" | "row_id">[],
  key: string,
): string {
  return rows.find((row) => rowKey(row) === key)?.path ?? pathFromRowId(key);
}

/** Resolve next selected row keys and persistent range anchor for Ctrl/Shift clicks. */
export function toggleRowSelection(
  prev: readonly string[],
  anchor: string | null,
  key: string,
  shiftKey: boolean,
  allKeys: readonly string[],
  fallbackAnchor?: string | null,
): { selected: string[]; anchor: string | null } {
  if (shiftKey) {
    const resolvedAnchor =
      anchor ?? fallbackAnchor ?? prev[prev.length - 1] ?? null;
    if (resolvedAnchor) {
      const a = allKeys.indexOf(resolvedAnchor);
      const b = allKeys.indexOf(key);
      if (a >= 0 && b >= 0) {
        return {
          selected: allKeys.slice(Math.min(a, b), Math.max(a, b) + 1),
          anchor: resolvedAnchor,
        };
      }
    }
  }
  if (prev.includes(key)) {
    const selected = prev.filter((item) => item !== key);
    return {
      selected,
      anchor: anchor === key ? (selected[selected.length - 1] ?? null) : anchor,
    };
  }
  return { selected: [...prev, key], anchor: key };
}
