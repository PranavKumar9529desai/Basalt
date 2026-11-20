import type { StateCreator } from "zustand";
import { invoke } from "@workspace/platform";
import { viewStateRegistry } from "@workspace/views";
import type { TabsState } from "../types";
import {
  collectLeaves,
  findLeafByTab,
  mapLeaf,
  healLayoutTree,
  removeLeaf,
} from "../../lib/layoutTree";
import { newTabId } from "../../lib/ids";
import { createEmptyTabModel } from "../../lib/emptyTab";

export interface CloseSlice {
  closeTab: TabsState["closeTab"];
  closeOtherTabs: TabsState["closeOtherTabs"];
  closeTabsToRight: TabsState["closeTabsToRight"];
}

export const createCloseSlice: StateCreator<TabsState, [], [], CloseSlice> = (
  set,
  get,
) => ({
  closeTab: (tabId, options) => {
    const force = options?.force ?? true;
    const currentTab = get().tabs[tabId];
    if (currentTab && (force || !currentTab.isDirty)) {
      const vs = viewStateRegistry.harvest(tabId) ?? currentTab.viewState;
      if (vs && currentTab.path && !currentTab.path.startsWith("view://")) {
        void invoke("save_file_memento", { path: currentTab.path, memento: vs });
      }
    }

    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab) return state;
      if (!force && tab.isDirty) return state;
      const tabs = { ...state.tabs };
      delete tabs[tabId];

      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return { ...state, tabs };

      const group = leaf.tabGroup;
      const remaining = group.tabIds.filter((id) => id !== tabId);
      const leaves = collectLeaves(state.root);
      const isLastInPane = remaining.length === 0;
      const onlyPane = leaves.length === 1;

      // A pane keeps a leaf: closing its last tab replaces the tab with the
      // empty placeholder instead of leaving a tab-less pane.
      if (isLastInPane && onlyPane) {
        const emptyId = newTabId();
        tabs[emptyId] = createEmptyTabModel(emptyId);
        return {
          tabs,
          root: mapLeaf(state.root, leaf.id, (l) => ({
            ...l,
            tabGroup: {
              ...l.tabGroup,
              tabIds: [emptyId],
              activeTabId: emptyId,
            },
          })),
          persistVersion: state.persistVersion + 1,
        };
      }

      // Closing the last tab of a pane closes the pane itself (ADR-043
      // validation), unless it is the only pane left.
      if (isLastInPane) {
        const unprunedRoot = removeLeaf(state.root, leaf.id);
        if (!unprunedRoot) return { ...state, tabs };
        const newRoot = healLayoutTree(unprunedRoot);
        const remainingLeaves = collectLeaves(newRoot);
        const activePaneId =
          state.activePaneId === leaf.id
            ? (remainingLeaves[0]?.id ?? state.activePaneId)
            : state.activePaneId;
        return {
          tabs,
          root: newRoot,
          activePaneId,
          persistVersion: state.persistVersion + 1,
        };
      }

      const removedIndex = group.tabIds.indexOf(tabId);
      const activeTabId =
        group.activeTabId === tabId
          ? (remaining[removedIndex] ?? remaining[removedIndex - 1] ?? null)
          : group.activeTabId;

      return {
        tabs,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: remaining,
            activeTabId,
          },
        })),
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  closeOtherTabs: (tabId) => {
    set((state) => {
      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return state;

      const group = leaf.tabGroup;
      // Pinned tabs survive "close others": pinning is the user's opt-out
      // from bulk closes (Obsidian's close-others behavior).
      const keepIds = group.tabIds.filter(
        (id) => id === tabId || state.tabs[id]?.isPinned,
      );
      const keepSet = new Set(keepIds);
      const tabs = { ...state.tabs };
      for (const candidateId of group.tabIds) {
        if (!keepSet.has(candidateId)) delete tabs[candidateId];
      }

      return {
        tabs,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: keepIds,
            activeTabId: keepSet.has(tabId)
              ? tabId
              : (keepIds[0] ?? null),
          },
        })),
        activePaneId: leaf.id,
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  closeTabsToRight: (tabId) => {
    set((state) => {
      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return state;

      const currentIndex = leaf.tabGroup.tabIds.indexOf(tabId);
      if (currentIndex === -1) return state;
      const keepIds = leaf.tabGroup.tabIds.filter(
        (id, index) => index <= currentIndex || state.tabs[id]?.isPinned,
      );
      const keepSet = new Set(keepIds);

      const tabs = { ...state.tabs };
      for (const candidateId of leaf.tabGroup.tabIds) {
        if (!keepSet.has(candidateId)) delete tabs[candidateId];
      }

      return {
        tabs,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: keepIds,
            activeTabId:
              l.tabGroup.activeTabId && keepSet.has(l.tabGroup.activeTabId)
                ? l.tabGroup.activeTabId
                : tabId,
          },
        })),
        activePaneId: leaf.id,
        persistVersion: state.persistVersion + 1,
      };
    });
  },
});
