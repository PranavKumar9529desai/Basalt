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

export interface PersistenceSlice {
  toWorkspaceSnapshot: TabsState["toWorkspaceSnapshot"];
  hydrateFromWorkspaceSnapshot: TabsState["hydrateFromWorkspaceSnapshot"];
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
    previewTabId:
      group.previewTabId && tabs[group.previewTabId]
        ? group.previewTabId
        : null,
  };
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
      isPreview: tab.isPreview,
      createdAt: tab.createdAt,
      lastAccessedAt: tab.lastAccessedAt,
      history: tab.history,
      historyIndex: tab.historyIndex,
      linkedGroup: tab.linkedGroup,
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
      version: 2 as const,
      root: serializeNode(state.root),
      activePaneId: state.activePaneId,
      tabs: serializedTabs,
      docks,
    };
  },

  hydrateFromWorkspaceSnapshot: (snapshot) => {
    const docks = resolveDocks(
      snapshot.version === 2 ? snapshot.docks : undefined,
    );
    const tabs = Object.fromEntries(
      snapshot.tabs.map((tab) => {
        const viewType = restoredViewType(tab.path, tab.viewType ?? "markdown");
        const viewMode =
          tab.viewMode === "reading" ? ("reading" as const) : ("edit" as const);
        const history = tab.history ?? [
          {
            path: tab.path,
            title: tab.title,
            viewType,
            viewMode,
            timestamp: tab.lastAccessedAt ?? tab.createdAt ?? Date.now(),
          },
        ];
        const historyIndex =
          typeof tab.historyIndex === "number"
            ? tab.historyIndex
            : history.length - 1;

        return [
          tab.id,
          {
            ...tab,
            // Dirty state lives in the working-copy registry (ADR-090), not the
            // workspace snapshot. Old snapshots carried `isDirty`; hydration
            // starts clean and lets the controller replant the flag.
            isDirty: false,
            viewType,
            viewMode,
            history,
            historyIndex,
            viewState: tab.viewState,
          },
        ];
      }),
    ) as Record<TabId, import("../types").TabModel>;

    if (snapshot.version === 2) {
      // V2: deserialize the layout tree, sanitize each leaf's tab group
      // against the tabs map, and restore focus to the recorded pane.
      // Prune empty panes first (accidental split-with-no-tab persisted
      // across sessions), then sanitize tab groups against the tabs map.
      const sanitized = mapLeaves(deserializeNode(snapshot.root), (leaf) => ({
        ...leaf,
        tabGroup: sanitizeTabGroup(leaf.tabGroup, tabs),
      }));
      const root = healLayoutTree(sanitized);

      // Prune tabs orphaned in the tree. A tab in `tabs` that no leaf's
      // tabGroup references is invisible to every pane: openView finds it
      // and `activateTab` silently no-ops on it (graph-open regression).
      // They were already unreachable, so dropping them heals the snapshot
      // instead of resurrecting stale duplicates on every boot.
      const referenced = new Set<TabId>();
      for (const leaf of collectLeaves(root)) {
        for (const id of leaf.tabGroup.tabIds) referenced.add(id);
      }
      const prunedTabs: typeof tabs = {};
      for (const [id, tab] of Object.entries(tabs)) {
        if (referenced.has(id as TabId)) prunedTabs[id as TabId] = tab;
      }

      const findLeafById = (
        node: LayoutNode,
        id: PaneId,
      ): import("../types").LeafNode | null => {
        if (node.type === "leaf" && node.id === id) return node;
        if (node.type === "leaf") return null;
        for (const child of node.children) {
          const found = findLeafById(child, id);
          if (found) return found;
        }
        return null;
      };

      const findFirstLeaf = (node: LayoutNode): PaneId | null => {
        if (node.type === "leaf") return node.id;
        for (const child of node.children) {
          const found = findFirstLeaf(child);
          if (found) return found;
        }
        return null;
      };

      const firstLeafId = findFirstLeaf(root);
      const activePaneId =
        snapshot.activePaneId && findLeafById(root, snapshot.activePaneId)
          ? snapshot.activePaneId
          : (firstLeafId ?? (ROOT_PANE_ID as PaneId));

      const visibleLeaves = collectLeaves(root);
      const visibleActiveTabIds = new Set(
        visibleLeaves
          .map((leaf) => leaf.tabGroup.activeTabId)
          .filter((id): id is TabId => Boolean(id)),
      );
      for (const [id, tab] of Object.entries(prunedTabs)) {
        tab.isDeferred = !visibleActiveTabIds.has(id as TabId);
      }

      set({ tabs: prunedTabs, root, activePaneId, docks });
      return;
    }

    // V1: legacy single-pane format — wrap in a leaf node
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
      previewTabId:
        firstPane?.previewTabId && tabs[firstPane.previewTabId]
          ? (firstPane.previewTabId as TabId)
          : null,
    };

    // Wrap legacy pane in a leaf node
    const leaf = createLeaf(tabIds);
    leaf.tabGroup.activeTabId = pane.activeTabId;
    leaf.tabGroup.previewTabId = pane.previewTabId;

    for (const [id, tab] of Object.entries(tabs)) {
      tab.isDeferred = id !== pane.activeTabId;
    }

    set({
      tabs,
      root: leaf,
      activePaneId: leaf.id,
      docks,
    });
  },
});
