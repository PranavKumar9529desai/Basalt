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
import type { FlatTreeNode } from "./types";

export type {
  VaultTreeChangeBatch,
  VaultTreeController,
  VaultTreeControllerOptions,
  VaultTreeSnapshot,
} from "./lib/vaultTreeController";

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

export const vaultRuntimeDescriptor: VaultRuntimeDescriptor = {
  id: "vault",
  name: "vault",
  activate: activateVaultRuntime,
};
