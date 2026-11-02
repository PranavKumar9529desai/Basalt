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
