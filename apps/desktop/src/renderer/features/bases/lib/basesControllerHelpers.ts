/** Small pure helpers shared by the native Bases controller. */
import type { BaseTableTab } from "./baseTableController";

export function basesNavKey(tab: BaseTableTab): string {
  return `${tab.id}:${tab.path}:${tab.docEpoch ?? 0}`;
}

export function columnSizesFromViewData(
  viewData: Record<string, unknown>,
): Record<string, number> {
  const raw = viewData.columnSize;
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, number>)
    : {};
}
