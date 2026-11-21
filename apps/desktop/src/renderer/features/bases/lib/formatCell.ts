import type { BaseCellValue } from "../types";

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
