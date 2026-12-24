import type { LeafMode } from "@workspace/utils/pure";

export type TypedValue =
  | { type: "text"; value: string }
  | { type: "number"; value: number }
  | { type: "date"; value: string }
  | { type: "datetime"; value: string }
  | { type: "checkbox"; value: boolean }
  | { type: "link"; name: string; path: string }
  | { type: "list"; items: TypedValue[] }
  | { type: "duration"; value: DurationValue }
  | { type: "object"; value: { [key: string]: TypedValue | undefined } }
  | { type: "null" };

/** Calendar duration units, mirroring the Rust `DurationValue`. */
export interface DurationValue {
  years: number;
  months: number;
  weeks: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
}

interface QueryColumn {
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
  options?: { mode?: LeafMode; subpath?: string },
) => void;
