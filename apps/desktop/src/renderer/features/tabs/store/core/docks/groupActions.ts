import { viewRegistry } from "@workspace/views";
import type { DockGroupState, DockTabId } from "../../../types";
import type { DocksSlice, SetState } from "./types";
import { baseDockState } from "./baseState";
import { dockInsertIndex } from "./ordering";
import { bump, normalizeDockGroups } from "./sanitize";

/** Dock group lifecycle: build registry defaults, open/close views, and
 * split/merge groups (ADR-043). */
export function createGroupActions(
  set: SetState,
): Pick<
  DocksSlice,
  | "dockBuildDefaults"
  | "dockOpenView"
  | "dockCloseTab"
  | "dockSplitGroup"
  | "dockMergeTab"
> {
  return {
    dockBuildDefaults: (side) => {
      set((state) => {
        if (state.docks[side]) return state;
        return bump({
          docks: { ...state.docks, [side]: baseDockState(side) },
          dockPersistVersion: state.dockPersistVersion,
        });
      });
    },

    dockOpenView: (side, viewType, options) => {
      const view = viewRegistry.get(viewType);
      if (!view || view.side !== side) return null;
      let result: DockTabId | null = null;
      set((state) => {
        const dock = state.docks[side] ?? baseDockState(side);
        const closedViewTypes = (dock.closedViewTypes ?? []).filter(
          (type) => type !== viewType,
        );
        // Target: explicit group, else the group already hosting this view
        // (dedupe), else the first group.
        const target = (options?.groupId
          ? dock.groups.find((g) => g.id === options.groupId)
          : undefined) ??
          dock.groups.find((g) =>
            g.tabIds.some((id) => dock.tabs[id]?.viewType === viewType),
          ) ??
          dock.groups[0] ?? {
            id: `dock-${side}-${Date.now().toString(36)}`,
            tabIds: [],
            activeTabId: null,
            size: 1,
          };
        const groups = dock.groups.some((g) => g.id === target.id)
          ? dock.groups
          : [...dock.groups, target];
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
                closedViewTypes,
                collapsed: options?.expand ? false : dock.collapsed,
                groups: groups.map((g) =>
                  g.id === target.id ? { ...g, activeTabId: existing.id } : g,
                ),
              },
            },
            dockPersistVersion: state.dockPersistVersion,
          });
        }
        let id = `${target.id}:${viewType}` as DockTabId;
        for (let n = 2; dock.tabs[id]; n++) {
          id = `${target.id}:${viewType}:${n}` as DockTabId;
        }
        result = id;
        const tabIds = [...target.tabIds];
        tabIds.splice(dockInsertIndex(side, viewType, dock.tabs, tabIds), 0, id);
        return bump({
          docks: {
            ...state.docks,
            [side]: {
              ...dock,
              closedViewTypes,
              collapsed: options?.expand ? false : dock.collapsed,
              groups: normalizeDockGroups(
                groups.map((g) =>
                  g.id === target.id ? { ...g, tabIds, activeTabId: id } : g,
                ),
              ),
              tabs: {
                ...dock.tabs,
                [id]: { id, viewType, pinned: options?.pin ?? false },
              },
            },
          },
          dockPersistVersion: state.dockPersistVersion,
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
        const groupIdx = dock.groups.findIndex((g) => g.tabIds.includes(tabId));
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
        const closed = dock.closedViewTypes ?? [];
        const closedViewTypes = closed.includes(tab.viewType)
          ? closed
          : [...closed, tab.viewType];
        return bump({
          docks: {
            ...state.docks,
            [side]: {
              ...dock,
              closedViewTypes,
              groups: normalizeDockGroups(nextGroups),
              tabs: nextTabs,
              // An empty dock has no header to host its edge toggle, so it
              // closes itself like Obsidian's sidedock.
              collapsed: nextGroups.length === 0 ? true : dock.collapsed,
            },
          },
          dockPersistVersion: state.dockPersistVersion,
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
        const sourceSize = src.size ?? 1 / dock.groups.length;
        const nextGroups = [...dock.groups];
        nextGroups[srcIdx] = {
          ...src,
          tabIds: src.tabIds.filter((id) => id !== tabId),
          activeTabId: src.activeTabId === tabId ? null : src.activeTabId,
          size: sourceSize / 2,
        };
        const sourceEmpty = nextGroups[srcIdx].tabIds.length === 0;
        if (sourceEmpty) nextGroups.splice(srcIdx, 1);
        const newGroup: DockGroupState = {
          id: `dock-${side}-${Date.now().toString(36)}`,
          tabIds: [tabId],
          activeTabId: tabId,
          size: sourceSize / 2,
        };
        const insertIndex =
          placement === "after" ? (sourceEmpty ? srcIdx : srcIdx + 1) : srcIdx;
        nextGroups.splice(insertIndex, 0, newGroup);
        return bump({
          docks: {
            ...state.docks,
            [side]: { ...dock, groups: normalizeDockGroups(nextGroups) },
          },
          dockPersistVersion: state.dockPersistVersion,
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
        const offset = Math.max(
          0,
          Math.min(insertIndex ?? tgt.tabIds.length, tgt.tabIds.length),
        );
        nextGroups[tgtIdx] = {
          ...tgt,
          tabIds: [
            ...tgt.tabIds.slice(0, offset),
            tabId,
            ...tgt.tabIds.slice(offset),
          ],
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
        if (nextGroups[srcIdx].tabIds.length === 0)
          nextGroups.splice(srcIdx, 1);
        return bump({
          docks: {
            ...state.docks,
            [side]: { ...dock, groups: normalizeDockGroups(nextGroups) },
          },
          dockPersistVersion: state.dockPersistVersion,
        });
      });
    },
  };
}
