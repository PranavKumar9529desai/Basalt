import { viewRegistry, type ViewSide } from "@workspace/views";
import type { DockTabId, DockTabState } from "../../../types";

/** Where a newly opened view belongs in a dock group: after the last tab
 * whose registered view precedes it, so related views such as backlinks and
 * outgoing links stay adjacent even after the user reorders other tabs.
 * Tabs without a registered view on this side rank last. */
export function dockInsertIndex(
  side: ViewSide,
  viewType: string,
  tabs: Record<DockTabId, DockTabState>,
  tabIds: DockTabId[],
): number {
  const order = viewRegistry.getBySide(side).map((view) => view.type);
  const rank = (type: string | undefined): number => {
    const index = type ? order.indexOf(type) : -1;
    return index === -1 ? order.length : index;
  };
  const target = rank(viewType);
  let index = 0;
  for (let i = 0; i < tabIds.length; i++) {
    if (rank(tabs[tabIds[i]]?.viewType) < target) index = i + 1;
  }
  return index;
}
