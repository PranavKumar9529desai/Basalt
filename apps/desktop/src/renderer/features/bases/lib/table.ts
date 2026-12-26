import { resolveIconName, type IconName } from "@workspace/icons";
import type { BaseResult } from "../types";
import { formatCell } from "./formatCell";

export {
  BASE_LAYOUT_DEFINITIONS,
  CONJUNCTION_OPTIONS,
  appendFilterNode,
  collectAvailableProperties,
  compileFilterRule,
  createBasesTableCore,
  formatPropertyLabel,
  getLayoutDefinition,
  hasInvalidFilterExpression,
  isEditableNotePath,
  operatorsForKind,
  parseFilterLeaf,
  parseFilterValue,
  propertyDescriptor,
  propertyKind,
  serializeFilterGroup,
  setFilterGroupConjunction,
  updateFilterNode,
  validateFilterExpression,
} from "./tableCore";
export type { BasesTableCore, FilterOperatorOption } from "./tableCore";

/**
 * Picker options built straight from the catalog descriptors, in catalog
 * order: the catalog itself is source-prioritized (task fields first on
 * the tasks row source, file fields first on files), so the list needs
 * no grouping headers to be scannable.
 */
export interface CatalogPickerOption {
  id: string;
  label: string;
  icon?: IconName;
  keywords: string;
}

export function catalogPickerOptions(result: BaseResult | null): CatalogPickerOption[] {
  return (result?.properties ?? []).map((descriptor) => ({
    id: descriptor.id,
    label: descriptor.label,
    icon: resolveIconName(descriptor.icon),
    keywords: descriptor.id,
  }));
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
