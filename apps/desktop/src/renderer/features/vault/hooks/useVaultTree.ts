import { useCallback } from "react";
import type { FlatTreeNode } from "../types";
import type { VaultTreeIndex } from "../lib/treeIndex";
import { useVaultTreeStore } from "../store";
import { refreshVaultTree } from "../lib/refreshTree";

export interface UseVaultTreeReturn {
  /** The full flat tree as built and sorted by Rust. */
  treeNodes: FlatTreeNode[];
  /** The versioned columnar tree read model for the current snapshot. */
  treeIndex: VaultTreeIndex;
  /** Monotonic version of the current columnar tree snapshot. */
  treeVersion: number;
  /** Set of folder rel_paths the user has explicitly opened. */
  openFolders: Set<string>;
  /** Derived: only the nodes currently visible given openFolders. */
  visibleNodes: FlatTreeNode[];
  toggleFolder: (relPath: string) => void;
  openFolder: (relPath: string) => void;
  refreshTree: () => Promise<void>;
  expandAll: () => void;
  collapseAll: () => void;
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
}

export function useVaultTree(): UseVaultTreeReturn {
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const treeIndex = useVaultTreeStore((s) => s.treeIndex);
  const treeVersion = useVaultTreeStore((s) => s.treeVersion);
  const visibleNodes = useVaultTreeStore((s) => s.visibleNodes);
  const openFolders = useVaultTreeStore((s) => s.openFolders);
  const setTreeNodes = useVaultTreeStore((s) => s.setTreeNodes);
  const setOpenFolders = useVaultTreeStore((s) => s.setOpenFolders);
  const toggleFolder = useVaultTreeStore((s) => s.toggleFolder);
  const openFolder = useVaultTreeStore((s) => s.openFolder);

  const expandAll = useCallback(() => {
    const columns = treeIndex.columns;
    const all = new Set<string>();
    for (let row = 0; row < columns.count; row++) {
      if ((columns.flags[row]! & 1) !== 0) all.add(columns.paths[row]!);
    }
    setOpenFolders(all);
  }, [setOpenFolders, treeIndex]);

  const collapseAll = useCallback(() => {
    setOpenFolders(new Set());
  }, [setOpenFolders]);

  const refreshTree = useCallback(async () => {
    await refreshVaultTree();
  }, []);

  return {
    treeNodes,
    treeIndex,
    treeVersion,
    setTreeNodes,
    openFolders,
    visibleNodes,
    toggleFolder,
    openFolder,
    refreshTree,
    expandAll,
    collapseAll,
  };
}
