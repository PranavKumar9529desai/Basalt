import { viewRegistry } from "@workspace/views";
import type { StateCreator } from "zustand";
import type { TabsState } from "../types";
import {
  findLeaf,
  findLeafByTab,
  mapLeaf,
  splitLeaf,
} from "../../lib/layoutTree";
import { newTabId } from "../../lib/ids";
import { createEmptyTabModel, createEmptyTabRuntime, isEmptyTab } from "../../lib/emptyTab";
import { pruneTabRuntime } from "../../lib/tabRuntime";
import {
  captureDeactivatedTabViewState,
  cloneTabForSplit,
  historyEntryFor,
  newTabModel,
  repointedTab,
} from "../../lib/tabEntry";
import {
  applyTabEntry,
  insertAfterActive,
  nowMs,
  reconcileIncoming,
  resolveInsertPaneId,
  resolveNavigationLeaf,
  reusableEmptyTab,
} from "./openHelpers";

export interface OpenSlice {
  openTab: TabsState["openTab"];
  duplicateTab: TabsState["duplicateTab"];
  navigateActiveTab: TabsState["navigateActiveTab"];
  navigateTab: TabsState["navigateTab"];
  openInNewPane: TabsState["openInNewPane"];
  newEmptyTab: TabsState["newEmptyTab"];
  openView: TabsState["openView"];
}

export const createOpenSlice: StateCreator<TabsState, [], [], OpenSlice> = (
  set,
  get,
) => ({
  openTab: (note, options) => {
    const activate = options?.activate ?? true;
    const timestamp = nowMs();
    const state = get();
    const paneId =
      resolveInsertPaneId(state.root, state.activePaneId) ??
      state.activePaneId;

    // Obsidian's createLeafInTabGroup reuses the most recent empty leaf
    // instead of stacking another placeholder beside it.
    const empty = reusableEmptyTab(state, paneId);
    if (empty) {
      const entry = historyEntryFor(note, timestamp, empty, false);
      set((s) => {
        const current = s.tabs[empty.id];
        if (!current) return s;
        return {
          ...applyTabEntry(
            s,
            empty.id,
            repointedTab(current, s.tabRuntime[empty.id], entry, note, timestamp),
          ),
          root: activate
            ? mapLeaf(s.root, paneId, (leaf) => ({
                ...leaf,
                tabGroup: { ...leaf.tabGroup, activeTabId: empty.id },
              }))
            : s.root,
          activePaneId: paneId,
          persistVersion: s.persistVersion + 1,
        };
      });
      return empty.id;
    }

    const tabId = newTabId();
    set((s) => {
      const targetLeaf = findLeaf(s.root, paneId);
      const baseTabs = activate
        ? captureDeactivatedTabViewState(
            s.tabs,
            targetLeaf?.tabGroup.activeTabId,
            tabId,
          )
        : s.tabs;
      const created = newTabModel(tabId, note, timestamp);
      const tabs = { ...baseTabs, [tabId]: created.model };
      const tabRuntime = { ...s.tabRuntime, [tabId]: created.runtime };
      const root = mapLeaf(s.root, paneId, (leaf) => {
        const group = leaf.tabGroup;
        const index = insertAfterActive(group.tabIds, group.activeTabId);
        const tabIds = [
          ...group.tabIds.slice(0, index),
          tabId,
          ...group.tabIds.slice(index),
        ];
        return {
          ...leaf,
          tabGroup: {
            ...group,
            tabIds,
            activeTabId: activate ? tabId : group.activeTabId,
          },
        };
      });
      return {
        tabs,
        tabRuntime,
        root,
        activePaneId: paneId,
        persistVersion: s.persistVersion + 1,
      };
    });
    return tabId;
  },

  duplicateTab: (tabId) => {
    const state = get();
    const source = state.tabs[tabId];
    const leaf = source ? findLeafByTab(state.root, tabId) : null;
    if (!source || !leaf) return null;
    const { model: clone, runtime: cloneRuntime } = cloneTabForSplit(source);
    const tabIds = leaf.tabGroup.tabIds;
    const index = tabIds.indexOf(tabId) + 1;
    set((current) => {
      const baseTabs = captureDeactivatedTabViewState(
        current.tabs,
        leaf.tabGroup.activeTabId,
        clone.id,
      );
      return {
        tabs: { ...baseTabs, [clone.id]: clone },
        tabRuntime: { ...current.tabRuntime, [clone.id]: cloneRuntime },
        root: mapLeaf(current.root, leaf.id, (target) => ({
          ...target,
          tabGroup: {
            ...target.tabGroup,
            tabIds: [
              ...tabIds.slice(0, index),
              clone.id,
              ...tabIds.slice(index),
            ],
            activeTabId: clone.id,
          },
        })),
        activePaneId: leaf.id,
        persistVersion: current.persistVersion + 1,
      };
    });
    return clone.id;
  },

  navigateActiveTab: (note) => {
    let state = get();

    // ADR-090: an in-place open activates the note wherever it is already
    // open; explicit `tab`/`split` opens are the only ones that duplicate it.
    const existing = Object.values(state.tabs).find(
      (tab) => tab.path === note.path,
    );
    if (existing) {
      if (findLeafByTab(state.root, existing.id)) {
        reconcileIncoming(set, existing.id, note, true);
        return existing.id;
      }
      // Orphan (no pane references it): drop it and continue to a fresh open.
      set((s) => {
        const tabs = { ...s.tabs };
        delete tabs[existing.id];
        return {
          tabs,
          tabRuntime: pruneTabRuntime(s.tabRuntime, tabs),
          persistVersion: s.persistVersion + 1,
        };
      });
      state = get();
    }

    const target = resolveNavigationLeaf(state);
    if (!target) return get().openTab(note);

    const leaf = findLeaf(state.root, target.leafId);
    if (!leaf) return get().openTab(note);

    const timestamp = nowMs();
    const tab = state.tabs[target.tabId];
    if (!tab) return get().openTab(note);
    const entry = historyEntryFor(note, timestamp, tab, false);
    set((s) => {
      const current = s.tabs[target.tabId];
      if (!current) return s;
      return {
        ...applyTabEntry(
          s,
          target.tabId,
          repointedTab(current, s.tabRuntime[target.tabId], entry, note, timestamp),
        ),
        activePaneId: leaf.id,
        persistVersion: s.persistVersion + 1,
      };
    });
    return target.tabId;
  },

  navigateTab: (tabId, note) => {
    const state = get();
    const leaf = findLeafByTab(state.root, tabId);
    const current = state.tabs[tabId];
    if (!leaf || !current) return get().openTab(note);

    const timestamp = nowMs();
    const entry = historyEntryFor(note, timestamp, current, false);
    set((s) => {
      const target = s.tabs[tabId];
      if (!target) return s;
      const baseTabs = captureDeactivatedTabViewState(
        s.tabs,
        leaf.tabGroup.activeTabId,
        tabId,
      );
      const repointed = repointedTab(
        target,
        s.tabRuntime[tabId],
        entry,
        note,
        timestamp,
      );
      return {
        tabs: { ...baseTabs, [tabId]: repointed.model },
        tabRuntime: { ...s.tabRuntime, [tabId]: repointed.runtime },
        root: mapLeaf(s.root, leaf.id, (l) => ({
          ...l,
          tabGroup: { ...l.tabGroup, activeTabId: tabId },
        })),
        activePaneId: leaf.id,
        persistVersion: s.persistVersion + 1,
      };
    });
    return tabId;
  },

  openInNewPane: (note, direction = "horizontal") => {
    const tabId = newTabId();
    set((state) => {
      const timestamp = nowMs();
      const paneId =
        resolveInsertPaneId(state.root, state.activePaneId) ??
        state.activePaneId;
      if (!findLeaf(state.root, paneId)) return state;
      // A fresh empty leaf, not a clone of the active tab: cloning belongs
      // only to the explicit "Split right/down" command.
      const split = splitLeaf(state.root, paneId, direction, [], "after");
      const root = mapLeaf(split.root, split.newLeafId, (leaf) => ({
        ...leaf,
        tabGroup: {
          ...leaf.tabGroup,
          tabIds: [tabId],
          activeTabId: tabId,
        },
      }));
      return {
        ...applyTabEntry(state, tabId, newTabModel(tabId, note, timestamp)),
        root,
        activePaneId: split.newLeafId,
        persistVersion: state.persistVersion + 1,
      };
    });
    return tabId;
  },

  newEmptyTab: (paneId) => {
    const state = get();
    const targetPane =
      paneId ??
      resolveInsertPaneId(state.root, state.activePaneId) ??
      state.activePaneId;
    const leaf = findLeaf(state.root, targetPane);
    const existing = leaf?.tabGroup.tabIds
      .map((id) => state.tabs[id])
      .find((tab) => tab && isEmptyTab(tab));
    if (existing) {
      get().activateTab(existing.id);
      return existing.id;
    }

    const tabId = newTabId();
    set((s) => {
      const timestamp = nowMs();
      const target = findLeaf(s.root, targetPane);
      if (!target) return s;
      const group = target.tabGroup;
      const index = insertAfterActive(group.tabIds, group.activeTabId);
      const tabIds = [
        ...group.tabIds.slice(0, index),
        tabId,
        ...group.tabIds.slice(index),
      ];
      const baseTabs = captureDeactivatedTabViewState(
        s.tabs,
        group.activeTabId,
        tabId,
      );
      return {
        tabs: {
          ...baseTabs,
          [tabId]: createEmptyTabModel(tabId, timestamp),
        },
        tabRuntime: {
          ...s.tabRuntime,
          [tabId]: createEmptyTabRuntime(timestamp),
        },
        root: mapLeaf(s.root, targetPane, (current) => ({
          ...current,
          tabGroup: {
            ...current.tabGroup,
            tabIds,
            activeTabId: tabId,
          },
        })),
        activePaneId: targetPane,
        persistVersion: s.persistVersion + 1,
      };
    });
    return tabId;
  },

  openView: (viewType, options) => {
    if (viewType === "empty") return get().newEmptyTab();
    const activate = options?.activate ?? true;
    const path = options?.path ?? `view://${viewType}`;
    const reuse = options?.mode !== "new-tab";
    if (reuse) {
      const existing = Object.values(get().tabs).find((tab) => tab.path === path);
      if (existing) {
        if (!findLeafByTab(get().root, existing.id)) {
          set((state) => {
            const tabs = { ...state.tabs };
            delete tabs[existing.id];
            return {
              tabs,
              tabRuntime: pruneTabRuntime(state.tabRuntime, tabs),
              persistVersion: state.persistVersion + 1,
            };
          });
        } else {
          if (activate) get().activateTab(existing.id);
          return existing.id;
        }
      }
    }

    const title = options?.title ?? viewRegistry.get(viewType)?.name ?? viewType;
    return get().openTab(
      {
        path,
        title,
        viewType,
        viewState: options?.viewState,
        focusOnOpen: false,
      },
      { activate },
    );
  },
});
