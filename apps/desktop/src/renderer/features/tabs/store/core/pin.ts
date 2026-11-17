import type { StateCreator } from "zustand";
import type { TabsState } from "../types";

export interface PinSlice {
  pinTab: TabsState["pinTab"];
  unpinTab: TabsState["unpinTab"];
  togglePinTab: TabsState["togglePinTab"];
}

export const createPinSlice: StateCreator<TabsState, [], [], PinSlice> = (
  set,
  get,
) => ({
  pinTab: (tabId) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab || tab.isPinned) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, isPinned: true },
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  unpinTab: (tabId) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab || !tab.isPinned) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, isPinned: false },
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  togglePinTab: (tabId) => {
    const tab = get().tabs[tabId];
    if (!tab) return;
    if (tab.isPinned) {
      get().unpinTab(tabId);
    } else {
      get().pinTab(tabId);
    }
  },
});
