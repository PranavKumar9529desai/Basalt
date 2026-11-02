import type { FlatTreeNode } from "../types";

/**
 * Filter a pre-order DFS flat tree down to the nodes visible under the currently open folders.
 *
 * For any folder at depth `d`, all recursive descendants immediately follow it and strictly
 * have `depth > d`. If a folder is not in `openFolders`, its entire descendant subtree is
 * skipped in one pass without string scanning or heap allocations (ADR-071).
 */
export function filterVisibleTreeNodes(
  sortedTreeNodes: readonly FlatTreeNode[],
  openFolders: ReadonlySet<string>,
): FlatTreeNode[] {
  const visible: FlatTreeNode[] = [];
  const len = sortedTreeNodes.length;

  for (let i = 0; i < len; i++) {
    const node = sortedTreeNodes[i]!;
    visible.push(node);

    if (node.kind === "folder" && !openFolders.has(node.path)) {
      const folderDepth = node.depth;
      while (i + 1 < len && sortedTreeNodes[i + 1]!.depth > folderDepth) {
        i++;
      }
    }
  }

  return visible;
}
