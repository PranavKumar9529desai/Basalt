import { invoke } from "@tauri-apps/api/core";
import { startTransition, useCallback, useEffect, useMemo, useOptimistic, useRef, useState } from "react";
import type { FlatTreeNode, OptimisticTreeAction } from "../types";
import { decodeBinaryTree } from "../lib/binaryTree";
import { sortFlatTree, type FileSortOrder } from "../lib/sortTree";
import { filterVisibleTreeNodes } from "../lib/visibleNodes";
import { useVaultTreeStore } from "../store";

export interface UseVaultTreeReturn {
  /** The full flat tree as built by Rust — pre-sorted, pre-annotated. */
  treeNodes: FlatTreeNode[];

  /** Set of folder rel_paths the user has explicitly opened. Pure UI state. */
  openFolders: Set<string>;

  /**
   * Derived: only the nodes currently visible given the open-folder state.
   * Computed in O(n) — folders filter out their collapsed descendants.
   * This is what gets rendered.
   */
  visibleNodes: FlatTreeNode[];

  /**
   * Toggle a folder open/closed.
   * Descendants are dynamically hidden via depth-bounded skipping; closing
   * a folder preserves the expansion state of its nested subfolders (ADR-071).
   */
  toggleFolder: (relPath: string) => void;

  /**
   * Force a folder (and its ancestors) open.
   * Useful after creating a folder so it appears immediately.
   */
  openFolder: (relPath: string) => void;

  /**
   * Re-fetch the tree from Rust and update state.
   * Call this after any `vault://file-changed` event or explicit re-index.
   */
  refreshTree: () => Promise<void>;

  /** Expand all folders in the tree. */
  expandAll: () => void;

  /** Collapse all folders in the tree. */
  collapseAll: () => void;

  /** Current active sort order. */
  sortOrder: FileSortOrder;

  /** Change the sort order. */
  setSortOrder: (order: FileSortOrder) => void;
  /** Update the raw tree nodes (e.g. streaming seed hydration). */
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
  /** Apply an in-flight optimistic mutation to the tree before disk confirmation. */
  applyOptimisticAction: (action: OptimisticTreeAction) => void;
}

/**
 * Owns all tree state.
 *
 * Responsibilities:
 *   - Store the flat tree received from Rust
 *   - Track which folders the user has opened (pure UI state — never sent to Rust)
 *   - Derive `visibleNodes` from the above two
 *   - Listen to `vault://file-changed` and refresh the tree automatically
 *
 * The frontend never constructs, sorts, or annotates tree nodes — that is
 * entirely Rust's responsibility.  This hook only answers: "given the tree
 * Rust built, which rows should be visible right now?"
 */
export function useVaultTree(
  initialTree: FlatTreeNode[],
  initialOpenFolders?: string[] | Set<string>,
  initialSortOrder: FileSortOrder = "name-asc",
  onOpenFoldersChange?: (folders: string[]) => void,
): UseVaultTreeReturn {
  const [sortOrder, setSortOrder] = useState<FileSortOrder>(initialSortOrder);

  useEffect(() => {
    if (initialSortOrder) {
      setSortOrder(initialSortOrder);
    }
  }, [initialSortOrder]);

  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const openFolders = useVaultTreeStore((s) => s.openFolders);
  const setTreeNodes = useVaultTreeStore((s) => s.setTreeNodes);
  const setOpenFolders = useVaultTreeStore((s) => s.setOpenFolders);
  const toggleFolderStore = useVaultTreeStore((s) => s.toggleFolder);
  const openFolderStore = useVaultTreeStore((s) => s.openFolder);

  const didInitRef = useRef(false);
  if (!didInitRef.current) {
    didInitRef.current = true;
    if (initialTree.length > 0 && treeNodes.length === 0) {
      useVaultTreeStore.getState().setTreeNodes(initialTree);
    }
    if (initialOpenFolders && openFolders.size === 0) {
      useVaultTreeStore.getState().setOpenFolders(initialOpenFolders);
    }
  }

  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshPendingRef = useRef(false);
  const isInitialMountRef = useRef(true);

  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    onOpenFoldersChange?.(Array.from(openFolders));
  }, [openFolders, onOpenFoldersChange]);

  const [optimisticTreeNodes, setOptimisticTreeNodes] = useOptimistic(
    treeNodes,
    (current: FlatTreeNode[], action: OptimisticTreeAction) => {
      switch (action.type) {
        case "add": {
          if (current.some((n) => n.path === action.node.path)) return current;
          return [...current, action.node];
        }
        case "delete": {
          return current.filter(
            (n) => n.path !== action.path && !n.path.startsWith(`${action.path}/`),
          );
        }
        case "rename": {
          return current.map((n) => {
            if (n.path === action.oldPath) {
              return { ...n, path: action.newPath, name: action.newName };
            }
            if (n.path.startsWith(`${action.oldPath}/`)) {
              const suffix = n.path.slice(action.oldPath.length);
              return { ...n, path: `${action.newPath}${suffix}` };
            }
            return n;
          });
        }
        default:
          return current;
      }
    },
  );

  const sortedTreeNodes = useMemo(() => {
    return sortFlatTree(optimisticTreeNodes, sortOrder);
  }, [optimisticTreeNodes, sortOrder]);
  const visibleNodes = useMemo<FlatTreeNode[]>(() => {
    return filterVisibleTreeNodes(sortedTreeNodes, openFolders);
  }, [sortedTreeNodes, openFolders]);

  const expandAll = useCallback(() => {
    const all = new Set(
      optimisticTreeNodes.filter((n) => n.kind === "folder").map((n) => n.path),
    );
    setOpenFolders(all);
  }, [optimisticTreeNodes, setOpenFolders]);

  const applyOptimisticAction = useCallback(
    (action: OptimisticTreeAction) => {
      startTransition(() => {
        setOptimisticTreeNodes(action);
      });
    },
    [setOptimisticTreeNodes],
  );

  const collapseAll = useCallback(() => {
    setOpenFolders(new Set());
  }, [setOpenFolders]);

  const toggleFolder = useCallback((relPath: string) => {
    toggleFolderStore(relPath);
  }, [toggleFolderStore]);

  const openFolder = useCallback((relPath: string) => {
    openFolderStore(relPath);
  }, [openFolderStore]);

  const refreshTree = useCallback(async () => {
    if (refreshInFlightRef.current) {
      // A watcher event can arrive while a scan is in progress. Remember it
      // and let the current request perform one follow-up scan, rather than
      // queueing an unbounded series of identical IPC calls.
      refreshPendingRef.current = true;
      return refreshInFlightRef.current;
    }

    const run = async () => {
      do {
        refreshPendingRef.current = false;
        try {
          const raw = await invoke<ArrayBuffer>("get_vault_tree");
          const tree = decodeBinaryTree(raw);
          setTreeNodes(tree);
        } catch (err) {
          console.error("[useVaultTree] get_vault_tree failed:", err);
        }
      } while (refreshPendingRef.current);
    };

    const request = run();
    refreshInFlightRef.current = request;
    try {
      await request;
    } finally {
      if (refreshInFlightRef.current === request) {
        refreshInFlightRef.current = null;
      }
    }
  }, [setTreeNodes]);


  return {
    treeNodes: sortedTreeNodes,
    setTreeNodes,
    openFolders,
    visibleNodes,
    toggleFolder,
    openFolder,
    refreshTree,
    expandAll,
    collapseAll,
    sortOrder,
    setSortOrder,
    applyOptimisticAction,
  };
}
