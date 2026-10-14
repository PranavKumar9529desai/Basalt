/**
 * WorkspacePort — cross-feature workspace operations abstraction.
 *
 * Provides a clean seam for workspace inspection, leaf manipulation,
 * view linkage, and persistence without tightly coupling callers to
 * internal store shapes.
 */
import { useTabsStore } from "../features/tabs";
import { findLeaf } from "../features/tabs";
import type { TabId } from "../features/tabs/types";
export interface WorkspaceLeaf {
  id: string;
  path: string;
  title: string;
  leafType: string;
  isPinned: boolean;
  linkedGroup?: string;
}

export interface WorkspacePort {
  getActiveLeaf(): WorkspaceLeaf | null;
  getLeaves(): WorkspaceLeaf[];
  openLeaf(
    path: string,
    options?: { activate?: boolean; pinned?: boolean; title?: string },
  ): string;
  splitLeaf(direction: "horizontal" | "vertical"): void;
  closeLeaf(tabId: string): void;
  findLeavesByType(leafType: string): WorkspaceLeaf[];
  setLinkedGroup(tabId: string, group?: string): void;
  requestSaveLayout(): void;
}

export const workspaceService: WorkspacePort = {
  getActiveLeaf(): WorkspaceLeaf | null {
    const { root, activePaneId, tabs } = useTabsStore.getState();
    const leaf = findLeaf(root, activePaneId);
    if (!leaf || !leaf.tabGroup.activeTabId) return null;
    const tab = tabs[leaf.tabGroup.activeTabId];
    if (!tab) return null;
    return {
      id: tab.id,
      path: tab.path,
      title: tab.title,
      leafType: tab.leafType,
      isPinned: tab.isPinned,
      linkedGroup: tab.linkedGroup,
    };
  },

  getLeaves(): WorkspaceLeaf[] {
    const { tabs } = useTabsStore.getState();
    return Object.values(tabs).map((tab) => ({
      id: tab.id,
      path: tab.path,
      title: tab.title,
      leafType: tab.leafType,
      isPinned: tab.isPinned,
      linkedGroup: tab.linkedGroup,
    }));
  },

  openLeaf(
    path: string,
    options?: { activate?: boolean; pinned?: boolean; title?: string },
  ): string {
    const store = useTabsStore.getState();
    const activate = options?.activate;
    const title = options?.title;
    if (options?.pinned) {
      return store.openPinned(
        { path, title },
        { activate },
      );
    }
    return store.openInPreview(
      { path, title },
      { activate },
    );
  },

  splitLeaf(direction: "horizontal" | "vertical"): void {
    useTabsStore.getState().splitActivePane(direction);
  },

  closeLeaf(tabId: string): void {
    useTabsStore.getState().closeTab(tabId as TabId);
  },

  findLeavesByType(leafType: string): WorkspaceLeaf[] {
    const { tabs } = useTabsStore.getState();
    return Object.values(tabs)
      .filter((tab) => tab.leafType === leafType)
      .map((tab) => ({
        id: tab.id,
        path: tab.path,
        title: tab.title,
        leafType: tab.leafType,
        isPinned: tab.isPinned,
        linkedGroup: tab.linkedGroup,
      }));
  },

  setLinkedGroup(tabId: string, group?: string): void {
    useTabsStore.getState().setLinkedGroup(tabId as TabId, group);
  },

  requestSaveLayout(): void {
    useTabsStore.setState((s) => ({ persistVersion: s.persistVersion + 1 }));
  },
};
