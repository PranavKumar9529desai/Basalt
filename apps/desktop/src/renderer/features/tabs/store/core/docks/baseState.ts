import { viewRegistry } from "@workspace/views";
import type { ViewSide } from "@workspace/views";
import type {
  DockGroupState,
  DockState,
  DockTabId,
  DockTabState,
} from "../../../types";

export const DEFAULT_WIDTH = 300;

/** Registry-backed default dock state for a side (no store side effects).
 * Left defaults open (matches the legacy sidebar), right defaults collapsed
 * (matches the legacy rightSidebarOpen = false). */
export function baseDockState(side: ViewSide): DockState {
  const views = viewRegistry
    .getBySide(side)
    .filter((view) => view.defaultOpen !== false);
  const groupId = `dock-${side}`;
  const tabIds = views.map((view) => `${groupId}:${view.type}`);
  const tabs: Record<DockTabId, DockTabState> = {};
  for (let i = 0; i < views.length; i++) {
    const id = tabIds[i] as DockTabId;
    tabs[id] = { id, viewType: views[i].type, pinned: false };
  }
  const groups: DockGroupState[] = [
    { id: groupId, tabIds, activeTabId: tabIds[0] ?? null, size: 1 },
  ];
  return {
    collapsed: side === "left" ? false : true,
    width: DEFAULT_WIDTH,
    groups,
    tabs,
  };
}
