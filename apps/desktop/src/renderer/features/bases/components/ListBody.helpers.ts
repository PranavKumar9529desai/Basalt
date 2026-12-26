import { stemOf } from "@workspace/utils";
import { formatCell } from "../lib/formatCell";
import { identityTitle } from "../lib/rowIdentity";
import type { BaseCellValue, BaseColumn, BaseResult, BaseRow } from "../types";

export type BaseSort = BaseResult["view_state"]["sort"][number];

const DEFAULT_TITLE_COLUMN: BaseColumn = Object.freeze({
  id: "file.name",
  name: "Title",
  kind: "text", editable: false,
});

const DEFAULT_MODIFIED_COLUMN: BaseColumn = Object.freeze({
  id: "file.mtime",
  name: "Date modified",
  kind: "date", editable: false,
});

const DEFAULT_CREATED_COLUMN: BaseColumn = Object.freeze({
  id: "file.ctime",
  name: "Date created",
  kind: "date", editable: false,
});

function normalizeColumnLabel(column: BaseColumn): BaseColumn {
  if (
    column.id === "file.name" &&
    (column.name === "File name" || column.name === "file.name")
  ) {
    return { ...column, name: "Title" };
  }
  if (
    column.id === "file.mtime" &&
    (column.name === "file.mtime" ||
      column.name === "Modified time" ||
      column.name === "Date modified")
  ) {
    return { ...column, name: "Date modified" };
  }
  if (
    column.id === "file.ctime" &&
    (column.name === "file.ctime" ||
      column.name === "Created time" ||
      column.name === "Date created")
  ) {
    return { ...column, name: "Date created" };
  }
  return column;
}

/**
 * Resolve List view columns: Title (3x flex), Date modified, Date created,
 * followed by any extra `base property` columns configured in `.base`.
 */
export function resolveListColumns(
  columns: BaseColumn[],
  identityProperty = "file.name",
): BaseColumn[] {
  if (identityProperty !== "file.name") {
    // Task rows are titled by their identity property; the synthetic note
    // date columns belong to file rows and are not forced here.
    const byId = new Map(columns.map((column) => [column.id, column]));
    const titleColumn =
      byId.get(identityProperty) ??
      ({ id: identityProperty, name: "Task", kind: "text", editable: true } as BaseColumn);
    const extraColumns = columns.filter((column) => column.id !== identityProperty);
    return [titleColumn, ...extraColumns];
  }
  const normalized = columns.map(normalizeColumnLabel);
  const hasExplicitDates =
    normalized.some((column) => column.id === "file.mtime") ||
    normalized.some((column) => column.id === "file.ctime");
  if (hasExplicitDates) {
    return normalized;
  }
  const byId = new Map(normalized.map((column) => [column.id, column]));
  const titleColumn = byId.get("file.name") ?? DEFAULT_TITLE_COLUMN;
  const modifiedColumn = byId.get("file.mtime") ?? DEFAULT_MODIFIED_COLUMN;
  const createdColumn = byId.get("file.ctime") ?? DEFAULT_CREATED_COLUMN;
  const extraColumns = normalized.filter(
    (column) =>
      column.id !== "file.name" &&
      column.id !== "file.mtime" &&
      column.id !== "file.ctime",
  );

  return [titleColumn, modifiedColumn, createdColumn, ...extraColumns];
}

export function listGridTemplate(
  columns: BaseColumn[],
  sizes: Record<string, number> = {},
): string {
  return columns
    .map((column, index) => {
      const width = sizes[column.id];
      if (typeof width === "number" && Number.isFinite(width) && width >= 60) {
        return `${width}px`;
      }
      return index === 0
        ? "minmax(200px, 3fr)"
        : column.kind === "date"
          ? "minmax(132px, 1fr)"
          : "minmax(110px, 1fr)";
    })
    .join(" ");
}

export function listDataGridTemplate(columns: BaseColumn[]): string {
  return columns
    .map((column, index) =>
      index === 0
        ? "minmax(200px, 3fr)"
        : column.kind === "date"
          ? "minmax(132px, 1fr)"
          : "minmax(110px, 1fr)",
    )
    .join(" ");
}

export function listHeaderGridTemplate(columns: BaseColumn[]): string {
  return listDataGridTemplate(columns);
}

export function listRowTitle(row: BaseRow, identityProperty = "file.name"): string {
  if (identityProperty !== "file.name") {
    const fromIdentity = identityTitle(row, identityProperty);
    if (fromIdentity) return fromIdentity;
    return stemOf(row.path) || row.path;
  }
  const fromCell = formatCell(row.cells["file.name"]);
  if (fromCell) return fromCell;
  return stemOf(row.path) || row.path;
}

export function formatListCell(value: BaseCellValue | undefined): string {
  if (!value || value.type === "null") return "";
  if (value.type === "datetime") {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value.value);
    if (match) return `${match[1]} ${match[2]}`;
  }
  return formatCell(value);
}

export function nextColumnSort(currentSort: BaseSort[], columnId: string): BaseSort[] {
  const primary = currentSort[0];
  if (primary?.property === columnId) {
    const direction = primary.direction === "asc" ? "desc" : "asc";
    return [{ property: columnId, direction }, ...currentSort.slice(1)];
  }
  return [
    { property: columnId, direction: "asc" },
    ...currentSort.filter((entry) => entry.property !== columnId),
  ];
}
