import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { RunOnceScheduler, segmentsOf } from "@workspace/utils";
import { VaultTreeIndex } from "../lib/treeIndex";
import { filterVisibleTreeNodes } from "../lib/visibleNodes";
import type {
  FileSortOrder,
  FlatTreeNode,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../types";

/**
 * The batch fields the tree reads. Structurally compatible with the shared
 * `VaultChangeBatchView`; declared here because features may not import
 * `shared/` (basalt/no-upward-layer-imports).
 */
export interface VaultTreeChangeBatch {
  changes: readonly {
    path: string;
    kind: "created" | "modified" | "metadata" | "removed";
    /** Present for `metadata` changes (and only those are patched). */
    mtime?: number | null;
  }[];
  truncated: boolean;
  needsTreeRefresh: boolean;
}

interface VaultModalState {
  isRecoveryOpen: boolean;
  recoveryPath: string | null;
  openRecovery: (path?: string | null) => void;
  closeRecovery: () => void;
}

export const useVaultModalStore = create<VaultModalState>()((set) => ({
  isRecoveryOpen: false,
  recoveryPath: null,
  openRecovery: (path = null) =>
    set({ isRecoveryOpen: true, recoveryPath: path }),
  closeRecovery: () => set({ isRecoveryOpen: false, recoveryPath: null }),
}));

export interface IndexingState {
  isIndexing: boolean;
  isComplete: boolean;
  total: number;
  indexed: number;
  percentage: number;
  setProgress: (payload: IndexingProgressPayload) => void;
  setComplete: (payload: IndexingCompletePayload) => void;
  dismiss: () => void;
  reset: () => void;
}

const dismissScheduler = new RunOnceScheduler(() => {
  useIndexingStore.setState({ isIndexing: false, isComplete: false });
}, 1500);

export const useIndexingStore = create<IndexingState>((set, get) => ({
  isIndexing: false,
  isComplete: false,
  total: 0,
  indexed: 0,
  percentage: 0,
  setProgress: (p) => {
    if (p.total > 0) {
      const isComplete = p.indexed >= p.total || p.percentage >= 100;
      if (isComplete) {
        dismissScheduler.schedule();
      } else {
        dismissScheduler.cancel();
      }
      set({
        isIndexing: true,
        isComplete,
        total: p.total,
        indexed: p.indexed,
        percentage: p.percentage,
      });
    }
  },
  setComplete: (payload) => {
    const { total } = get();
    dismissScheduler.schedule();
    set({
      // The index is usable the moment completion lands — `isIndexing` is the
      // gate every data-backed block widget reads before fetching. Keep the
      // toast up (`isComplete`) for its dismissal window, but never keep the
      // gate closed for it.
      isIndexing: false,
      isComplete: true,
      percentage: 100,
      total: payload.total > 0 ? payload.total : total,
      indexed: payload.total > 0 ? payload.total : total,
    });
  },

  dismiss: () => {
    dismissScheduler.cancel();
    set({ isIndexing: false, isComplete: false });
  },

  reset: () => {
    dismissScheduler.cancel();
    set({
      isIndexing: false,
      isComplete: false,
      total: 0,
      indexed: 0,
      percentage: 0,
    });
  },
}));

export interface VaultTreeState {
  treeNodes: FlatTreeNode[];
  treeIndex: VaultTreeIndex;
  visibleNodes: FlatTreeNode[];
  openFolders: Set<string>;
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
  setSortedTreeNodes: (nodes: FlatTreeNode[]) => void;
  setOpenFolders: (folders: string[] | Set<string>) => void;
  toggleFolder: (path: string) => void;
  openFolder: (path: string) => void;
  /**
   * Patch the held projection from one host change batch. Structural changes
   * rescan; metadata-only changes patch each touched node's mtime in place,
   * so a save keeps the 25k-node projection intact.
   */
  applyVaultChanges: (batch: VaultTreeChangeBatch) => void;
  resetTree: () => void;
  reset: () => void;
}

let activeSortOrder: FileSortOrder = "name-asc";

export function setActiveVaultSortOrder(sortOrder: FileSortOrder): void {
  activeSortOrder = sortOrder;
}

const treeRefreshScheduler = new RunOnceScheduler(() => {
  // Lazy import: `refreshTree` reads this store, so a static import would
  // close an import cycle (import/no-cycle) for no benefit — the module is
  // already in the graph wherever the tree is rendered.
  void import("../lib/refreshTree").then(({ refreshVaultTree }) =>
    refreshVaultTree(),
  );
}, 200);

export const useVaultTreeStore = create<VaultTreeState>()(
  subscribeWithSelector((set, get) => ({
  treeNodes: [],
  treeIndex: VaultTreeIndex.empty(),
  visibleNodes: [],
  openFolders: new Set<string>(),

  setTreeNodes: (treeNodes) =>
    set((state) => ({
      treeNodes,
      treeIndex: VaultTreeIndex.from(treeNodes),
      visibleNodes: filterVisibleTreeNodes(treeNodes, state.openFolders),
    })),

  setSortedTreeNodes: (treeNodes) =>
    set((state) => ({
      treeNodes,
      visibleNodes: filterVisibleTreeNodes(treeNodes, state.openFolders),
    })),

  setOpenFolders: (folders) =>
    set((state) => {
      const next = folders instanceof Set ? folders : new Set<string>(folders);
      const current = state.openFolders;
      if (
        next.size === current.size &&
        [...next].every((folder) => current.has(folder))
      ) {
        return state;
      }
      return {
        openFolders: next,
        visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
      };
    }),

  toggleFolder: (path) =>
    set((state) => {
      const next = new Set(state.openFolders);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return {
        openFolders: next,
        visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
      };
    }),

  openFolder: (path) =>
    set((state) => {
      if (!path) return state;
      const parts = segmentsOf(path);
      let next: Set<string> | null = null;
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        // Check the pending set once it exists, so a path whose ancestors are
        // all open never allocates — revealing the active note runs on every
        // navigation and a rewrite would wake every tree subscriber.
        if ((next ?? state.openFolders).has(acc)) continue;
        next ??= new Set(state.openFolders);
        next.add(acc);
      }
      return next
        ? {
            openFolders: next,
            visibleNodes: filterVisibleTreeNodes(state.treeNodes, next),
          }
        : state;
    }),

  applyVaultChanges: (batch) => {
    if (batch.truncated || batch.needsTreeRefresh) {
      // A full scan supersedes any metadata patch in the same batch.
      treeRefreshScheduler.schedule();
      return;
    }
    if (batch.changes.length === 0) return;

    // Collect metadata patches first, then touch nodes in one pass: a save
    // batch carries a handful of paths, but the tree carries every node.
    let patches: Map<string, number> | null = null;
    for (const change of batch.changes) {
      if (change.kind !== "metadata" || change.mtime == null) continue;
      patches ??= new Map();
      patches.set(change.path, Number(change.mtime));
    }
    if (!patches) return;

    const nodes = get().treeNodes;
    let next: FlatTreeNode[] | null = null;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const mtime = patches.get(node.path);
      if (mtime === undefined || node.mtime === mtime) continue;
      // Copy only the touched node; every other row keeps its identity so
      // memoized rows keep their identity.
      next ??= nodes.slice();
      next[i] = { ...node, mtime };
    }
    if (next) {
      set((state) => ({
        treeNodes: next,
        visibleNodes: filterVisibleTreeNodes(next, state.openFolders),
      }));
      if (
        activeSortOrder.startsWith("mtime-") ||
        activeSortOrder.startsWith("ctime-")
      ) {
        treeRefreshScheduler.schedule();
      }
    }
  },

  reset: () => {
    treeRefreshScheduler.cancel();
    set({
      treeNodes: [],
      treeIndex: VaultTreeIndex.empty(),
      visibleNodes: [],
    });
  },

  resetTree: () =>
    set({
      treeNodes: [],
      treeIndex: VaultTreeIndex.empty(),
      visibleNodes: [],
      openFolders: new Set(),
    }),
  })),
);
