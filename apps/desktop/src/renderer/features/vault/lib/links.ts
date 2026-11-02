import type { FlatTreeNode, LinkTarget } from "../types";
import { VaultTreeIndex } from "./treeIndex";

/**
 * Resolve a wikilink target against tree nodes or an indexed tree.
 * Delegates to VaultTreeIndex for O(1) resolution.
 */
export function findLinkTarget(
  treeNodesOrIndex: readonly FlatTreeNode[] | VaultTreeIndex,
  name: string,
  sourcePath?: string,
): LinkTarget | undefined {
  if (treeNodesOrIndex instanceof VaultTreeIndex) {
    return treeNodesOrIndex.findLinkTarget(name, sourcePath);
  }
  return VaultTreeIndex.from(treeNodesOrIndex).findLinkTarget(name, sourcePath);
}
