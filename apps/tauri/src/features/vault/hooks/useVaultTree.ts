import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BootStageEvent, FileChangeEvent, FlatTreeNode } from "../types";
import { decodeBinaryTree } from "../lib/binaryTree";
import { sortFlatTree, type FileSortOrder } from "../lib/sortTree";
import { segmentsOf } from "@workspace/ui";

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
   * Closing a folder also recursively removes all of its descendant
   * folders from `openFolders` so the visibility check stays correct.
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
): UseVaultTreeReturn {
  const [sortOrder, setSortOrder] = useState<FileSortOrder>(initialSortOrder);

  useEffect(() => {
    if (initialSortOrder) {
      setSortOrder(initialSortOrder);
    }
  }, [initialSortOrder]);

  const [treeNodes, setTreeNodes] = useState<FlatTreeNode[]>(initialTree);
  const [openFolders, setOpenFolders] = useState<Set<string>>(() => {
    if (initialOpenFolders instanceof Set) return initialOpenFolders;
    if (Array.isArray(initialOpenFolders)) return new Set(initialOpenFolders);
    return new Set();
  });
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshPendingRef = useRef(false);
  const isInitialMountRef = useRef(true);

  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void invoke("set_workspace_key", {
        key: "treeExpandedFolders",
        value: Array.from(openFolders),
      }).catch((err) => {
        console.error("[useVaultTree] failed to persist open folders:", err);
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [openFolders]);
  // A node is visible when ALL of its ancestor folders are open.
  // We enforce this invariant on the `openFolders` set itself: when a folder
  // is closed we remove all its descendants from the set.  That means we only
  // need to check the immediate parent here, keeping this O(n).

  const sortedTreeNodes = useMemo(() => {
    return sortFlatTree(treeNodes, sortOrder);
  }, [treeNodes, sortOrder]);

  const visibleNodes = useMemo<FlatTreeNode[]>(() => {
    return sortedTreeNodes.filter((node) => {
      // Root-level nodes (depth 0) are always visible.
      if (node.depth === 0) return true;

      // Derive the immediate parent's rel_path by dropping the last segment.
      const lastSlash = Math.max(node.relPath.lastIndexOf("/"), node.relPath.lastIndexOf("\\"));
      const parentRel =
        lastSlash === -1 ? "" : node.relPath.slice(0, lastSlash);

      return openFolders.has(parentRel);
    });
  }, [sortedTreeNodes, openFolders]);

  const expandAll = useCallback(() => {
    const all = new Set(
      treeNodes.filter((n) => n.kind === "folder").map((n) => n.relPath),
    );
    setOpenFolders(all);
  }, [treeNodes]);

  const collapseAll = useCallback(() => {
    setOpenFolders(new Set());
  }, []);

  const toggleFolder = useCallback((relPath: string) => {
    setOpenFolders((prev) => {
      const isOpen = prev.has(relPath);
      const next = new Set(prev);

      if (isOpen) {
        // Close: remove this folder AND all descendant folders so that their
        // children don't stay "visible" even after the parent collapses.
        const prefix = `${relPath}/`;
        for (const p of next) {
          if (p === relPath || p.startsWith(prefix)) {
            next.delete(p);
          }
        }
      } else {
        // Open: simply add this folder's rel_path.
        next.add(relPath);
      }

      return next;
    });
  }, []);

  // Open a folder and all ancestors — used by backlinks, quick-open, and
  // folder reveal, all of which need the full ancestor chain visible.
  const openFolder = useCallback((relPath: string) => {
    if (!relPath) return;
    const parts = segmentsOf(relPath);
    setOpenFolders((prev) => {
      const next = new Set(prev);
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        next.add(acc);
      }
      return next;
    });
  }, []);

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
  }, []);

  // ADR-054: hydrate from the boot stage. The route loader already seeds the
  // tree on warm / vault-switch boots (it decodes the published bytes in
  // parallel with `boot`), so this only covers the empty-seed case — a cold
  // vault whose bytes land after the loader resolved, or a vault whose loader
  // lane outlives first paint. `Ready` means "the tree bytes for this
  // generation are published", so the refresh below serves bytes, never a disk
  // walk on the IPC thread. The stage is re-readable state: a transition that
  // lands before this listener exists is covered by the loader seed, and
  // Rust's generation check makes a stale `Ready` structurally unservable.
  useEffect(() => {
    const unlistenPromise = listen<BootStageEvent>("vault::stage", () => {
      // A ready stage means the tree bytes for the current generation are
      // published; the loader seed covers the warm/vault-switch boots, so
      // hydrate only when it did not.
      if (initialTree.length > 0) return;
      void refreshTree();
    });

    return () => {
      // If listen() itself rejected there is nothing to unlisten.
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [initialTree, refreshTree]);

  useEffect(() => {
    const unlistenPromise = listen<FileChangeEvent>(
      "vault://file-changed",
      (event) => {
        if (event.payload.needsTreeRefresh) {
          // Watchers often emit several events for one logical save. Coalesce
          // the burst before invoking Rust; refreshTree also coalesces events
          // that arrive while the scan itself is in flight.
          if (refreshTimerRef.current !== null) return;
          refreshTimerRef.current = setTimeout(() => {
            refreshTimerRef.current = null;
            void refreshTree();
          }, 50);
        }
      },
    );

    return () => {
      if (refreshTimerRef.current !== null) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      // If listen() itself rejected there is nothing to unlisten.
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [refreshTree]);

  // Refresh tree when initial cold-boot background indexing completes, so
  // newly classified leaf kinds (kanban, calendar, drawing) are populated.
  useEffect(() => {
    const unlistenPromise = listen("vault://indexing-complete", () => {
      void refreshTree();
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [refreshTree]);

  return {
    treeNodes: sortedTreeNodes,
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
