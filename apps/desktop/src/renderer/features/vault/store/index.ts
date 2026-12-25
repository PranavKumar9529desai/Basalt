import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import {
  VaultTreeController,
  type VaultTreeSnapshot,
} from "../lib/vaultTreeController";
import type {
  FileSortOrder,
  FlatTreeNode,
  TreeDecodeResult,
  VaultTreeColumns,
} from "../types";

/**
 * The batch fields the tree reads. Re-exported from the pure controller for
 * existing store consumers/tests.
 */
export type { VaultTreeChangeBatch } from "../lib/vaultTreeController";
import type { VaultTreeChangeBatch } from "../lib/vaultTreeController";

interface VaultModalState {
  isRecoveryOpen: boolean;
  recoveryPath: string | null;
  openRecovery: (path?: string | null) => void;
  closeRecovery: () => void;
  reset: () => void;
}

export const useVaultModalStore = create<VaultModalState>()((set) => ({
  isRecoveryOpen: false,
  recoveryPath: null,
  openRecovery: (path = null) =>
    set({ isRecoveryOpen: true, recoveryPath: path }),
  closeRecovery: () => set({ isRecoveryOpen: false, recoveryPath: null }),
  reset: () => set({ isRecoveryOpen: false, recoveryPath: null }),
}));

export function resetVaultModalState(): void {
  useVaultModalStore.getState().reset();
}

export interface VaultTreeState extends VaultTreeSnapshot {
  setTreeNodes: (nodes: FlatTreeNode[]) => void;
  setSortedTreeNodes: (nodes: FlatTreeNode[]) => void;
  setTreeColumns: (columns: VaultTreeColumns) => void;
  setTreeIndex: (index: VaultTreeSnapshot["treeIndex"]) => void;
  applyTreeBytes: (data: unknown) => TreeDecodeResult;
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

const treeController = new VaultTreeController({
  onRefresh: () => {
    // Lazy import: `refreshTree` reads this store, so a static import would
    // close an import cycle (import/no-cycle) for no benefit — the module is
    // already in the graph wherever the tree is rendered.
    void import("../lib/refreshTree").then(({ refreshVaultTree }) =>
      refreshVaultTree(),
    );
  },
});

export function setActiveVaultSortOrder(sortOrder: FileSortOrder): void {
  treeController.setSortOrder(sortOrder);
}

/** Zustand adapter over the pure vault tree controller. */
export const useVaultTreeStore = create<VaultTreeState>()(
  subscribeWithSelector((set) => {
    treeController.subscribe((snapshot) => set(snapshot));
    return {
      ...treeController.getSnapshot(),
      setTreeNodes: (treeNodes) => treeController.setTreeNodes(treeNodes),
      setSortedTreeNodes: (treeNodes) =>
        treeController.setSortedTreeNodes(treeNodes),
      setTreeColumns: (columns) => treeController.setTreeColumns(columns),
      setTreeIndex: (index) => treeController.setTreeIndex(index),
      applyTreeBytes: (data) => treeController.applyTreeBytes(data),
      setOpenFolders: (folders) => treeController.setOpenFolders(folders),
      toggleFolder: (path) => treeController.toggleFolder(path),
      openFolder: (path) => treeController.openFolder(path),
      applyVaultChanges: (batch) => treeController.applyVaultChanges(batch),
      resetTree: () => treeController.resetTree(),
      reset: () => treeController.reset(),
    };
  }),
);
