export type ColumnKind =
  | "text"
  | "number"
  | "date"
  | "bool"
  | "link"
  | "list"
  | "other";

export interface BaseColumn {
  id: string;
  name: string;
  kind: ColumnKind;
}

export type BaseCellValue =
  | { type: "text"; value: string }
  | { type: "number"; value: number }
  | { type: "date"; value: string }
  | { type: "datetime"; value: string }
  | { type: "checkbox"; value: boolean }
  | { type: "link"; name: string; path: string }
  | { type: "list"; items: BaseCellValue[] }
  | { type: "duration"; value: unknown }
  | { type: "object"; value: Record<string, BaseCellValue> }
  | { type: "null" };

export interface BaseGroup {
  /** Stable identity: value class plus display text. */
  id: string;
  label: string;
  count: number;
  key: BaseCellValue;
}

export interface BaseRow {
  path: string;
  cells: Record<string, BaseCellValue>;
  /** Group id this row belongs to; absent on ungrouped views. */
  group?: string | null;
}

export interface BaseRowError {
  path: string;
  message: string;
}

/** One page of a Rust-computed Base result. */
export interface BaseSortConfig {
  property: string;
  direction: "asc" | "desc";
}

export interface BaseGroupByConfig {
  property: string;
  direction: "asc" | "desc";
}

/** Editable settings of the selected view, mirrored for toolbar menus. */
export interface BaseViewConfigState {
  sort: BaseSortConfig[];
  groupBy: BaseGroupByConfig | null;
  order: string[] | null;
  limit: number;
  filters: unknown;
}

export interface BaseResult {
  view: string;
  viewState: BaseViewConfigState;
  /** `table` | `cards` | `list` | `kanban`. */
  viewType: string;
  /** The selected view's data-bag: card size, image/aspect, `columnSize`, … */
  viewData: Record<string, unknown>;
  /** All views in document order; the first is the default. */
  views: string[];
  columns: BaseColumn[];
  /** All properties available in the vault, including hidden ones. */
  allProperties: string[];
  /** Type of every available property, including hidden ones. */
  propertyKinds: Record<string, ColumnKind>;
  /** Incoming links to the base file. */
  baseBacklinks: number;
  rows: BaseRow[];
  /** View-configured summary values keyed by column id. */
  summaries: Record<string, BaseCellValue>;
  /** Group headers in render order; empty when the view has no `groupBy`. */
  groups: BaseGroup[];
  errors: BaseRowError[];
  /** Rows passing filters before `limit`; reported honestly to the UI. */
  total: number;
  /** Rows available after `limit`. */
  available: number;
  shown: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  truncated: boolean;
}

/** Opaque leaf state persisted through `viewStateRegistry`, not localStorage. */
export interface BaseViewState {
  type: "base";
  view?: string;
  page: number;
}
