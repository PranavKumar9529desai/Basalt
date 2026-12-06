import type { StateCreator } from "zustand";
import { viewStateRegistry } from "@workspace/views";
import type { TabsState } from "../types";
import {
  collectLeaves,
  findLeaf,
  findLeafByTab,
  mapLeaf,
  healLayoutTree,
  removeLeaf,
} from "../../lib/layoutTree";
import { newTabId } from "../../lib/ids";
import { createEmptyTabModel, createEmptyTabRuntime, isEmptyTab } from "../../lib/emptyTab";
import { pruneTabRuntime } from "../../lib/tabRuntime";
import { emitOutgoingFileViewState } from "../../lib/viewStateExit";
import {
  appendClosedTabs,
  closedTabFrom,
  closedTabRecords,
} from "../../lib/closedTabs";

/** Records the tabs a bulk close removes, then appends them to the history. */
function recordClosedTabIds(
  closedTabs: TabsState["closedTabs"],
  tabs: TabsState["tabs"],
  tabRuntime: TabsState["tabRuntime"],
  ids: readonly string[],
): TabsState["closedTabs"] {
  return appendClosedTabs(closedTabs, closedTabRecords(tabs, tabRuntime, ids));
}

export interface CloseSlice {
  closeTab: TabsState["closeTab"];
  closeAllTabs: TabsState["closeAllTabs"];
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
    const currentRuntime = get().tabRuntime[tabId];
    if (!currentTab) return;
    const harvested = viewStateRegistry.harvest(tabId);
    const vs = harvested ?? currentTab.viewState;
    const record = closedTabFrom(currentTab, currentRuntime, harvested);
    if (force || !currentRuntime?.isDirty) {
      emitOutgoingFileViewState(currentTab.path, vs);
    }

    set((state) => {
      const tab = state.tabs[tabId];
      if (!tab) return state;
      if (!force && state.tabRuntime[tabId]?.isDirty) return state;
      const tabs = { ...state.tabs };
      delete tabs[tabId];
      const closedTabs = record
        ? appendClosedTabs(state.closedTabs, [record])
        : state.closedTabs;

      const leaf = findLeafByTab(state.root, tabId);
      if (!leaf) return { ...state, tabs, closedTabs };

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
          tabRuntime: {
            ...pruneTabRuntime(state.tabRuntime, tabs),
            [emptyId]: createEmptyTabRuntime(),
          },
          closedTabs,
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
          tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
          closedTabs,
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
        tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
        closedTabs,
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

  closeAllTabs: (paneId) => {
    const state = get();
    const leaf = findLeaf(state.root, paneId ?? state.activePaneId);
    if (!leaf) return;
    // Reuse closeTab so each close records the tab, harvests its view state,
    // and lets the last-tab path heal the layout tree.
    for (const tabId of leaf.tabGroup.tabIds) {
      const tab = get().tabs[tabId];
      if (!tab || tab.isPinned || isEmptyTab(tab)) continue;
      get().closeTab(tabId, { force: true });
    }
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
        if (!keepSet.has(candidateId)) {
          const closing = state.tabs[candidateId];
          if (closing) {
            const vs = viewStateRegistry.harvest(candidateId) ?? closing.viewState;
            emitOutgoingFileViewState(closing.path, vs);
          }
          delete tabs[candidateId];
        }
      }
      const closedTabs = recordClosedTabIds(
        state.closedTabs,
        state.tabs,
        state.tabRuntime,
        group.tabIds.filter((id) => !keepSet.has(id)),
      );

      return {
        tabs,
        tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
        closedTabs,
        root: mapLeaf(state.root, leaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: keepIds,
            activeTabId: keepSet.has(tabId) ? tabId : (keepIds[0] ?? null),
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
        if (!keepSet.has(candidateId)) {
          const closing = state.tabs[candidateId];
          if (closing) {
            const vs = viewStateRegistry.harvest(candidateId) ?? closing.viewState;
            emitOutgoingFileViewState(closing.path, vs);
          }
          delete tabs[candidateId];
        }
      }
      const closedTabs = recordClosedTabIds(
        state.closedTabs,
        state.tabs,
        state.tabRuntime,
        leaf.tabGroup.tabIds.filter((id) => !keepSet.has(id)),
      );

      return {
        tabs,
        tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
        closedTabs,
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
