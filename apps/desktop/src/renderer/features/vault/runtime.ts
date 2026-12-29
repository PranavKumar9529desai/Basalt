/**
 * Boot-safe runtime entry (ADR-0150): pure vault tree controller and
 * activation. React views, hooks, zustand adapters, and refresh wiring stay
 * behind the lazy `index.ts` entry.
 */
import {
  createVaultTreeController,
  type VaultTreeChangeBatch,
  type VaultTreeController,
  type VaultTreeControllerOptions,
  type VaultTreeSnapshot,
} from "./lib/vaultTreeController";
import { VaultTreeIndex, type TreeIndexDecodeResult } from "./lib/treeIndex";
import { findVaultNode } from "./lib/findNode";

export const createVaultTreeLinkKeyRules = VaultTreeIndex.createLinkKeyRules;
export const findVaultTreeNode = findVaultNode;
import { SORT_OPTIONS, type FlatTreeNode, type SortOption } from "./types";

export {
  createVaultModalStore,
  createVaultTreePresentation,
  type VaultModalState,
  type VaultModalStore,
  type VaultTreePresentation,
  type VaultTreePresentationOptions,
  type VaultTreeState,
  type VaultTreeStore,
} from "./store";
export {
  createVaultExplorerStore,
  type ExplorerGhostNode,
  type VaultExplorerState,
  type VaultExplorerStore,
} from "./store/explorer";
export type { LinkKeyRules } from "./lib/treeIndex";
export { filterVisibleRows } from "./lib/visibleNodes";
export { decodeBinaryTree as decodeVaultBinaryTree } from "./lib/binaryTree";
export { parseInlineName, resolveRenameName } from "./lib/names";
export { parentContextFor } from "./lib/parentContext";
export type {
  VaultTreeChangeBatch,
  VaultTreeController,
  VaultTreeControllerOptions,
  VaultTreeSnapshot,
} from "./lib/vaultTreeController";

export const VAULT_SORT_OPTIONS: readonly SortOption[] = SORT_OPTIONS;

export function decodeTreeIndex(
  data: unknown,
  version = 0,
): TreeIndexDecodeResult {
  return VaultTreeIndex.decode(data, version);
}

export function createEmptyTreeIndex(version = 0): VaultTreeIndex {
  return VaultTreeIndex.empty(version);
}

export function createTreeIndexFromNodes(
  nodes: readonly FlatTreeNode[],
  version = 0,
): VaultTreeIndex {
  return VaultTreeIndex.from(nodes, version);
}

export interface VaultRuntimeActivation {
  readonly id: "vault";
  readonly name: "vault";
  readonly controller: VaultTreeController;
  getSnapshot(): VaultTreeSnapshot;
  setTreeNodes(nodes: FlatTreeNode[]): void;
  applyVaultChanges(batch: VaultTreeChangeBatch): void;
  reset(): void;
  dispose(): void;
}

export interface VaultRuntimeDescriptor {
  readonly id: "vault";
  readonly name: "vault";
  activate(options?: VaultTreeControllerOptions): VaultRuntimeActivation;
}

export function activateVaultRuntime(
  options?: VaultTreeControllerOptions,
): VaultRuntimeActivation {
  const controller = createVaultTreeController(options);
  return {
    id: "vault",
    name: "vault",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    setTreeNodes: (nodes) => controller.setTreeNodes(nodes),
    applyVaultChanges: (batch) => controller.applyVaultChanges(batch),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const vaultRuntimeDescriptor: VaultRuntimeDescriptor = Object.freeze({
  id: "vault",
  name: "vault",
  activate: activateVaultRuntime,
});
