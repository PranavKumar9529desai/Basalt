import type { StateCreator } from "zustand";
import type { TabId, TabModel, LayoutNode } from "../../types";
import type { TabsState } from "../types";
import { createLeaf } from "../../lib/layoutTree";
import { label } from "../../lib/ids";

function buildInitialState() {
  const leaf = createLeaf();
  return {
    tabs: {} as Record<TabId, TabModel>,
    root: leaf as LayoutNode,
    activePaneId: leaf.id,
    persistVersion: 0,
    docks: {},
  };
}

export interface PersistenceSyncSlice {
  updateTabPaths: TabsState["updateTabPaths"];
  setTabViewState: TabsState["setTabViewState"];
  reset: TabsState["reset"];
}

/** Sync tab state against an external snapshot of the workspace: repoint
 * open tabs after files/folders moved on disk, or reset to the initial
 * empty snapshot. */
export const createPersistenceSyncSlice: StateCreator<
  TabsState,
  [],
  [],
  PersistenceSyncSlice
> = (set) => ({
  updateTabPaths: (moves) => {
    set((state) => {
      const byFrom = new Map(moves.map((m) => [m.from, m.to]));
      let changed = false;
      const nextTabs: Record<TabId, TabModel> = {};
      for (const [id, tab] of Object.entries(state.tabs)) {
        const to = byFrom.get(tab.path);
        // History entries are path snapshots too, and they belong to tabs whose
        // OWN path may not have moved — a tab sitting on B can still hold A in
        // its stack. A stale entry opens a path that no longer exists.
        const history = tab.history?.map((entry) => {
          const movedTo = byFrom.get(entry.path);
          return movedTo
            ? { ...entry, path: movedTo, title: label(movedTo) }
            : entry;
        });
        const historyChanged =
          history !== undefined &&
          history.some((entry, index) => entry !== tab.history?.[index]);
        if (!to && !historyChanged) {
          nextTabs[id] = tab;
          continue;
        }
        changed = true;
        nextTabs[id] = {
          ...tab,
          ...(to ? { path: to, title: label(to) } : {}),
          ...(history && historyChanged ? { history } : {}),
        };
      }
      if (!changed) return state;
      return {
        tabs: nextTabs,
        persistVersion: state.persistVersion + 1,
      };
    });
  },
  setTabViewState: (tabId, viewState) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, viewState },
        },
      };
    });
  },


  reset: () => {
    set(buildInitialState());
  },
});
