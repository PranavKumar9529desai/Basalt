import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileChangeEvent, FlatTreeNode } from "../types";
import { decodeBinaryTree } from "../lib/binaryTree";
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

  /** Replace the tree (e.g. after the loader re-runs). */
  setTreeNodes: (nodes: FlatTreeNode[]) => void;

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
export function useVaultTree(initialTree: FlatTreeNode[]): UseVaultTreeReturn {
  const [treeNodes, setTreeNodes] = useState<FlatTreeNode[]>(initialTree);
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshPendingRef = useRef(false);
  /** `vault://cache-ready` landed — the backend has published the tree bytes. */
  const cacheReadyRef = useRef(false);
  const fallbackTimerRef = useRef<number | null>(null);

  // A node is visible when ALL of its ancestor folders are open.
  // We enforce this invariant on the `openFolders` set itself: when a folder
  // is closed we remove all its descendants from the set.  That means we only
  // need to check the immediate parent here, keeping this O(n).

  const visibleNodes = useMemo<FlatTreeNode[]>(() => {
    return treeNodes.filter((node) => {
      // Root-level nodes (depth 0) are always visible.
      if (node.depth === 0) return true;

      // Derive the immediate parent's rel_path by dropping the last segment.
      const lastSlash = node.relPath.lastIndexOf("/");
      const parentRel =
        lastSlash === -1 ? "" : node.relPath.slice(0, lastSlash);

      return openFolders.has(parentRel);
    });
  }, [treeNodes, openFolders]);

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

  // The Rust watcher emits `vault://file-changed` whenever a .md file is
  // created, modified, or deleted.  We re-fetch the full tree so the sidebar
  // always reflects the real file system without any manual "re-index".
  useEffect(() => {
    // Slim-boot hydrate: `boot` returns an empty tree so the IPC stays off the
    // first-paint path, and the backend builds the tree off it too (warm: from
    // redb; cold: from its background walk). `vault://cache-ready` fires when
    // the bytes are published — refresh then, not from idle: an earlier
    // get_vault_tree would miss the bytes and force a filesystem walk. Skip
    // when the seed already had rows (set_vault path).
    // Re-arm per mount, not behind a one-shot ref: StrictMode double-invokes
    // effects in dev (setup → cleanup → setup), so a ref set on the first
    // setup would skip re-arming on the second while the cleanup had already
    // cleared the timer — leaving `cache-ready` as the only trigger, and on a
    // warm vault it fires ~100 ms in, before this listener even exists.
    // `cacheReadyRef` still blocks a redundant refresh, which would re-walk
    // since get_vault_tree consumes its cached bytes.
    // Safety net only: if `vault://cache-ready` never arrives (loader
    // failed), fall back to a direct fetch once the workspace has settled.
    if (initialTree.length === 0) {
      fallbackTimerRef.current = window.setTimeout(() => {
        fallbackTimerRef.current = null;
        if (!cacheReadyRef.current) void refreshTree();
      }, 2000);
    }
    return () => {
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };
  }, [initialTree, refreshTree]);

  // Backend finished the background cache load and published the tree bytes.
  useEffect(() => {
    const unlistenPromise = listen("vault://cache-ready", () => {
      cacheReadyRef.current = true;
      void refreshTree();
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [refreshTree]);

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
    treeNodes,
    openFolders,
    visibleNodes,
    setTreeNodes,
    toggleFolder,
    openFolder,
    refreshTree,
  };
}
