import type { StateCreator } from "zustand";
import { ROOT_PANE_ID } from "../lib/constants";
import type {
  LegacyFlatPaneId,
  LegacyFlatPane,
  TabId,
  TabModel,
  PaneId,
  LayoutNode,
  TabGroup,
  DockState,
  SerializedDockState,
  SerializedLayoutNodeV2,
  SerializedTab,
} from "../types";
import type { ViewSide } from "@workspace/views";
import type { TabsState } from "./types";
import { baseDockState, sanitizeDockState } from "./core/docks";
import {
  serializeNode,
  deserializeNode,
  createLeaf,
  mapLeaves,
  collectLeaves,
  healLayoutTree,
} from "../lib/layoutTree";
import { restoredViewType } from "../lib/restoreViewType";
import { createEmptyTabModel } from "../lib/emptyTab";
import { newTabId } from "../lib/ids";

const HISTORY_LIMIT = 20;

/** Resolve persisted docks for both sides, rebuilding registry defaults for
 * absent sides (upgrade path: old snapshots carry no `docks` field). */
function resolveDocks(
  saved?: Partial<Record<ViewSide, SerializedDockState>>,
): Partial<Record<ViewSide, DockState>> {
  const docks: Partial<Record<ViewSide, DockState>> = {};
  for (const side of ["left", "right"] as const) {
    const value = saved?.[side];
    docks[side] = value ? sanitizeDockState(value) : baseDockState(side);
  }
  return docks;
}

/** Drop references to tabs no longer present in the `tabs` map. */
function sanitizeTabGroup(
  group: TabGroup,
  tabs: Record<TabId, TabModel>,
): TabGroup {
  const tabIds = group.tabIds.filter((id) => Boolean(tabs[id]));
  return {
    ...group,
    tabIds,
    activeTabId:
      group.activeTabId && tabs[group.activeTabId]
        ? group.activeTabId
        : (tabIds[tabIds.length - 1] ?? null),
  };
}

/** A pane owns at least one tab: replace a tab-less leaf with the empty view. */
function withEmptyLeaves(
  root: LayoutNode,
  tabs: Record<TabId, TabModel>,
): LayoutNode {
  return mapLeaves(root, (leaf) => {
    if (leaf.tabGroup.tabIds.length > 0) return leaf;
    const id = newTabId();
    tabs[id] = createEmptyTabModel(id);
    return {
      ...leaf,
      tabGroup: { ...leaf.tabGroup, tabIds: [id], activeTabId: id },
    };
  });
}

/** Serialized tabs are normalized once, for every snapshot version. */
function hydrateTab(tab: SerializedTab): TabModel {
  const viewType = restoredViewType(tab.path, tab.viewType ?? "markdown");
  const viewMode =
    tab.viewMode === "reading" ? ("reading" as const) : ("edit" as const);
  const rawHistory =
    tab.history && tab.history.length > 0
      ? tab.history
      : [
          {
            path: tab.path,
            title: tab.title,
            viewType,
            viewMode,
            timestamp: tab.lastAccessedAt ?? tab.createdAt ?? Date.now(),
          },
        ];
  const drop = Math.max(0, rawHistory.length - HISTORY_LIMIT);
  const history = rawHistory.slice(drop);
  const rawIndex =
    typeof tab.historyIndex === "number"
      ? tab.historyIndex
      : rawHistory.length - 1;
  const historyIndex = Math.max(
    0,
    Math.min(history.length - 1, rawIndex - drop),
  );

  return {
    id: tab.id,
    path: tab.path,
    title: tab.title,
    viewType,
    viewMode,
    isPinned: tab.isPinned === true,
    isDirty: tab.isDirty === true,
    createdAt: tab.createdAt,
    lastAccessedAt: tab.lastAccessedAt,
    history,
    historyIndex,
    viewState: tab.viewState,
  };
}

function findLeafById(node: LayoutNode, id: PaneId): LayoutNode | null {
  if (node.id === id) return node;
  if (node.type === "leaf") return null;
  for (const child of node.children) {
    const found = findLeafById(child, id);
    if (found) return found;
  }
  return null;
}

function firstLeafId(node: LayoutNode): PaneId | null {
  if (node.type === "leaf") return node.id;
  for (const child of node.children) {
    const found = firstLeafId(child);
    if (found) return found;
  }
  return null;
}

/** Deferred marks every tab the user cannot currently see (Obsidian mounts
 * only visible leaves); hidden tabs mount on activation. */
function markDeferred(
  root: LayoutNode,
  tabs: Record<TabId, TabModel>,
): void {
  const visible = new Set<TabId>();
  for (const leaf of collectLeaves(root)) {
    if (leaf.tabGroup.activeTabId) visible.add(leaf.tabGroup.activeTabId);
  }
  for (const tab of Object.values(tabs)) {
    tab.isDeferred = !visible.has(tab.id);
  }
}

export interface PersistenceSlice {
  toWorkspaceSnapshot: TabsState["toWorkspaceSnapshot"];
  hydrateFromWorkspaceSnapshot: TabsState["hydrateFromWorkspaceSnapshot"];
}

export const createPersistenceSlice: StateCreator<
  TabsState,
  [],
  [],
  PersistenceSlice
> = (set, get) => ({
  toWorkspaceSnapshot: () => {
    const state = get();
    const serializedTabs = Object.values(state.tabs).map((tab) => ({
      id: tab.id,
      path: tab.path,
      title: tab.title,
      viewType: tab.viewType,
      viewMode: tab.viewMode,
      isPinned: tab.isPinned,
      isDirty: tab.isDirty,
      createdAt: tab.createdAt,
      lastAccessedAt: tab.lastAccessedAt,
      history: tab.history,
      historyIndex: tab.historyIndex,
      viewState: tab.viewState,
    }));

    const docks: Partial<Record<"left" | "right", SerializedDockState>> = {};
    for (const side of ["left", "right"] as const) {
      const dock = state.docks[side];
      if (!dock) continue;
      const tabs: SerializedDockState["tabs"] = {};
      for (const [id, tab] of Object.entries(dock.tabs)) {
        tabs[id] = {
          id: tab.id,
          viewType: tab.viewType,
          pinned: tab.pinned,
          state: tab.state,
        };
      }
      docks[side] = {
        collapsed: dock.collapsed,
        width: dock.width,
        groups: dock.groups.map((group) => ({
          id: group.id,
          tabIds: group.tabIds,
          activeTabId: group.activeTabId,
          size: group.size,
        })),
        tabs,
      };
    }

    return {
      version: 3 as const,
      root: serializeNode(state.root),
      activePaneId: state.activePaneId,
      tabs: serializedTabs,
      docks,
    };
  },

  hydrateFromWorkspaceSnapshot: (snapshot) => {
    const docks = resolveDocks(
      snapshot.version === 1 ? undefined : snapshot.docks,
    );
    const sourceTabs =
      snapshot.version === 2
        ? // v2 preview/linked-group fields are dropped by migration.
          snapshot.tabs.map(({ isPreview: _preview, linkedGroup: _linked, ...tab }) => tab)
        : snapshot.tabs;
    const tabs = Object.fromEntries(
      sourceTabs.map((tab) => [tab.id, hydrateTab(tab)]),
    ) as Record<TabId, TabModel>;

    if (snapshot.version === 2 || snapshot.version === 3) {
      const serializedRoot: SerializedLayoutNodeV2 =
        snapshot.version === 2
          ? snapshot.root
          : (snapshot.root as SerializedLayoutNodeV2);
      const sanitized = mapLeaves(deserializeNode(serializedRoot), (leaf) => ({
        ...leaf,
        tabGroup: sanitizeTabGroup(leaf.tabGroup, tabs),
      }));
      const filled = withEmptyLeaves(sanitized, tabs);
      const root = healLayoutTree(filled);

      // Prune tabs orphaned in the tree: they are invisible to every pane and
      // were already unreachable, so dropping them heals the snapshot instead
      // of resurrecting stale duplicates on every boot.
      const referenced = new Set<TabId>();
      for (const leaf of collectLeaves(root)) {
        for (const id of leaf.tabGroup.tabIds) referenced.add(id);
      }
      const prunedTabs: Record<TabId, TabModel> = {};
      for (const [id, tab] of Object.entries(tabs)) {
        if (referenced.has(id as TabId)) prunedTabs[id as TabId] = tab;
      }

      const activePaneId =
        snapshot.activePaneId && findLeafById(root, snapshot.activePaneId)
          ? snapshot.activePaneId
          : (firstLeafId(root) ?? (ROOT_PANE_ID as PaneId));

      markDeferred(root, prunedTabs);
      set({ tabs: prunedTabs, root, activePaneId, docks });
      return;
    }

    // V1: legacy single-pane format — wrap in a leaf node.
    if (snapshot.version !== 1) return;

    const paneData = snapshot.panes ?? snapshot.groups;
    const firstPane = paneData?.[0];

    const tabIds = (firstPane?.tabIds ?? []).filter((tabId) =>
      Boolean(tabs[tabId]),
    );
    const pane: LegacyFlatPane = {
      id:
        (firstPane?.id as LegacyFlatPaneId) ??
        (ROOT_PANE_ID as LegacyFlatPaneId),
      tabIds,
      activeTabId:
        firstPane?.activeTabId && tabs[firstPane.activeTabId]
          ? (firstPane.activeTabId as TabId)
          : tabIds.length > 0
            ? (tabIds[tabIds.length - 1] as TabId)
            : null,
    };

    const leaf = createLeaf(tabIds);
    leaf.tabGroup.activeTabId = pane.activeTabId;
    const root = withEmptyLeaves(leaf, tabs);
    markDeferred(root, tabs);

    set({
      tabs,
      root,
      activePaneId: root.id,
      docks,
    });
  },
});
