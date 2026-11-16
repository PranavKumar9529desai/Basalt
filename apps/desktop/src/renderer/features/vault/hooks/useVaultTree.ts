import { RunOnceScheduler } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { FlatTreeNode } from "../types";
import { sortFlatTree, type FileSortOrder } from "../lib/sortTree";
import { filterVisibleTreeNodes } from "../lib/visibleNodes";
import { useVaultTreeStore } from "../store";
import { refreshVaultTree } from "../lib/refreshTree";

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
  initialOpenFolders?: string[] | Set<string>,
  /** Persisted preference; only the shell that owns the workspace passes it.
   *  Other consumers must not seed, or their defaults overwrite it on mount. */
  initialSortOrder?: FileSortOrder,
): UseVaultTreeReturn {
  const sortOrder = useVaultTreeStore((s) => s.sortOrder);
  const setSortOrder = useVaultTreeStore((s) => s.setSortOrder);

  // Seed the store once from the caller's persisted preference. The store is
  // the single owner afterwards, so no provider has to hold this.
  const didSeedSortRef = useRef(false);
  useLayoutEffect(() => {
    if (didSeedSortRef.current) return;
    didSeedSortRef.current = true;
    if (initialSortOrder && initialSortOrder !== sortOrder) {
      setSortOrder(initialSortOrder);
    }
  }, [initialSortOrder, setSortOrder, sortOrder]);

  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const openFolders = useVaultTreeStore((s) => s.openFolders);
  const setTreeNodes = useVaultTreeStore((s) => s.setTreeNodes);
  const setOpenFolders = useVaultTreeStore((s) => s.setOpenFolders);
  const toggleFolderStore = useVaultTreeStore((s) => s.toggleFolder);
  const openFolderStore = useVaultTreeStore((s) => s.openFolder);

  const didInitRef = useRef(false);
  useLayoutEffect(() => {
    if (!didInitRef.current) {
      didInitRef.current = true;
      if (initialOpenFolders && openFolders.size === 0) {
        useVaultTreeStore.getState().setOpenFolders(initialOpenFolders);
      }
    }
  }, [initialOpenFolders, openFolders.size]);

  const sortedTreeNodes = useMemo(() => {
    // Rust emits the tree pre-sorted in natural case-insensitive name-asc DFS order.
    // Avoid running O(N log N) re-sort of 25k nodes on the main thread when name-asc is active.
    if (sortOrder === "name-asc") {
      return treeNodes as FlatTreeNode[];
    }
    return sortFlatTree(treeNodes, sortOrder);
  }, [treeNodes, sortOrder]);
  const visibleNodes = useMemo<FlatTreeNode[]>(() => {
    return filterVisibleTreeNodes(sortedTreeNodes, openFolders);
  }, [sortedTreeNodes, openFolders]);

  const expandAll = useCallback(() => {
    const all = new Set(
      treeNodes.filter((n) => n.kind === "folder").map((n) => n.path),
    );
    setOpenFolders(all);
  }, [treeNodes, setOpenFolders]);

  const collapseAll = useCallback(() => {
    setOpenFolders(new Set());
  }, [setOpenFolders]);

  const toggleFolder = useCallback(
    (relPath: string) => {
      toggleFolderStore(relPath);
    },
    [toggleFolderStore],
  );

  const openFolder = useCallback(
    (relPath: string) => {
      openFolderStore(relPath);
    },
    [openFolderStore],
  );

  const refreshTree = useCallback(async () => {
    await refreshVaultTree();
  }, []);

  // ADR-107: the host reports the `tree` family stale for app and external
  // writes alike. Debounced so a burst of saves costs one tree re-derive.
  let services: ReturnType<typeof useViewServices> | null = null;
  try {
    services = useViewServices();
  } catch {
    // Trees rendered outside a services provider (tests) keep manual refresh.
  }
  useEffect(() => {
    if (!services?.onVaultDataChanged) return;
    const scheduler = new RunOnceScheduler(() => {
      void refreshVaultTree();
    }, 200);
    const unsubscribe = services.onVaultDataChanged((families) => {
      if (families.includes("tree")) scheduler.schedule();
    });
    return () => {
      unsubscribe();
      scheduler.dispose();
    };
  }, [services]);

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
  };
}
