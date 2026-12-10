import { basename, extensionOf, stemOf } from "@workspace/utils";
import { formatCell } from "../lib/formatCell";
import { identityTitle } from "../lib/rowIdentity";
import type { BaseCellValue, BaseColumn, BaseResult, BaseRow } from "../types";

export type BaseSort = BaseResult["view_state"]["sort"][number];

export const LIST_ACTION_COL_WIDTH = "36px";

const DEFAULT_TITLE_COLUMN: BaseColumn = {
  id: "file.name",
  name: "Title",
  kind: "text", editable: false,
};

const DEFAULT_MODIFIED_COLUMN: BaseColumn = {
  id: "file.mtime",
  name: "Date modified",
  kind: "date", editable: false,
};

const DEFAULT_CREATED_COLUMN: BaseColumn = {
  id: "file.ctime",
  name: "Date created",
  kind: "date", editable: false,
};

function normalizeColumnLabel(column: BaseColumn): BaseColumn {
  if (column.id === "file.name" && (column.name === "File name" || column.name === "file.name")) {
    return { ...column, name: "Title" };
  }
  if (column.id === "file.mtime" && column.name === "file.mtime") {
    return { ...column, name: "Date modified" };
  }
  if (column.id === "file.ctime" && column.name === "file.ctime") {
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
  const byId = new Map(columns.map((column) => [column.id, normalizeColumnLabel(column)]));
  const titleColumn = byId.get("file.name") ?? DEFAULT_TITLE_COLUMN;
  const modifiedColumn = byId.get("file.mtime") ?? DEFAULT_MODIFIED_COLUMN;
  const createdColumn = byId.get("file.ctime") ?? DEFAULT_CREATED_COLUMN;
  const extraColumns = columns
    .filter(
      (column) =>
        column.id !== "file.name" &&
        column.id !== "file.mtime" &&
        column.id !== "file.ctime",
    )
    .map(normalizeColumnLabel);

  return [titleColumn, modifiedColumn, createdColumn, ...extraColumns];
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
  return `${listDataGridTemplate(columns)} ${LIST_ACTION_COL_WIDTH}`;
}

export function listRowTitle(row: BaseRow, identityProperty = "file.name"): string {
  if (identityProperty !== "file.name") {
    const fromIdentity = identityTitle(row, identityProperty);
    if (fromIdentity) return fromIdentity;
    return stemOf(row.path) || row.path;
  }
  const fromCell = formatCell(row.cells["file.name"]);
  if (fromCell) return fromCell;
  return row.is_folder ? basename(row.path) : stemOf(row.path) || row.path;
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

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function sortKeyFor(row: BaseRow, property: string): string | number | null {
  if (property === "file.name") return listRowTitle(row);
  if (property === "file.ext") {
    if (row.is_folder) return "";
    return extensionOf(row.path);
  }
  const cell = row.cells[property];
  if (!cell || cell.type === "null") return null;
  if (cell.type === "number") return Number.isFinite(cell.value) ? cell.value : null;
  if (cell.type === "checkbox") return cell.value ? 1 : 0;
  return formatCell(cell);
}

function compareSortKeys(
  left: string | number | null,
  right: string | number | null,
  asc: boolean,
): number {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  let cmp = 0;
  if (typeof left === "number" && typeof right === "number") {
    cmp = left - right;
  } else {
    cmp = naturalCollator.compare(String(left), String(right));
  }
  return asc ? cmp : -cmp;
}

/** Client-side sort for virtual folder bases before `.base` materialization. */
export function sortBaseRows(
  rows: BaseRow[],
  sort: BaseSort[],
  foldersFirst: boolean,
): BaseRow[] {
  if (rows.length <= 1) return rows;
  const effectiveSort: BaseSort[] =
    sort.length > 0 ? sort : [{ property: "file.name", direction: "asc" }];
  return [...rows].sort((a, b) => {
    if (foldersFirst) {
      const aFolder = a.is_folder ? 1 : 0;
      const bFolder = b.is_folder ? 1 : 0;
      if (aFolder !== bFolder) return bFolder - aFolder;
    }
    for (const entry of effectiveSort) {
      const asc = entry.direction !== "desc";
      if (entry.property === "file.ext" && (a.is_folder || b.is_folder)) {
        const aFolder = a.is_folder ? 1 : 0;
        const bFolder = b.is_folder ? 1 : 0;
        if (aFolder !== bFolder) return asc ? bFolder - aFolder : aFolder - bFolder;
      }
      const cmp = compareSortKeys(
        sortKeyFor(a, entry.property),
        sortKeyFor(b, entry.property),
        asc,
      );
      if (cmp !== 0) return cmp;
    }
    return naturalCollator.compare(a.path, b.path);
  });
}
