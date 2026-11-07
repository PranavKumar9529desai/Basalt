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
      const ephemeralStates = { ...state.ephemeralStates };
      delete ephemeralStates[tabId];

      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return { ...state, tabs };

      const group = leaf.tabGroup;
      const remaining = group.tabIds.filter((id) => id !== tabId);
      const leaves = collectLeaves(state.root);
      const isLastInPane = remaining.length === 0;
      const onlyPane = leaves.length === 1;

      // Closing the last tab of a pane closes the pane itself (ADR-025
      // validation), unless it is the only pane left.
      if (isLastInPane && !onlyPane) {
        const unprunedRoot = removeLeaf(state.root, leaf.id);
        if (!unprunedRoot) return { ...state, tabs };
        const newRoot = healLayoutTree(unprunedRoot);
        const remainingLeaves = collectLeaves(newRoot);
        const activePaneId =
          state.activePaneId === leaf.id
            ? (remainingLeaves[0]?.id ?? state.activePaneId)
            : state.activePaneId;
        return {
          ephemeralStates,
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
        ephemeralStates,
        tabs,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: remaining,
            activeTabId,
            previewTabId:
              l.tabGroup.previewTabId === tabId
                ? null
                : l.tabGroup.previewTabId,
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

      const tabs = { ...state.tabs };
      for (const candidateId of leaf.tabGroup.tabIds) {
        if (candidateId !== tabId) delete tabs[candidateId];
      }
      const ephemeralStates = { ...state.ephemeralStates };
      for (const candidateId of leaf.tabGroup.tabIds) {
        if (candidateId !== tabId) delete ephemeralStates[candidateId];
      }

      return {
        tabs,
        ephemeralStates,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: [tabId],
            activeTabId: tabId,
            previewTabId: l.tabGroup.previewTabId === tabId ? tabId : null,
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
      const keepIds = leaf.tabGroup.tabIds.slice(0, currentIndex + 1);
      const keepSet = new Set(keepIds);

      const tabs = { ...state.tabs };
      for (const candidateId of leaf.tabGroup.tabIds) {
        if (!keepSet.has(candidateId)) delete tabs[candidateId];
      }
      const ephemeralStates = { ...state.ephemeralStates };
      for (const candidateId of leaf.tabGroup.tabIds) {
        if (!keepSet.has(candidateId)) delete ephemeralStates[candidateId];
      }

      return {
        tabs,
        ephemeralStates,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: keepIds,
            activeTabId:
              l.tabGroup.activeTabId && keepSet.has(l.tabGroup.activeTabId)
                ? l.tabGroup.activeTabId
                : tabId,
            previewTabId:
              l.tabGroup.previewTabId && keepSet.has(l.tabGroup.previewTabId)
                ? l.tabGroup.previewTabId
                : null,
          },
        })),
        activePaneId: leaf.id,
        persistVersion: state.persistVersion + 1,
      };
    });
  },
});
