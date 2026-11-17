import type { StateCreator } from "zustand";
import type { TabId } from "../../types";
import type { TabsState } from "../types";
import { findLeaf } from "../../lib/layoutTree";
import { appliedHistoryEntry } from "../../lib/tabEntry";

function nowMs() {
  return Date.now();
}

function resolveActiveTabId(
  state: TabsState,
  explicitTabId?: TabId,
): TabId | null {
  if (explicitTabId) return explicitTabId;
  const leaf = findLeaf(state.root, state.activePaneId);
  return leaf?.tabGroup.activeTabId ?? null;
}

export interface NavigationSlice {
  navigateBack: TabsState["navigateBack"];
  navigateForward: TabsState["navigateForward"];
  navigateToHistoryIndex: TabsState["navigateToHistoryIndex"];
}

export const createNavigationSlice: StateCreator<
  TabsState,
  [],
  [],
  NavigationSlice
> = (set) => ({
  navigateBack: (explicitTabId) => {
    set((state) => {
      const tabId = resolveActiveTabId(state, explicitTabId);
      if (!tabId) return state;
      const tab = state.tabs[tabId];
      if (!tab || !tab.history || (tab.historyIndex ?? 0) <= 0) {
        return state;
      }
      return {
        tabs: {
          ...state.tabs,
          [tabId]: appliedHistoryEntry(
            tab,
            (tab.historyIndex ?? 0) - 1,
            nowMs(),
          ),
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  navigateForward: (explicitTabId) => {
    set((state) => {
      const tabId = resolveActiveTabId(state, explicitTabId);
      if (!tabId) return state;
      const tab = state.tabs[tabId];
      if (
        !tab ||
        !tab.history ||
        (tab.historyIndex ?? 0) >= tab.history.length - 1
      ) {
        return state;
      }
      return {
        tabs: {
          ...state.tabs,
          [tabId]: appliedHistoryEntry(
            tab,
            (tab.historyIndex ?? 0) + 1,
            nowMs(),
          ),
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  navigateToHistoryIndex: (tabId, index) => {
    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab || !tab.history || index < 0 || index >= tab.history.length) {
        return state;
      }
      if (tab.historyIndex === index) return state;
      return {
        tabs: {
          ...state.tabs,
          [tabId]: appliedHistoryEntry(tab, index, nowMs()),
        },
        persistVersion: state.persistVersion + 1,
      };
    });
  },
});
