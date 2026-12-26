import { resolveIconName, type IconName } from "@workspace/icons";
import type { BaseResult } from "../types";
import { formatCell } from "./formatCell";
import { createBasesTableCore } from "./tableCore";

export { createBasesTableCore } from "./tableCore";
export type { BasesTableCore, FilterOperatorOption } from "./tableCore";

const core = Object.freeze(createBasesTableCore());

export const BASE_LAYOUT_DEFINITIONS = core.BASE_LAYOUT_DEFINITIONS;
export const getLayoutDefinition = core.getLayoutDefinition;
export const operatorsForKind = core.operatorsForKind;
export const compileFilterRule = core.compileFilterRule;
export const parseFilterLeaf = core.parseFilterLeaf;
export const parseFilterValue = core.parseFilterValue;
export const serializeFilterGroup = core.serializeFilterGroup;
export const validateFilterExpression = core.validateFilterExpression;
export const collectAvailableProperties = core.collectAvailableProperties;
export const propertyDescriptor = core.propertyDescriptor;
export const propertyKind = core.propertyKind;
export const formatPropertyLabel = core.formatPropertyLabel;
export const isEditableNotePath = core.isEditableNotePath;
export const CONJUNCTION_OPTIONS = core.CONJUNCTION_OPTIONS;
export const updateFilterNode = core.updateFilterNode;
export const appendFilterNode = core.appendFilterNode;
export const setFilterGroupConjunction = core.setFilterGroupConjunction;
export const hasInvalidFilterExpression = core.hasInvalidFilterExpression;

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
