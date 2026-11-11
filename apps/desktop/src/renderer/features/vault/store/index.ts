import { create } from "zustand";
import { RunOnceScheduler, segmentsOf } from "@workspace/utils";
import { VaultTreeIndex } from "../lib/treeIndex";
import type {
  FileSortOrder,
  FlatTreeNode,
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../types";

interface VaultModalState {
  isRecoveryOpen: boolean;
  recoveryPath: string | null;
  isSwitcherOpen: boolean;
  openRecovery: (path?: string | null) => void;
  closeRecovery: () => void;
  openSwitcher: () => void;
  closeSwitcher: () => void;
}

export const useVaultModalStore = create<VaultModalState>()((set) => ({
  isRecoveryOpen: false,
  recoveryPath: null,
  isSwitcherOpen: false,
  openRecovery: (path = null) =>
    set({ isRecoveryOpen: true, recoveryPath: path }),
  closeRecovery: () => set({ isRecoveryOpen: false, recoveryPath: null }),
  openSwitcher: () => set({ isSwitcherOpen: true }),
  closeSwitcher: () => set({ isSwitcherOpen: false }),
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
  openFolders: Set<string>;
  /** User's file-tree ordering preference. Survives remounts, so any component
   *  can read it without a provider owning it. */
  sortOrder: FileSortOrder;
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
  setOpenFolders: (folders: string[] | Set<string>) => void;
  toggleFolder: (path: string) => void;
  openFolder: (path: string) => void;
  setSortOrder: (order: FileSortOrder) => void;
  resetTree: () => void;
}

export const useVaultTreeStore = create<VaultTreeState>((set) => ({
  treeNodes: [],
  treeIndex: VaultTreeIndex.empty(),
  openFolders: new Set<string>(),
  sortOrder: "name-asc",

  setTreeNodes: (treeNodes) =>
    set({
      treeNodes,
      treeIndex: VaultTreeIndex.from(treeNodes),
    }),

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
      return { openFolders: next };
    }),

  toggleFolder: (path) =>
    set((state) => {
      const next = new Set(state.openFolders);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return { openFolders: next };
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
      return next ? { openFolders: next } : state;
    }),

  setSortOrder: (sortOrder) =>
    set((state) => (state.sortOrder === sortOrder ? state : { sortOrder })),

  resetTree: () =>
    set({
      treeNodes: [],
      treeIndex: VaultTreeIndex.empty(),
      openFolders: new Set(),
      sortOrder: "name-asc",
    }),
}));
