import type { VaultTreeIndex } from "./treeIndex";
import type { FlatTreeNode } from "../types";

/**
 * Non-reactive O(1) lookup of a vault tree node by path in the vault-owned
 * tree index, with an optional materialized fallback list.
 */
export function findVaultNode(
  path: string | null | undefined,
  treeIndex?: VaultTreeIndex | null,
  fallbackNodes?: readonly FlatTreeNode[],
): FlatTreeNode | undefined {
  if (!path) return undefined;
  const indexed = treeIndex?.getByPath(path);
  if (indexed) return indexed;
  return fallbackNodes?.find((node) => node.path === path);
}
