import { dirname } from "@workspace/ui";
import type { FlatTreeNode } from "../types";

/** Destination context for a create targeting a node: the parent folder path
 * (folders create inside themselves, files inside their parent) and the new
 * node's depth. Pure core of the controller's `deriveParentContext`. */
export function parentContextFor(node: FlatTreeNode): {
  parentPath: string;
  depth: number;
} {
  const isFolder = node.kind === "folder";
  const parentPath = isFolder ? node.path : dirname(node.path);
  const parentDepth = isFolder ? node.depth : Math.max(0, node.depth - 1);
  return { parentPath, depth: parentDepth + 1 };
}
