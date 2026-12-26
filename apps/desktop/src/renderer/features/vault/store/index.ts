import {
  createSignalStore,
  type SignalStore,
} from "@workspace/utils/pure";
import {
  VaultTreeController,
  type VaultTreeSnapshot,
} from "../lib/vaultTreeController";
import { VaultTreeRefreshController } from "../lib/refreshTree";
import type { LinkKeyRules } from "../lib/treeIndex";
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

export interface VaultModalState {
  isRecoveryOpen: boolean;
  recoveryPath: string | null;
  openRecovery: (path?: string | null) => void;
  closeRecovery: () => void;
  reset: () => void;
}

export type VaultModalStore = SignalStore<VaultModalState>;

export function createVaultModalStore(): VaultModalStore {
  return createSignalStore<VaultModalState>((set) => ({
    isRecoveryOpen: false,
    recoveryPath: null,
    openRecovery: (path = null) =>
      set({ isRecoveryOpen: true, recoveryPath: path }),
    closeRecovery: () => set({ isRecoveryOpen: false, recoveryPath: null }),
    reset: () => set({ isRecoveryOpen: false, recoveryPath: null }),
  }));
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
  applyVaultChanges: (batch: VaultTreeChangeBatch) => void;
  resetTree: () => void;
  reset: () => void;
}

export type VaultTreeStore = SignalStore<VaultTreeState>;

/**
 * Vault-lifetime tree presentation: one controller/read model, one coalesced
 * refresh service, and one signal-backed store adapter.
 */
export interface VaultTreePresentation {
  readonly store: VaultTreeStore;
  readonly controller: VaultTreeController;
  readonly refresh: VaultTreeRefreshController;
  setLinkKeyRules(rules: LinkKeyRules | null): void;
  setActiveSortOrder(sortOrder: FileSortOrder): void;
  dispose(): void;
}

export interface VaultTreePresentationOptions {
  readonly refreshDelayMs?: number;
}

export function createVaultTreePresentation(
  options: VaultTreePresentationOptions = {},
): VaultTreePresentation {
  let refreshController: VaultTreeRefreshController;
  const controller = new VaultTreeController({
    refreshDelayMs: options.refreshDelayMs,
    onRefresh: () => refreshController.trigger(),
  });
  refreshController = new VaultTreeRefreshController({
    applyTreeBytes: (data) => controller.applyTreeBytes(data),
    reset: () => controller.reset(),
  });

  const methods: Pick<
    VaultTreeState,
    | "setTreeNodes"
    | "setSortedTreeNodes"
    | "setTreeColumns"
    | "setTreeIndex"
    | "applyTreeBytes"
    | "setOpenFolders"
    | "toggleFolder"
    | "openFolder"
    | "applyVaultChanges"
    | "resetTree"
    | "reset"
  > = {
    setTreeNodes: (treeNodes) => controller.setTreeNodes(treeNodes),
    setSortedTreeNodes: (treeNodes) => controller.setSortedTreeNodes(treeNodes),
    setTreeColumns: (columns) => controller.setTreeColumns(columns),
    setTreeIndex: (index) => controller.setTreeIndex(index),
    applyTreeBytes: (data) => controller.applyTreeBytes(data),
    setOpenFolders: (folders) => controller.setOpenFolders(folders),
    toggleFolder: (path) => controller.toggleFolder(path),
    openFolder: (path) => controller.openFolder(path),
    applyVaultChanges: (batch) => controller.applyVaultChanges(batch),
    resetTree: () => controller.resetTree(),
    reset: () => controller.reset(),
  };
  const store: VaultTreeStore = createSignalStore<VaultTreeState>(() => {
    const state = {} as VaultTreeState;
    Object.defineProperties(
      state,
      Object.getOwnPropertyDescriptors(controller.getSnapshot()),
    );
    Object.defineProperties(
      state,
      Object.getOwnPropertyDescriptors(methods),
    );
    return state;
  });
  const unsubscribe = controller.subscribe((snapshot) => {
    store.setState(snapshot);
  });

  return {
    store,
    controller,
    refresh: refreshController,
    setLinkKeyRules(rules): void {
      controller.setLinkKeyRules(rules);
    },
    setActiveSortOrder(sortOrder): void {
      controller.setSortOrder(sortOrder);
    },
    dispose(): void {
      unsubscribe();
      refreshController.dispose();
      controller.dispose();
    },
  };
}
