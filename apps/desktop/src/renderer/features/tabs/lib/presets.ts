import type {
  DockState,
  LayoutNode,
  LeafNode,
  PaneId,
  TabId,
  TabModel,
} from "../types";
import { collectLeaves, createLeaf, createSplit, findLeaf } from "./layoutTree";
import { newTabId } from "./ids";

export type LayoutPresetId = "default" | "writing" | "review" | "split";

export interface ComputePresetInput {
  presetId: LayoutPresetId;
  root: LayoutNode;
  activePaneId: PaneId;
  tabs: Record<TabId, TabModel>;
  docks: {
    left?: DockState;
    right?: DockState;
  };
}

export interface ComputePresetResult {
  root: LayoutNode;
  activePaneId: PaneId;
  docks: {
    left?: DockState;
    right?: DockState;
  };
  newTabs?: Record<TabId, TabModel>;
}

function activateViewInDock(dock: DockState, viewType: string): DockState {
  const targetEntry = Object.entries(dock.tabs).find(
    ([_, tab]) => tab.viewType === viewType,
  );
  if (!targetEntry) return dock;
  const [targetTabId] = targetEntry;
  return {
    ...dock,
    groups: dock.groups.map((g) =>
      g.tabIds.includes(targetTabId) ? { ...g, activeTabId: targetTabId } : g,
    ),
  };
}

function cloneTabForSplit(sourceTab: TabModel): TabModel {
  const cloneId = newTabId();
  const timestamp = Date.now();
  return {
    ...sourceTab,
    id: cloneId,
    isPinned: false,
    isDirty: false,
    createdAt: timestamp,
    lastAccessedAt: timestamp,
    history: sourceTab.history
      ? sourceTab.history.map((entry) => ({ ...entry }))
      : [
          {
            path: sourceTab.path,
            title: sourceTab.title,
            viewType: sourceTab.viewType,
            viewMode: sourceTab.viewMode ?? "edit",
            timestamp,
          },
        ],
    historyIndex: sourceTab.historyIndex ?? 0,
    docEpoch: 0,
    line: undefined,
    subpath: undefined,
    focusOnOpen: undefined,
    renameOnOpen: undefined,
  };
}

export function computeLayoutPreset({
  presetId,
  root,
  activePaneId,
  tabs,
  docks,
}: ComputePresetInput): ComputePresetResult {
  const leaves = collectLeaves(root);
  const activeLeaf = findLeaf(root, activePaneId) ?? leaves[0];

  // Collect all existing tab IDs preserving pane and tab order
  const seenTabs = new Set<TabId>();
  const allTabIds: TabId[] = [];
  for (const leaf of leaves) {
    for (const tabId of leaf.tabGroup.tabIds) {
      if (!seenTabs.has(tabId) && tabs[tabId]) {
        seenTabs.add(tabId);
        allTabIds.push(tabId);
      }
    }
  }

  const activeTabId =
    activeLeaf?.tabGroup.activeTabId && tabs[activeLeaf.tabGroup.activeTabId]
      ? activeLeaf.tabGroup.activeTabId
      : allTabIds[0] ?? null;

  let newRoot: LayoutNode;
  let newActivePaneId: PaneId;
  const newTabs: Record<TabId, TabModel> = {};

  const updatedDocks = {
    left: docks?.left ? { ...docks.left } : undefined,
    right: docks?.right ? { ...docks.right } : undefined,
  };

  switch (presetId) {
    case "default": {
      // Single pane hosting all tabs with active tab focused
      const leaf = createLeaf(allTabIds);
      if (activeTabId) {
        leaf.tabGroup.activeTabId = activeTabId;
      }
      newRoot = leaf;
      newActivePaneId = leaf.id;

      if (updatedDocks.left) {
        updatedDocks.left = activateViewInDock(
          { ...updatedDocks.left, collapsed: false, width: 260 },
          "file-explorer",
        );
      }
      if (updatedDocks.right) {
        updatedDocks.right = activateViewInDock(
          { ...updatedDocks.right, collapsed: true, width: 280 },
          "backlinks",
        );
      }
      break;
    }

    case "writing": {
      // Distraction-free single centered pane, all docks collapsed
      const leaf = createLeaf(allTabIds);
      if (activeTabId) {
        leaf.tabGroup.activeTabId = activeTabId;
      }
      newRoot = leaf;
      newActivePaneId = leaf.id;

      if (updatedDocks.left) {
        updatedDocks.left = { ...updatedDocks.left, collapsed: true };
      }
      if (updatedDocks.right) {
        updatedDocks.right = { ...updatedDocks.right, collapsed: true };
      }
      break;
    }

    case "review": {
      // 2 horizontal columns (side-by-side 50/50 split), right research dock open (320px)
      let leaf1: LeafNode;
      let leaf2: LeafNode;

      if (allTabIds.length <= 1) {
        const sourceTabId = activeTabId ?? allTabIds[0];
        const sourceTab = sourceTabId ? tabs[sourceTabId] : null;
        if (sourceTab) {
          const clonedTab = cloneTabForSplit(sourceTab);
          newTabs[clonedTab.id] = clonedTab;

          leaf1 = createLeaf([sourceTab.id]);
          leaf1.tabGroup.activeTabId = sourceTab.id;

          leaf2 = createLeaf([clonedTab.id]);
          leaf2.tabGroup.activeTabId = clonedTab.id;
        } else {


          leaf1 = createLeaf([]);
          leaf2 = createLeaf([]);
        }
      } else {
        // Distribute open tabs across the two panes
        const p1Tabs: TabId[] = activeTabId ? [activeTabId] : [allTabIds[0]];
        const p2Tabs: TabId[] = [];

        for (const tId of allTabIds) {
          if (tId !== p1Tabs[0]) {
            p2Tabs.push(tId);
          }
        }

        leaf1 = createLeaf(p1Tabs);
        leaf1.tabGroup.activeTabId = p1Tabs[0];

        leaf2 = createLeaf(p2Tabs);
        leaf2.tabGroup.activeTabId = p2Tabs[0] ?? null;
      }

      newRoot = createSplit("horizontal", leaf1, leaf2);
      newActivePaneId = leaf1.id;

      if (updatedDocks.left) {
        updatedDocks.left = { ...updatedDocks.left, collapsed: true };
      }
      if (updatedDocks.right) {
        let dock = { ...updatedDocks.right, collapsed: false, width: 320 };
        dock = activateViewInDock(dock, "backlinks");
        // Fallback to tags if backlinks not in dock
        const activeGroup = dock.groups.find((g) => g.activeTabId);
        if (!activeGroup || !dock.tabs[activeGroup.activeTabId ?? ""]) {
          dock = activateViewInDock(dock, "tags");
        }
        updatedDocks.right = dock;
      }
      break;
    }

    case "split": {
      // 2 horizontal columns (side-by-side 50/50 split), left dock open (260px)
      let leaf1: LeafNode;
      let leaf2: LeafNode;
      let activeInPane2 = false;
      if (allTabIds.length <= 1) {
        const sourceTabId = activeTabId ?? allTabIds[0];
        const sourceTab = sourceTabId ? tabs[sourceTabId] : null;
        if (sourceTab) {
          const clonedTab = cloneTabForSplit(sourceTab);
          newTabs[clonedTab.id] = clonedTab;

          leaf1 = createLeaf([sourceTab.id]);
          leaf1.tabGroup.activeTabId = sourceTab.id;

          leaf2 = createLeaf([clonedTab.id]);
          leaf2.tabGroup.activeTabId = clonedTab.id;
        } else {


          leaf1 = createLeaf([]);
          leaf2 = createLeaf([]);
        }
      } else {
        const mid = Math.max(1, Math.floor(allTabIds.length / 2));
        const p1Tabs = allTabIds.slice(0, mid);
        const p2Tabs = allTabIds.slice(mid);
        activeInPane2 = Boolean(activeTabId && p2Tabs.includes(activeTabId));
        // Ensure activeTabId is in its assigned pane
        leaf1 = createLeaf(p1Tabs);
        leaf1.tabGroup.activeTabId =
          activeTabId && p1Tabs.includes(activeTabId)
            ? activeTabId
            : p1Tabs[0] ?? null;

        leaf2 = createLeaf(p2Tabs);
        leaf2.tabGroup.activeTabId =
          activeTabId && p2Tabs.includes(activeTabId)
            ? activeTabId
            : p2Tabs[0] ?? null;
      }

      newRoot = createSplit("horizontal", leaf1, leaf2);
      newActivePaneId = activeInPane2 ? leaf2.id : leaf1.id;

      if (updatedDocks.left) {
        updatedDocks.left = activateViewInDock(
          { ...updatedDocks.left, collapsed: false, width: 260 },
          "file-explorer",
        );
      }
      if (updatedDocks.right) {
        updatedDocks.right = { ...updatedDocks.right, collapsed: true };
      }
      break;
    }
  }

  return {
    root: newRoot,
    activePaneId: newActivePaneId,
    docks: updatedDocks,
    newTabs: Object.keys(newTabs).length > 0 ? newTabs : undefined,
  };
}
