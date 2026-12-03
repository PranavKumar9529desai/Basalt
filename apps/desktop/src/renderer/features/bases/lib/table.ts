import { basename, isBasePath, isMarkdownPath } from "@workspace/utils";
import type { BaseCellValue, BaseResult, BaseRow } from "../types";
import { formatCell } from "./formatCell";

/** Token-AND search over a row's property values, like Obsidian's search. */
export function searchMatches(
  row: BaseResult["rows"][number],
  tokens: string[],
  columns: BaseResult["columns"],
): boolean {
  if (tokens.length === 0) return true;
  const haystack = columns
    .map((column) => formatCell(row.cells[column.id]))
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Group keys are written as plain YAML scalars, matching the typed key value. */
export function groupKeyScalar(value: BaseCellValue): unknown {
  switch (value.type) {
    case "text":
    case "date":
    case "datetime":
      return value.value;
    case "number":
      return value.value;
    case "checkbox":
      return value.value;
    case "null":
      return null;
    default:
      return undefined;
  }
}

/** Compile one simple rule to the canonical Bases expression syntax. */
export function compileFilterRule(property: string, operator: string, value: string): string {
  if (["hasTag", "hasProperty", "inFolder"].includes(operator)) {
    return `file.${operator}("${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}")`;
  }
  const literal = `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  if (operator === "contains") return `contains(${property}, ${literal})`;
  return `${property} ${operator} ${literal}`;
}

/** Columns the cell editor can write back; formulas and `file.name` stay read-only. */
export function isEditableColumn(column: BaseResult["columns"][number]): boolean {
  return column.id !== "file.name" && !column.id.startsWith("formula.");
}

/** Properties only exist on notes — editing an asset would inject a YAML block into a file type that has none. */
export function isEditableNotePath(path: string): boolean {
  return isMarkdownPath(path) && !isBasePath(path);
}

/** Parse edited cell text into a typed `BaseCellValue` matching the column kind. */
export function parseEditedCellValue(
  current: BaseCellValue | undefined,
  columnKind: BaseResult["columns"][number]["kind"],
  text: string,
): BaseCellValue {
  if (current?.type === "checkbox") {
    return { type: "checkbox", value: text === "true" || text === "1" };
  }
  if (current?.type === "number" || columnKind === "number") {
    const parsed = Number.parseFloat(text);
    return Number.isFinite(parsed) ? { type: "number", value: parsed } : { type: "null" };
  }
  return { type: "text", value: text };
}

/** Merge persisted child-name `manual_order` with the current visible rows. */
export function resolveManualPathOrder(
  visibleRows: readonly BaseRow[],
  savedManualOrder?: readonly string[],
): string[] {
  if (!savedManualOrder?.length) {
    return visibleRows.map((row) => row.path);
  }
  const byName = new Map(visibleRows.map((row) => [basename(row.path), row.path]));
  const ordered = savedManualOrder
    .map((name) => byName.get(name))
    .filter((path): path is string => Boolean(path));
  for (const row of visibleRows) {
    if (!ordered.includes(row.path)) {
      ordered.push(row.path);
    }
  }
  return ordered;
}

/** Export the current result as CSV: header row, then one row per result row. */
export function exportCsv(result: BaseResult): void {
  try {
    const quote = (text: string) =>
      text.includes(",") ? `"${text.replace(/"/g, '""')}"` : text;
    const header = result.columns.map((column) => quote(column.name)).join(",");
    const body = result.rows
      .map((row) => result.columns.map((column) => quote(formatCell(row.cells[column.id]))).join(","))
      .join("\n");
    const blob = new Blob([`${header}\n${body}\n`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${result.view}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Export is best-effort; a blocked download is swallowed silently.
  }
}
