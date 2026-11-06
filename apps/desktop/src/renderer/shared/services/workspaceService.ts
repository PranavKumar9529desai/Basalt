/**
 * WorkspacePort — cross-feature workspace operations abstraction.
 *
 * Provides a clean seam for workspace inspection, leaf manipulation,
 * view linkage, and persistence without tightly coupling callers to
 * internal store shapes.
 */
import { useTabsStore } from "../../features/tabs";
import { findLeaf } from "../../features/tabs";
import type { TabId } from "../../features/tabs/types";
export interface WorkspaceLeaf {
  id: string;
  path: string;
  title: string;
  viewType: string;
  isPinned: boolean;
  linkedGroup?: string;
}

export interface WorkspacePort {
  getActiveLeaf(): WorkspaceLeaf | null;
  getLeaves(): WorkspaceLeaf[];
  openLeaf(
    path: string,
    options?: { activate?: boolean; pinned?: boolean; title?: string; viewType?: string },
  ): string;
  splitLeaf(direction: "horizontal" | "vertical"): void;
  closeLeaf(tabId: string): void;
  findLeavesByType(viewType: string): WorkspaceLeaf[];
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
      viewType: tab.viewType,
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
      viewType: tab.viewType,
      isPinned: tab.isPinned,
      linkedGroup: tab.linkedGroup,
    }));
  },

  openLeaf(
    path: string,
    options?: { activate?: boolean; pinned?: boolean; title?: string; viewType?: string },
  ): string {
    const store = useTabsStore.getState();
    const activate = options?.activate;
    const input = { path, title: options?.title, viewType: options?.viewType };
    if (options?.pinned) {
      return store.openPinned(input, { activate });
    }
    return store.openInPreview(input, { activate });
  },

  splitLeaf(direction: "horizontal" | "vertical"): void {
    useTabsStore.getState().splitActivePane(direction);
  },

  closeLeaf(tabId: string): void {
    useTabsStore.getState().closeTab(tabId as TabId);
  },

  findLeavesByType(viewType: string): WorkspaceLeaf[] {
    const { tabs } = useTabsStore.getState();
    return Object.values(tabs)
      .filter((tab) => tab.viewType === viewType)
      .map((tab) => ({
        id: tab.id,
        path: tab.path,
        title: tab.title,
        viewType: tab.viewType,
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
