import type { FlatTreeNode, LinkTarget } from "../types";

export function findLinkTarget(
  treeNodes: FlatTreeNode[],
  name: string,
): LinkTarget | undefined {
  const wanted = name.toLowerCase().trim();
  if (!wanted) return undefined;

  const isExplicitFolder = wanted.endsWith("/");
  const folderTarget = isExplicitFolder ? wanted.slice(0, -1) : wanted;
  const markdown = wanted.endsWith(".md") ? wanted : `${wanted}.md`;

  if (!isExplicitFolder) {
    const note = treeNodes.find(
      (node) =>
        node.kind === "file" &&
        (node.name.toLowerCase() === wanted ||
          node.name.toLowerCase() === markdown ||
          node.path.toLowerCase() === wanted ||
          node.path.toLowerCase() === markdown),
    );
    if (note) {
      return {
        type: "note",
        path: note.path,
        name: note.name,
      };
    }
  }

  for (let index = treeNodes.length - 1; index >= 0; index -= 1) {
    const node = treeNodes[index];
    if (
      node.kind === "folder" &&
      (node.name.toLowerCase() === folderTarget ||
        node.path.toLowerCase() === folderTarget)
    ) {
      return {
        type: "folder",
        path: node.path,
        name: node.name,
      };
    }
  }

  return undefined;
}
