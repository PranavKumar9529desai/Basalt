import type { StateCreator } from "zustand";
import type { TabsState } from "../types";
import { findLeafByTab, mapLeaf } from "../../lib/layoutTree";

function nowMs() {
  return Date.now();
}

export interface ActivateSlice {
  activateTab: TabsState["activateTab"];
  loadIfDeferred: TabsState["loadIfDeferred"];
  markTabDirty: TabsState["markTabDirty"];
  clearRenameOnOpen: TabsState["clearRenameOnOpen"];
  setTabTitle: TabsState["setTabTitle"];
  setTabViewMode: TabsState["setTabViewMode"];
}

export const createActivateSlice: StateCreator<
  TabsState,
  [],
  [],
  ActivateSlice
> = (set) => ({
  activateTab: (tabId) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab) return state;
      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return state;
      if (
        state.activePaneId === leaf.id &&
        leaf.tabGroup.activeTabId === tabId &&
        !tab.isDeferred
      ) {
        // Re-selecting the active tab still refreshes its MRU timestamp, at
        // most once a second so a click does not rewrite the workspace.
        const timestamp = nowMs();
        if (timestamp - tab.lastAccessedAt < 1000) return state;
        return {
          tabs: {
            ...state.tabs,
            [tabId]: { ...tab, lastAccessedAt: timestamp },
          },
        };
      }
      return {
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: { ...l.tabGroup, activeTabId: tabId },
        })),
        activePaneId: leaf.id,
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, lastAccessedAt: nowMs(), isDeferred: false },
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },
  loadIfDeferred: (tabId) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab || !tab.isDeferred) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, isDeferred: false },
        },
      };
    });
  },

  markTabDirty: (tabId, isDirty) => {
    set((state) => {
      const targetTab = state.tabs[tabId];
      if (!targetTab) return state;
      const targetPath = targetTab.path;
      if (!targetPath) {
        if (targetTab.isDirty === isDirty) return state;
        return {
          tabs: {
            ...state.tabs,
            [tabId]: { ...targetTab, isDirty },
          },
        };
      }
      let changed = false;
      const nextTabs = { ...state.tabs };
      for (const [id, tab] of Object.entries(state.tabs)) {
        if (tab.path === targetPath && tab.isDirty !== isDirty) {
          nextTabs[id] = { ...tab, isDirty };
          changed = true;
        }
      }
      return changed ? { tabs: nextTabs } : state;
    });
  },

  clearRenameOnOpen: (tabId) => {
    set((state) => {
      const targetTab = state.tabs[tabId];
      if (!targetTab?.renameOnOpen) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: { ...targetTab, renameOnOpen: undefined },
        },
      };
    });
  },

  setTabTitle: (tabId, title) => {
    set((state) => {
      const targetTab = state.tabs[tabId];
      if (!targetTab) return state;
      const targetPath = targetTab.path;
      if (!targetPath) {
        if (targetTab.title === title) return state;
        return {
          tabs: {
            ...state.tabs,
            [tabId]: { ...targetTab, title },
          },
          persistVersion: state.persistVersion + 1,
        };
      }
      let changed = false;
      const nextTabs = { ...state.tabs };
      for (const [id, tab] of Object.entries(state.tabs)) {
        if (tab.path === targetPath && tab.title !== title) {
          nextTabs[id] = { ...tab, title };
          changed = true;
        }
      }
      return changed
        ? { tabs: nextTabs, persistVersion: state.persistVersion + 1 }
        : state;
    });
  },

  setTabViewMode: (tabId, mode) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab || tab.viewType !== "markdown" || tab.viewMode === mode) {
        return state;
      }
      return {
        tabs: { ...state.tabs, [tabId]: { ...tab, viewMode: mode } },
        persistVersion: state.persistVersion + 1,
      };
    });
  },
});
