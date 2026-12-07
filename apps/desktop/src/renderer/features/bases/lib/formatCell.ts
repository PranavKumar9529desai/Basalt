import type { BaseCellValue, BaseColumn, BaseGroup, BaseRow } from "../types";

export type PropertyTypeId =
  | "text"
  | "list"
  | "number"
  | "checkbox"
  | "date"
  | "datetime"
  | "link";

/** Display text for a Bases cell. Pure: no host runtime, no React. */
export function formatCell(value: BaseCellValue | undefined): string {
  if (!value) return "";
  switch (value.type) {
    case "text":
      return value.value;
    case "number":
      return Number.isFinite(value.value) ? String(value.value) : "";
    case "date":
    case "datetime":
      return value.value;
    case "checkbox":
      return value.value ? "true" : "false";
    case "link":
      return value.name || value.path;
    case "list":
      return value.items.map(formatCell).join(", ");
    case "duration":
      return value.value == null ? "" : String(value.value);
    case "object":
      return Object.values(value.value).map(formatCell).join(", ");
    case "null":
      return "";
  }
}

/** Whether a property column can be mutated by the Rust base property mutator. */
export function isMutableProperty(propertyId: string): boolean {
  return (
    propertyId === "file.tags" ||
    (!propertyId.startsWith("file.") && !propertyId.startsWith("formula."))
  );
}

/** Resolve the logical `PropertyTypeId` from a cell value and column kind. */
export function resolvePropertyType(
  columnKind: BaseColumn["kind"],
  value?: BaseCellValue,
): PropertyTypeId {
  if (value) {
    switch (value.type) {
      case "list":
        return "list";
      case "number":
        return "number";
      case "checkbox":
        return "checkbox";
      case "date":
        return "date";
      case "datetime":
        return "datetime";
      case "link":
        return "link";
      case "text":
        break;
      default:
        break;
    }
  }
  switch (columnKind) {
    case "list":
      return "list";
    case "number":
      return "number";
    case "bool":
      return "checkbox";
    case "date":
      return "date";
    case "link":
      return "link";
    default:
      return "text";
  }
}

/** Extract displayable string items from a `list` cell value. */
export function listItemsFromCell(value?: BaseCellValue): string[] {
  if (!value) return [];
  if (value.type === "list") {
    return value.items.map(formatCell).filter((item) => item.length > 0);
  }
  const single = formatCell(value);
  return single ? [single] : [];
}

/** Parse raw input text into a `BaseCellValue` matching `propertyType`. */
export function parsePropertyInput(
  propertyType: PropertyTypeId,
  rawText: string,
): BaseCellValue {
  const trimmed = rawText.trim();
  if (trimmed === "" && propertyType !== "checkbox") {
    return propertyType === "list"
      ? { type: "list", items: [] }
      : { type: "null" };
  }
  switch (propertyType) {
    case "number": {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed)
        ? { type: "number", value: parsed }
        : { type: "null" };
    }
    case "checkbox": {
      const lower = trimmed.toLowerCase();
      return {
        type: "checkbox",
        value: lower === "true" || lower === "1" || lower === "yes" || lower === "on",
      };
    }
    case "date":
      return { type: "date", value: trimmed };
    case "datetime":
      return { type: "datetime", value: trimmed };
    case "link": {
      const stripped = trimmed.replace(/^\[\[|\]\]$/g, "").trim();
      const target = stripped.split("|")[0]?.trim() ?? stripped;
      const alias = stripped.split("|")[1]?.trim();
      return { type: "link", name: alias || target, path: target };
    }
    case "list": {
      const items = rawText
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .map((part): BaseCellValue => ({ type: "text", value: part }));
      return { type: "list", items };
    }
    case "text":
      return { type: "text", value: rawText };
  }
}

/** Build CSS `grid-template-columns` honoring per-column widths. */
export function computeGridTemplateColumns(
  columns: readonly BaseColumn[],
  sizes: Record<string, number>,
): string {
  return columns
    .map((column) => {
      const width = sizes[column.id];
      if (typeof width === "number" && Number.isFinite(width) && width >= 60) {
        return `${width}px`;
      }
      return `minmax(${column.kind === "text" ? 180 : 120}px, 1fr)`;
    })
    .join(" ");
}

/** Collect sorted unique tags from visible rows for list/tag autocomplete. */
export function collectTagSuggestions(rows: readonly BaseRow[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const item of listItemsFromCell(row.cells["file.tags"] ?? row.cells.tags)) {
      seen.add(item);
    }
  }
  return Array.from(seen).sort();
}

export type CardVirtualRow =
  | { kind: "header"; group: BaseGroup; key: string }
  | { kind: "cards"; rows: BaseRow[]; startIndex: number; key: string };

/** Build virtualized card rows with optional `groupBy` section headers. */
export function buildCardVirtualRows(
  orderedRows: readonly BaseRow[],
  groups: readonly BaseGroup[],
  columnCount: number,
): CardVirtualRow[] {
  if (groups.length === 0) {
    const result: CardVirtualRow[] = [];
    for (let i = 0; i < orderedRows.length; i += columnCount) {
      result.push({
        kind: "cards",
        rows: orderedRows.slice(i, i + columnCount),
        startIndex: i,
        key: `cards-${i}`,
      });
    }
    return result;
  }
  const result: CardVirtualRow[] = [];
  const byGroup = new Map<string, BaseRow[]>();
  for (const row of orderedRows) {
    const gKey = row.group ?? "";
    const bucket = byGroup.get(gKey);
    if (bucket) bucket.push(row);
    else byGroup.set(gKey, [row]);
  }
  let runningIndex = 0;
  for (const group of groups) {
    result.push({ kind: "header", group, key: `group-${group.id}` });
    const bucket = byGroup.get(group.id) ?? [];
    for (let i = 0; i < bucket.length; i += columnCount) {
      result.push({
        kind: "cards",
        rows: bucket.slice(i, i + columnCount),
        startIndex: runningIndex,
        key: `group-${group.id}-cards-${i}`,
      });
      runningIndex += Math.min(columnCount, bucket.length - i);
    }
  }
  return result;
}
