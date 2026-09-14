import { viewRegistry } from "@workspace/views";
import type {
  DockState,
  DockTabId,
  DockTabState,
  SerializedDockState,
} from "../../../types";
import { DEFAULT_WIDTH } from "./baseState";

/** Increment persistVersion on a state slice. */
export function bump<T extends { persistVersion: number }>(addendum: T): T {
  return { ...addendum, persistVersion: addendum.persistVersion + 1 };
}

/** Rebuild a persisted dock against the live view registry: drop tabs whose
 * viewType is no longer registered, repair orphaned active ids, remove empty
 * groups. */
export function sanitizeDockState(state: SerializedDockState): DockState {
  const tabs: Record<DockTabId, DockTabState> = {};
  for (const [id, tab] of Object.entries(state.tabs)) {
    if (!viewRegistry.get(tab.viewType)) continue;
    tabs[id as DockTabId] = {
      id: id as DockTabId,
      viewType: tab.viewType,
      pinned: Boolean(tab.pinned),
      state: tab.state,
    };
  }
  const groups = state.groups
    .map((group) => {
      const tabIds = group.tabIds.filter((id) => Boolean(tabs[id]));
      return {
        id: group.id,
        tabIds,
        activeTabId:
          group.activeTabId && tabs[group.activeTabId]
            ? group.activeTabId
            : (tabIds[tabIds.length - 1] ?? null),
      };
    })
    .filter((group) => group.tabIds.length > 0);
  return {
    collapsed: Boolean(state.collapsed),
    width: typeof state.width === "number" ? state.width : DEFAULT_WIDTH,
    groups,
    tabs,
  };
}
