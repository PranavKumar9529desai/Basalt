import type { FlatTreeNode } from "../types";

/** Destination context for a create targeting a node: the parent folder path
 * (folders create inside themselves, files inside their parent) and the new
 * node's depth. Pure core of the controller's `deriveParentContext`. */
export function parentContextFor(node: FlatTreeNode): {
  parentPath: string;
  depth: number;
} {
  const isFolder = node.kind === "folder";
  const parentPath = isFolder
    ? node.path
    : (() => {
        const lastSlash = node.path.lastIndexOf("/");
        return lastSlash === -1 ? "" : node.path.slice(0, lastSlash);
      })();
  const parentDepth = isFolder ? node.depth : Math.max(0, node.depth - 1);
  return { parentPath, depth: parentDepth + 1 };
}
