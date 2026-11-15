import type { DocksSlice, SetState } from "./types";
import { bump } from "./sanitize";

/** Tab-strip operations within a dock group: activate, reorder, pin. */
export function createTabActions(
  set: SetState,
): Pick<DocksSlice, "dockActivateTab" | "dockReorderTabs" | "dockSetPinned"> {
  return {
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
          dockPersistVersion: state.dockPersistVersion,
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
          dockPersistVersion: state.dockPersistVersion,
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
          dockPersistVersion: state.dockPersistVersion,
        });
      });
    },
  };
}
