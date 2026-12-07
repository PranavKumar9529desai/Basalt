import type {
  DockGroupState,
  DockState,
  DockTabId,
  DockTabState,
  SerializedDockState,
} from "../../../types";
import { DEFAULT_WIDTH } from "./baseState";

/** Increment the dock-scoped persist counter on a state slice. */
export function bump<T extends { dockPersistVersion: number }>(addendum: T): T {
  return { ...addendum, dockPersistVersion: addendum.dockPersistVersion + 1 };
}

/**
 * Give every group a normalized vertical share. A group with no size (older
 * snapshots) falls back to equal distribution for the whole dock.
 */
export function normalizeDockGroups(groups: DockGroupState[]): DockGroupState[] {
  if (groups.length === 0) return groups;
  const raw = groups.map((group) =>
    typeof group.size === "number" && group.size > 0 ? group.size : 0,
  );
  const total = raw.reduce((sum, size) => sum + size, 0);
  if (total <= 0 || raw.some((size) => size <= 0)) {
    return groups.map((group) => ({ ...group, size: 1 / groups.length }));
  }
  return groups.map((group, index) => ({ ...group, size: raw[index] / total }));
}

/** Rebuild a persisted dock against the live view registry: drop tabs whose
 * viewType is no longer registered, repair orphaned active ids, remove empty
 * groups. */
export function sanitizeDockState(state: SerializedDockState): DockState {
  const tabs: Record<DockTabId, DockTabState> = {};
  for (const [id, tab] of Object.entries(state.tabs)) {
    tabs[id as DockTabId] = {
      id: id as DockTabId,
      viewType: tab.viewType === "calendar" ? "daily-calendar" : tab.viewType,
      pinned: Boolean(tab.pinned),
      state: tab.state,
    };
  }
  const groups = normalizeDockGroups(
    state.groups
      .map((group) => {
        const tabIds = group.tabIds.filter((id) => Boolean(tabs[id]));
        return {
          id: group.id,
          tabIds,
          activeTabId:
            group.activeTabId && tabs[group.activeTabId]
              ? group.activeTabId
              : (tabIds[tabIds.length - 1] ?? null),
          size: group.size,
        };
      })
      .filter((group) => group.tabIds.length > 0),
  );
  return {
    collapsed: Boolean(state.collapsed),
    width: typeof state.width === "number" ? state.width : DEFAULT_WIDTH,
    groups,
    tabs,
    closedViewTypes: Array.isArray(state.closedViewTypes)
      ? [...state.closedViewTypes]
      : [],
  };
}
