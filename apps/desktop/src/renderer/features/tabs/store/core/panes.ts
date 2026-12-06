import { viewStateRegistry } from "@workspace/views";
import type { StateCreator } from "zustand";
import type { TabId } from "../../types";
import type { TabsState } from "../types";
import { emitOutgoingFileViewState } from "../../lib/viewStateExit";
import {
  collectLeaves,
  findLeaf,
  findLeafByTab,
  findSplit,
  healLayoutTree,
  mapLeaf,
  mapSplit,
  removeLeaf,
  splitLeaf,
} from "../../lib/layoutTree";
import { captureDeactivatedTabViewState, cloneTabForSplit } from "../../lib/tabEntry";
import { createEmptyTabModel, createEmptyTabRuntime } from "../../lib/emptyTab";
import { DEFAULT_TAB_RUNTIME, pruneTabRuntime } from "../../lib/tabRuntime";
import { newTabId } from "../../lib/ids";
import {
  appendClosedTabs,
  closedTabRecords,
} from "../../lib/closedTabs";

function nowMs() {
  return Date.now();
}

export interface PanesSlice {
  moveTabWithinPane: TabsState["moveTabWithinPane"];
  moveTabToPane: TabsState["moveTabToPane"];
  moveTabToNewPane: TabsState["moveTabToNewPane"];
  setStackedTabs: TabsState["setStackedTabs"];
  toggleStackedTabs: TabsState["toggleStackedTabs"];
  splitEmptyPane: TabsState["splitEmptyPane"];
  splitActivePane: TabsState["splitActivePane"];
  closePane: TabsState["closePane"];
  activatePane: TabsState["activatePane"];
  resizeSplit: TabsState["resizeSplit"];
}

export const createPanesSlice: StateCreator<TabsState, [], [], PanesSlice> = (
  set,
  get,
) => ({
  setStackedTabs: (stacked, paneId) => {
    set((state) => {
      const targetId = paneId ?? state.activePaneId;
      const leaf = findLeaf(state.root, targetId);
      if (!leaf || Boolean(leaf.tabGroup.isStacked) === stacked) return state;
      return {
        root: mapLeaf(state.root, targetId, (current) => ({
          ...current,
          tabGroup: { ...current.tabGroup, isStacked: stacked },
        })),
        persistVersion: state.persistVersion + 1,
      };
    });
  },
  toggleStackedTabs: (paneId) => {
    const state = get();
    const leaf = findLeaf(state.root, paneId ?? state.activePaneId);
    if (leaf) state.setStackedTabs(!leaf.tabGroup.isStacked, leaf.id);
  },
  moveTabWithinPane: (fromIndex, toIndex, paneId) => {
    set((state) => {
      const targetId = paneId ?? state.activePaneId;
      const leaf = findLeaf(state.root, targetId);
      if (!leaf) return state;
      const tabIds = leaf.tabGroup.tabIds;
      if (
        fromIndex < 0 ||
        fromIndex >= tabIds.length ||
        toIndex < 0 ||
        toIndex >= tabIds.length ||
        fromIndex === toIndex
      ) {
        return state;
      }
      const next = [...tabIds];
      const [moved] = next.splice(fromIndex, 1);
      const insertIndex = Math.max(0, Math.min(toIndex, next.length));
      next.splice(insertIndex, 0, moved);
      return {
        root: mapLeaf(state.root, targetId, (l) => ({
          ...l,
          tabGroup: { ...l.tabGroup, tabIds: next },
        })),
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  moveTabToPane: (tabId, targetPaneId, insertIndex) => {
    set((state) => {
      const tab = state.tabs[tabId];
      const sourceLeaf = findLeafByTab(state.root, tabId);
      const targetLeaf = findLeaf(state.root, targetPaneId);
      if (!tab || !targetLeaf) return state;
      if (sourceLeaf?.id === targetLeaf.id) return state;

      let root = state.root;

      // Remove from the source pane's group.
      if (sourceLeaf) {
        const sourceTabIds = sourceLeaf.tabGroup.tabIds;
        const remaining = sourceTabIds.filter((id) => id !== tabId);
        const removedIndex = sourceTabIds.indexOf(tabId);
        const activeTabId =
          sourceLeaf.tabGroup.activeTabId === tabId
            ? (remaining[removedIndex] ?? remaining[removedIndex - 1] ?? null)
            : sourceLeaf.tabGroup.activeTabId;
        root = mapLeaf(root, sourceLeaf.id, (l) => ({
          ...l,
          tabGroup: {
            ...l.tabGroup,
            tabIds: remaining,
            activeTabId,
          },
        }));
        // A pane never stays tab-less: moving its last tab out closes it.
        if (remaining.length === 0) {
          const pruned = removeLeaf(root, sourceLeaf.id);
          if (pruned) root = healLayoutTree(pruned);
        }
      }

      // Insert into the target group at the requested slot.
      const targetTabIds = targetLeaf.tabGroup.tabIds;
      const index =
        insertIndex === undefined
          ? targetTabIds.length
          : Math.max(0, Math.min(insertIndex, targetTabIds.length));
      const targetNext = [...targetTabIds];
      targetNext.splice(index, 0, tabId);
      root = mapLeaf(root, targetLeaf.id, (l) => ({
        ...l,
        tabGroup: { ...l.tabGroup, tabIds: targetNext, activeTabId: tabId },
      }));
      let nextTabs = captureDeactivatedTabViewState(
        state.tabs,
        targetLeaf.tabGroup.activeTabId,
        tabId,
      );
      if (sourceLeaf?.tabGroup.activeTabId === tabId) {
        nextTabs = captureDeactivatedTabViewState(nextTabs, tabId);
      }
      const movedTab = nextTabs[tabId] ?? tab;
      return {
        root,
        tabs: {
          ...nextTabs,
          [tabId]: { ...movedTab, lastAccessedAt: nowMs() },
        },
        activePaneId: targetLeaf.id,
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  moveTabToNewPane: (tabId, paneId, direction, placement = "after") => {
    set((state) => {
      const tab = state.tabs[tabId];
      const sourceLeaf = findLeafByTab(state.root, tabId);
      const targetLeaf = findLeaf(state.root, paneId);
      if (!tab || !sourceLeaf || !targetLeaf) return state;

      // Remove from the source pane's group.
      const sourceTabIds = sourceLeaf.tabGroup.tabIds;
      const remaining = sourceTabIds.filter((id) => id !== tabId);
      const removedIndex = sourceTabIds.indexOf(tabId);
      const activeTabId =
        sourceLeaf.tabGroup.activeTabId === tabId
          ? (remaining[removedIndex] ?? remaining[removedIndex - 1] ?? null)
          : sourceLeaf.tabGroup.activeTabId;
      // Split first, then empty the source group: the new leaf owns the tab,
      // and a source pane left with no tabs is removed rather than rendered
      // as a dead pane.
      const split = splitLeaf(
        state.root,
        targetLeaf.id,
        direction,
        [tabId],
        placement,
      );
      let root = mapLeaf(split.root, sourceLeaf.id, (l) => ({
        ...l,
        tabGroup: {
          ...l.tabGroup,
          tabIds: remaining,
          activeTabId,
        },
      }));
      if (remaining.length === 0 && sourceLeaf.id !== split.newLeafId) {
        const pruned = removeLeaf(root, sourceLeaf.id);
        if (pruned) root = healLayoutTree(pruned);
      }
      return {
        root,
        tabs: {
          ...state.tabs,
          [tabId]: { ...tab, lastAccessedAt: nowMs() },
        },
        activePaneId: split.newLeafId,
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  splitEmptyPane: (direction) => {
    const state = get();
    if (!findLeaf(state.root, state.activePaneId)) return null;
    const anchorId = newTabId();
    // Pinned so a fixture open cannot repoint the anchor: it is the pane's
    // identity, and closing the last fixture keeps the bench pane alive.
    const anchor = { ...createEmptyTabModel(anchorId), isPinned: true };
    const split = splitLeaf(state.root, state.activePaneId, direction, [anchorId]);
    if (split.newLeafId === state.activePaneId) return null;
    set((current) => ({
      tabs: { ...current.tabs, [anchorId]: anchor },
      tabRuntime: { ...current.tabRuntime, [anchorId]: createEmptyTabRuntime() },
      root: split.root,
      activePaneId: split.newLeafId,
      persistVersion: current.persistVersion + 1,
    }));
    return split.newLeafId;
  },

  splitActivePane: (direction) => {
    const sourceLeaf = findLeaf(get().root, get().activePaneId);
    const sourceTabId = sourceLeaf?.tabGroup.activeTabId;
    const sourceTab = sourceTabId ? get().tabs[sourceTabId] : undefined;

    // Match Obsidian: split commands are no-ops when no tab is active.
    // Splitting an empty pane produces a meaningless empty sibling that
    // persists across sessions — the source of the "two splits on boot"
    // regression.
    if (!sourceTab) return;

    set((state) => {
      let tabs = state.tabs;
      let tabRuntime = state.tabRuntime;
      let newTabIds: TabId[] = [];

      if (sourceTab) {
        const { model: clone, runtime: cloneRuntime } = cloneTabForSplit(sourceTab);
        tabs = { ...state.tabs, [clone.id]: clone };
        tabRuntime = { ...state.tabRuntime, [clone.id]: cloneRuntime };
        newTabIds = [clone.id];
      }

      const result = splitLeaf(
        state.root,
        state.activePaneId,
        direction,
        newTabIds,
      );
      return {
        tabs,
        tabRuntime,
        root: result.root,
        activePaneId: result.newLeafId,
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  closePane: (paneId) => {
    set((state) => {
      // Don't close if it's the last pane
      const leaves = collectLeaves(state.root);
      if (leaves.length <= 1) return state;

      const targetLeaf = leaves.find((leaf) => leaf.id === paneId);
      const newRoot = removeLeaf(state.root, paneId);
      if (!newRoot) return state; // should never happen (last pane guard)

      // The pane's tabs close with it.
      const tabs = { ...state.tabs };
      const closedTabs = appendClosedTabs(
        state.closedTabs,
        targetLeaf
          ? closedTabRecords(state.tabs, state.tabRuntime, targetLeaf.tabGroup.tabIds)
          : [],
      );
      if (targetLeaf) {
        for (const tabId of targetLeaf.tabGroup.tabIds) {
          const closing = state.tabs[tabId];
          if (closing) {
            const vs = viewStateRegistry.harvest(tabId) ?? closing.viewState;
            emitOutgoingFileViewState(closing.path, vs);
          }
          delete tabs[tabId];
        }
      }

      // If the active pane closed, activate the first remaining leaf.
      const remaining = collectLeaves(newRoot);
      const activePaneId =
        state.activePaneId === paneId
          ? (remaining[0]?.id ?? state.activePaneId)
          : state.activePaneId;

      return {
        tabs,
        tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
        closedTabs,
        root: newRoot,
        activePaneId,
        persistVersion: state.persistVersion + 1,
      };
    });
  },

  activatePane: (paneId) => {
    set((state) => {
      const leaf = findLeaf(state.root, paneId);
      const activeTabId = leaf?.tabGroup.activeTabId;
      const activeTab = activeTabId ? state.tabs[activeTabId] : undefined;
      const activeRuntime = activeTabId
        ? (state.tabRuntime[activeTabId] ?? DEFAULT_TAB_RUNTIME)
        : undefined;
      const timestamp = nowMs();
      // Focusing a pane makes its active tab the most recent navigation
      // candidate (Obsidian updates activeTime on setActiveLeaf).
      const touchRuntime =
        activeTab && activeRuntime && timestamp - activeRuntime.lastAccessedAt >= 1000
          ? {
              ...state.tabRuntime,
              [activeTab.id]: { ...activeRuntime, lastAccessedAt: timestamp },
            }
          : state.tabRuntime;
      if (state.activePaneId === paneId && touchRuntime === state.tabRuntime) return state;
      return {
        activePaneId: paneId,
        ...(touchRuntime !== state.tabRuntime ? { tabRuntime: touchRuntime } : {}),
      };
    });
  },

  resizeSplit: (splitPaneId, sizes) => {
    set((state) => {
      const split = findSplit(state.root, splitPaneId);
      if (!split) return state;
      if (sizes.length !== split.children.length) return state;

      // Guard against NaN / non-finite values (a drag could hand us garbage).
      const valid = sizes.every(
        (n) => typeof n === "number" && Number.isFinite(n) && n > 0,
      );
      if (!valid) return state;

      const total = sizes.reduce((sum, n) => sum + n, 0);
      const normalized = sizes.map((n) => n / total);

      return {
        root: mapSplit(state.root, splitPaneId, (s) => ({
          ...s,
          children: s.children.map((child, i) => ({
            ...child,
            size: normalized[i],
          })),
        })),
        persistVersion: state.persistVersion + 1,
      };
    });
  },
});
