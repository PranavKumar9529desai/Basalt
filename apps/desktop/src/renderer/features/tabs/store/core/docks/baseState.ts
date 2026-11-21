import { viewRegistry, type ViewSide } from "@workspace/views";
import type {
  DockGroupState,
  DockState,
  DockTabId,
  DockTabState,
} from "../../../types";
import { dockInsertIndex } from "./ordering";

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
    closedViewTypes: [],
  };
}

/** Merge views registered after a snapshot was saved into its dock. Saved
 * tabs, order, pins and explicit closes win; only genuinely new views are
 * added, in registry position. */
export function backfillDockDefaults(side: ViewSide, dock: DockState): DockState {
  const closed = new Set(dock.closedViewTypes ?? []);
  const present = new Set(Object.values(dock.tabs).map((tab) => tab.viewType));
  const missing = viewRegistry
    .getBySide(side)
    .filter((view) => view.defaultOpen !== false)
    .filter((view) => !present.has(view.type) && !closed.has(view.type));
  if (missing.length === 0) return dock;

  const tabs: Record<DockTabId, DockTabState> = { ...dock.tabs };
  const groups: DockGroupState[] = dock.groups.map((group) => ({
    ...group,
    tabIds: [...group.tabIds],
  }));
  if (groups.length === 0) {
    groups.push({ id: `dock-${side}`, tabIds: [], activeTabId: null, size: 1 });
  }
  const target = groups[0];
  let firstAdded: DockTabId | null = null;
  for (const view of missing) {
    let id = `${target.id}:${view.type}` as DockTabId;
    for (let n = 2; tabs[id]; n++) {
      id = `${target.id}:${view.type}:${n}` as DockTabId;
    }
    tabs[id] = { id, viewType: view.type, pinned: false };
    target.tabIds.splice(
      dockInsertIndex(side, view.type, tabs, target.tabIds),
      0,
      id,
    );
    firstAdded ??= id;
  }
  if (target.activeTabId === null) target.activeTabId = firstAdded;
  return { ...dock, tabs, groups };
}
