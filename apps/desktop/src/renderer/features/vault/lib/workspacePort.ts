import { useSyncExternalStore } from "react";
import type { UseVaultControllerReturn } from "../hooks/useVaultController";
import type { UseVaultMutationsReturn } from "../hooks/useVaultMutations";
import type { VaultSelectionApi } from "../hooks/useVaultSelection";

/** Live vault command surface for registry-mounted dock views. */
export interface VaultWorkspacePort {
  controller: UseVaultControllerReturn;
  mutations: UseVaultMutationsReturn;
  selection: VaultSelectionApi;
}

let current: VaultWorkspacePort | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function getVaultWorkspace(): VaultWorkspacePort | null {
  return current;
}

/**
 * Install the shell's live vault controller/mutations/selection. The shell
 * compares the three identities, so a render that changes none of them does
 * not wake dock views.
 */
export function installVaultWorkspace(next: VaultWorkspacePort): void {
  if (
    current?.controller === next.controller &&
    current.mutations === next.mutations &&
    current.selection === next.selection
  ) {
    return;
  }
  current = next;
  emit();
}

export function clearVaultWorkspace(): void {
  if (!current) return;
  current = null;
  emit();
}

export function subscribeVaultWorkspace(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Read one slice of the installed command surface. */
export function useVaultWorkspace<T>(
  selector: (state: VaultWorkspacePort | null) => T,
): T {
  return useSyncExternalStore(
    subscribeVaultWorkspace,
    () => selector(current),
    () => selector(current),
  );
}
