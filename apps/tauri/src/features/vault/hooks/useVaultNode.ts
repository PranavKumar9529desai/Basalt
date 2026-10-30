import { useVaultTreeStore } from "../store";
import type { FlatTreeNode } from "../types";

/**
 * Fast O(1) reactive lookup of a vault tree node by path.
 * Subscribes only to this specific node in treeIndex.byPath, avoiding
 * re-renders when unrelated tree nodes update.
 */
export function useVaultNode(
  path: string | null | undefined,
): FlatTreeNode | undefined {
  return useVaultTreeStore((s) => (path ? s.treeIndex.getByPath(path) : undefined));
}

/**
 * Non-reactive O(1) lookup of a vault tree node by path from the store index.
 * Replaces O(N) linear array scans across actions, context menus, and navigation.
 */
export function findVaultNode(
  path: string | null | undefined,
): FlatTreeNode | undefined {
  if (!path) return undefined;
  return useVaultTreeStore.getState().treeIndex.getByPath(path);
}
