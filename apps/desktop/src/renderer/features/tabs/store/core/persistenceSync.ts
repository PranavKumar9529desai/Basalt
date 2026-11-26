import type { StateCreator } from "zustand";
import type { TabId, TabModel, LayoutNode } from "../../types";
import type { TabsState } from "../types";
import { createLeaf } from "../../lib/layoutTree";
import { createEmptyTabModel } from "../../lib/emptyTab";
import { newTabId } from "../../lib/ids";
import { label } from "../../lib/ids";

function buildInitialState() {
  const tabId = newTabId();
  const leaf = createLeaf([tabId]);
  return {
    tabs: { [tabId]: createEmptyTabModel(tabId) } as Record<TabId, TabModel>,
    root: leaf as LayoutNode,
    activePaneId: leaf.id,
    closedTabs: [],
    persistVersion: 0,
    dockPersistVersion: 0,
    docks: {},
  };
}

export interface PersistenceSyncSlice {
  updateTabPaths: TabsState["updateTabPaths"];
  pruneMissingTabs: TabsState["pruneMissingTabs"];
  setTabViewState: TabsState["setTabViewState"];
  reset: TabsState["reset"];
}

/** Sync tab state against an external snapshot of the workspace: repoint
 * open tabs after files/folders moved on disk, drop tabs for files that are
 * gone, or reset to the initial empty snapshot. */
export const createPersistenceSyncSlice: StateCreator<
  TabsState,
  [],
  [],
  PersistenceSyncSlice
> = (set, get) => ({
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
  pruneMissingTabs: (existingPaths) => {
    // An empty list is "the tree did not load", not "the vault is empty":
    // pruning on it would close every restored tab and destroy the layout.
    if (existingPaths.length === 0) return;
    const existing = new Set(existingPaths);
    for (const tab of Object.values(get().tabs)) {
      if (tab.path.startsWith("view://")) continue;
      // Dirty bytes live only in the buffer, and a stale tree cannot tell a
      // deleted file from a transient read miss. The editor's own delete
      // reconciliation owns that buffer; only clean, never-written tabs go.
      if (tab.isDirty) continue;
      if (existing.has(tab.path)) continue;
      get().closeTab(tab.id);
    }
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
