/**
 * docks — DocksSlice (ADR-051). Obsidian-style side docks: a vertical stack
 * of dock groups, each with its own icon-only tab strip and one active view,
 * plus close/reorder/pin, collapse-to-rail, and boot defaults.
 *
 * State lives in the tabs workspace store because docks are workspace
 * layout — same persistence path as panes. The slice is pure zustand state
 * mutation; rendering (SideDock, DockGroupStrip) lives in
 * app-shell / packages/ui.
 */
import type { StateCreator } from "zustand";
import { leafRegistry, viewRegistry } from "@workspace/views";
import type { ViewSide } from "@workspace/views";
import type {
  DockGroupState,
  DockState,
  DockTabId,
  DockTabState,
  SerializedDockState,
} from "../../types";
import type { TabsState } from "../types";

export interface DocksSlice {
  dockBuildDefaults: TabsState["dockBuildDefaults"];
  dockOpenView: TabsState["dockOpenView"];
  dockCloseTab: TabsState["dockCloseTab"];
  dockActivateTab: TabsState["dockActivateTab"];
  dockReorderTabs: TabsState["dockReorderTabs"];
  dockSplitGroup: TabsState["dockSplitGroup"];
  dockMergeTab: TabsState["dockMergeTab"];
  dockSetPinned: TabsState["dockSetPinned"];
  dockSetCollapsed: TabsState["dockSetCollapsed"];
  dockSetWidth: TabsState["dockSetWidth"];
  dockOpenInPane: TabsState["dockOpenInPane"];
}

const DEFAULT_WIDTH = 240;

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
    { id: groupId, tabIds, activeTabId: tabIds[0] ?? null },
  ];
  return {
    collapsed: side === "left" ? false : true,
    width: DEFAULT_WIDTH,
    groups,
    tabs,
  };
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

function bump<T extends { persistVersion: number }>(addendum: T): T {
  return { ...addendum, persistVersion: addendum.persistVersion + 1 };
}

export const createDocksSlice: StateCreator<
  TabsState,
  [],
  [],
  DocksSlice
> = (set, get) => ({
  dockBuildDefaults: (side) => {
    set((state) => {
      if (state.docks[side]) return state;
      return bump({
        docks: { ...state.docks, [side]: baseDockState(side) },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockOpenView: (side, viewType, options) => {
    const view = viewRegistry.get(viewType);
    if (!view || view.side !== side) return null;
    let result: DockTabId | null = null;
    set((state) => {
      const dock = state.docks[side] ?? baseDockState(side);
      // Target: explicit group, else the group already hosting this view
      // (dedupe), else the first group.
      const target =
        (options?.groupId
          ? dock.groups.find((g) => g.id === options.groupId)
          : undefined) ??
        dock.groups.find((g) =>
          g.tabIds.some((id) => dock.tabs[id]?.viewType === viewType),
        ) ??
        dock.groups[0] ??
        {
          id: `dock-${side}-${Date.now().toString(36)}`,
          tabIds: [],
          activeTabId: null,
        };
      const existing = target.tabIds
        .map((id) => dock.tabs[id])
        .find((tab) => tab?.viewType === viewType);
      if (existing) {
        result = existing.id;
        return bump({
          docks: {
            ...state.docks,
            [side]: {
              ...dock,
              collapsed: options?.expand ? false : dock.collapsed,
              groups: dock.groups.map((g) =>
                g.id === target.id ? { ...g, activeTabId: existing.id } : g,
              ),
            },
          },
          persistVersion: state.persistVersion,
        });
      }
      let id = `${target.id}:${viewType}` as DockTabId;
      for (let n = 2; dock.tabs[id]; n++) {
        id = `${target.id}:${viewType}:${n}` as DockTabId;
      }
      result = id;
      return bump({
        docks: {
          ...state.docks,
          [side]: {
            ...dock,
            collapsed: options?.expand ? false : dock.collapsed,
            groups: dock.groups.map((g) =>
              g.id === target.id
                ? { ...g, tabIds: [...g.tabIds, id], activeTabId: id }
                : g,
            ),
            tabs: { ...dock.tabs, [id]: { id, viewType, pinned: options?.pin ?? false } },
          },
        },
        persistVersion: state.persistVersion,
      });
    });
    return result;
  },

  dockCloseTab: (side, tabId) => {
    set((state) => {
      const dock = state.docks[side];
      const tab = dock?.tabs[tabId];
      if (!dock || !tab) return state;
      if (viewRegistry.get(tab.viewType)?.closable === false) return state;
      const groupIdx = dock.groups.findIndex((g) =>
        g.tabIds.includes(tabId),
      );
      if (groupIdx === -1) return state;
      const group = dock.groups[groupIdx];
      const nextTabIds = group.tabIds.filter((id) => id !== tabId);
      const nextGroups = [...dock.groups];
      if (nextTabIds.length === 0) {
        nextGroups.splice(groupIdx, 1);
      } else {
        let activeTabId = group.activeTabId;
        if (activeTabId === tabId) {
          const idx = group.tabIds.indexOf(tabId);
          activeTabId =
            nextTabIds[Math.min(idx, nextTabIds.length - 1)] ?? null;
        }
        nextGroups[groupIdx] = { ...group, tabIds: nextTabIds, activeTabId };
      }
      const nextTabs = { ...dock.tabs };
      delete nextTabs[tabId];
      return bump({
        docks: {
          ...state.docks,
          [side]: { ...dock, groups: nextGroups, tabs: nextTabs },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockActivateTab: (side, tabId) => {
    set((state) => {
      const dock = state.docks[side];
      if (!dock || !dock.tabs[tabId]) return state;
      return bump({
        docks: {
          ...state.docks,
          [side]: {
            ...dock,
            groups: dock.groups.map((g) =>
              g.tabIds.includes(tabId) ? { ...g, activeTabId: tabId } : g,
            ),
          },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockReorderTabs: (side, groupId, fromIndex, toIndex) => {
    set((state) => {
      const dock = state.docks[side];
      const group = dock?.groups.find((g) => g.id === groupId);
      if (!dock || !group) return state;
      const len = group.tabIds.length;
      if (
        fromIndex < 0 ||
        fromIndex >= len ||
        toIndex < 0 ||
        toIndex >= len ||
        fromIndex === toIndex
      ) {
        return state;
      }
      const tabIds = [...group.tabIds];
      const [moved] = tabIds.splice(fromIndex, 1);
      tabIds.splice(toIndex, 0, moved);
      return bump({
        docks: {
          ...state.docks,
          [side]: {
            ...dock,
            groups: dock.groups.map((g) =>
              g.id === groupId ? { ...g, tabIds } : g,
            ),
          },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockSplitGroup: (side, tabId, placement) => {
    set((state) => {
      const dock = state.docks[side];
      if (!dock) return state;
      const srcIdx = dock.groups.findIndex((g) => g.tabIds.includes(tabId));
      if (srcIdx === -1) return state;
      const src = dock.groups[srcIdx];
      const nextGroups = [...dock.groups];
      nextGroups[srcIdx] = {
        ...src,
        tabIds: src.tabIds.filter((id) => id !== tabId),
        activeTabId:
          src.activeTabId === tabId ? null : src.activeTabId,
      };
      const sourceEmpty = nextGroups[srcIdx].tabIds.length === 0;
      if (sourceEmpty) nextGroups.splice(srcIdx, 1);
      const newGroup: DockGroupState = {
        id: `dock-${side}-${Date.now().toString(36)}`,
        tabIds: [tabId],
        activeTabId: tabId,
      };
      const insertIndex =
        placement === "after" ? (sourceEmpty ? srcIdx : srcIdx + 1) : srcIdx;
      nextGroups.splice(insertIndex, 0, newGroup);
      return bump({
        docks: {
          ...state.docks,
          [side]: { ...dock, groups: nextGroups },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockMergeTab: (side, tabId, targetGroupId, insertIndex) => {
    set((state) => {
      const dock = state.docks[side];
      if (!dock) return state;
      const srcIdx = dock.groups.findIndex((g) => g.tabIds.includes(tabId));
      const tgtIdx = dock.groups.findIndex((g) => g.id === targetGroupId);
      if (srcIdx === -1 || tgtIdx === -1 || srcIdx === tgtIdx) return state;
      const src = dock.groups[srcIdx];
      const tgt = dock.groups[tgtIdx];
      const nextGroups = [...dock.groups];
      const offset = Math.max(0, Math.min(insertIndex ?? tgt.tabIds.length, tgt.tabIds.length));
      nextGroups[tgtIdx] = {
        ...tgt,
        tabIds: [...tgt.tabIds.slice(0, offset), tabId, ...tgt.tabIds.slice(offset)],
        activeTabId: tabId,
      };
      nextGroups[srcIdx] = {
        ...src,
        tabIds: src.tabIds.filter((id) => id !== tabId),
        activeTabId:
          src.activeTabId === tabId
            ? (src.tabIds[src.tabIds.length - 1] ?? null)
            : src.activeTabId,
      };
      if (nextGroups[srcIdx].tabIds.length === 0) nextGroups.splice(srcIdx, 1);
      return bump({
        docks: {
          ...state.docks,
          [side]: { ...dock, groups: nextGroups },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockSetPinned: (side, tabId, pinned) => {
    set((state) => {
      const dock = state.docks[side];
      const tab = dock?.tabs[tabId];
      if (!dock || !tab) return state;
      return bump({
        docks: {
          ...state.docks,
          [side]: {
            ...dock,
            tabs: { ...dock.tabs, [tabId]: { ...tab, pinned } },
          },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockSetCollapsed: (side, collapsed) => {
    set((state) => {
      const dock = state.docks[side];
      if (!dock || dock.collapsed === collapsed) return state;
      return bump({
        docks: {
          ...state.docks,
          [side]: { ...dock, collapsed },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockSetWidth: (side, width) => {
    set((state) => {
      const dock = state.docks[side];
      if (!dock || dock.width === width) return state;
      return bump({
        docks: {
          ...state.docks,
          [side]: { ...dock, width },
        },
        persistVersion: state.persistVersion,
      });
    });
  },

  dockOpenInPane: (tabId) => {
    const state = get();
    for (const side of ["left", "right"] as const) {
      const tab = state.docks[side]?.tabs[tabId];
      if (!tab) continue;
      const view = viewRegistry.get(tab.viewType);
      if (!view || !leafRegistry.get(tab.viewType)) return;
      state.openView(tab.viewType, { title: view.name, activate: true });
      return;
    }
  },
});