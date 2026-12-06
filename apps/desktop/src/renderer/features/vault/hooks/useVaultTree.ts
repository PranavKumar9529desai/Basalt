import { useCallback } from "react";
import type { FlatTreeNode } from "../types";
import { useVaultTreeStore } from "../store";
import { refreshVaultTree } from "../lib/refreshTree";

export interface UseVaultTreeReturn {
  /** The full flat tree as built and sorted by Rust. */
  treeNodes: FlatTreeNode[];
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
  const visibleNodes = useVaultTreeStore((s) => s.visibleNodes);
  const openFolders = useVaultTreeStore((s) => s.openFolders);
  const setTreeNodes = useVaultTreeStore((s) => s.setTreeNodes);
  const setOpenFolders = useVaultTreeStore((s) => s.setOpenFolders);
  const toggleFolder = useVaultTreeStore((s) => s.toggleFolder);
  const openFolder = useVaultTreeStore((s) => s.openFolder);

  const expandAll = useCallback(() => {
    const nodes = useVaultTreeStore.getState().treeNodes;
    const all = new Set(
      nodes.filter((n) => n.kind === "folder").map((n) => n.path),
    );
    setOpenFolders(all);
  }, [setOpenFolders]);

  const collapseAll = useCallback(() => {
    setOpenFolders(new Set());
  }, [setOpenFolders]);

  const refreshTree = useCallback(async () => {
    await refreshVaultTree();
  }, []);

  return {
    treeNodes,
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
