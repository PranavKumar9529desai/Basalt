export type TypedValue =
  | { type: "text"; value: string }
  | { type: "number"; value: number }
  | { type: "date"; value: string }
  | { type: "checkbox"; value: boolean }
  | { type: "link"; name: string; path: string }
  | { type: "list"; items: TypedValue[] }
  | { type: "null" };

export interface QueryColumn {
  name: string;
  type: "text" | "number" | "date" | "checkbox" | "link" | "list";
}

export interface QueryResult {
  columns: QueryColumn[];
  rows: TypedValue[][];
  total: number;
}

/** Open a note by name (resolved to a path by the feature layer). */
export type OpenLinkFn = (
  name: string,
  options?: { split?: boolean; subpath?: string },
) => void;
