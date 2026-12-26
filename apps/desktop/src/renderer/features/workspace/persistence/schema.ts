/** Unified workspace layout snapshot, version 5 (ADR-0152). */

export const WORKSPACE_SNAPSHOT_VERSION = 5 as const;

/** Width a sidedock falls back to when a persisted width is absent. */
export const DEFAULT_SIDEDOCK_WIDTH = 300;

export type SerializedWorkspaceLeaf = {
  id: string;
  type: "leaf";
  pinned?: boolean;
  state: {
    type: string;
    state: Record<string, unknown>;
  };
};

export type SerializedWorkspaceTabs = {
  id: string;
  type: "tabs";
  dimension?: number;
  currentTab: number;
  stacked?: boolean;
  children: SerializedWorkspaceLeaf[];
};

export type SerializedWorkspaceSplit = {
  id: string;
  type: "split";
  direction: "horizontal" | "vertical";
  dimension?: number;
  children: SerializedWorkspaceNode[];
};

export type SerializedWorkspaceNode =
  | SerializedWorkspaceSplit
  | SerializedWorkspaceTabs;

export type SerializedSidedock = {
  id: string;
  type: "split";
  direction: "vertical";
  collapsed: boolean;
  width: number;
  children: SerializedWorkspaceNode[];
};

/**
 * Clean workspace snapshot v5 (ADR-0152):
 * - No legacy outer duplicates (`treeExpandedFolders`, `recentFiles`).
 * - No inner `vaultTree.expandedPaths` or `vaultTree.sortOrder`.
 * - `openFolders` is explorer/workspace presentation state; sort order comes
 *   solely from settings.
 * - `recentFiles` is the canonical v5 recent-note path list validated here;
 *   the legacy outer snapshot field is migration input only.
 */
export type WorkspaceSnapshotV5 = {
  version: typeof WORKSPACE_SNAPSHOT_VERSION;
  main: SerializedWorkspaceNode;
  left: SerializedSidedock;
  right: SerializedSidedock;
  active: string | null;
  openFolders?: string[];
  recentFiles?: string[];
};

/** Legacy v4 vault-tree slice retained strictly as migration input (`migrateToV5`). */
export type WorkspaceVaultTree = {
  expandedPaths: string[];
  sortOrder?: string;
};

/** Legacy v4 layout snapshot retained strictly as migration input (`migrateToV5`). */
export type WorkspaceSnapshotV4 = {
  version: 4;
  main: SerializedWorkspaceNode;
  left: SerializedSidedock;
  right: SerializedSidedock;
  active: string | null;
  vaultTree?: WorkspaceVaultTree;
};
