import type { StateCreator } from "zustand";
import type { TabId, TabModel, LayoutNode } from "../../types";
import type { TabsState } from "../types";
import { createLeaf } from "../../lib/layoutTree";
import { createEmptyTabModel, createEmptyTabRuntime } from "../../lib/emptyTab";
import { newTabId } from "../../lib/ids";

function buildInitialState() {
  const tabId = newTabId();
  const leaf = createLeaf([tabId]);
  return {
    tabs: { [tabId]: createEmptyTabModel(tabId) } as Record<TabId, TabModel>,
    tabRuntime: { [tabId]: createEmptyTabRuntime() },
    root: leaf as LayoutNode,
    activePaneId: leaf.id,
    closedTabs: [],
    persistVersion: 0,
    dockPersistVersion: 0,
    docks: {},
  };
}

export interface PersistenceSyncSlice {
  pruneMissingTabs: TabsState["pruneMissingTabs"];
  setTabViewState: TabsState["setTabViewState"];
  reset: TabsState["reset"];
}

/** Sync tab state against an external snapshot of the workspace: drop tabs
 * for files that are gone, or reset to the initial empty snapshot. Path
 * repointing is owned by the `repointPaths` seam, not by the store. */
export const createPersistenceSyncSlice: StateCreator<
  TabsState,
  [],
  [],
  PersistenceSyncSlice
> = (set, get) => ({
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
      if (get().tabRuntime[tab.id]?.isDirty) continue;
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
