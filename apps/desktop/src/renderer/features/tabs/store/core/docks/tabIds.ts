import type { DockTabId, DockTabState } from "../../../types";

/** Next free `${groupId}:${viewType}` tab id, suffixing from :2 on collision. */
export function uniqueTabId(
  groupId: string,
  viewType: string,
  tabs: Record<DockTabId, DockTabState>,
): DockTabId {
  let id = `${groupId}:${viewType}` as DockTabId;
  for (let n = 2; tabs[id]; n++) {
    id = `${groupId}:${viewType}:${n}` as DockTabId;
  }
  return id;
}
