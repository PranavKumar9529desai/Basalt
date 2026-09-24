import type { FlatTreeNode, LinkTarget } from "../types";

export function findLinkTarget(
  treeNodes: FlatTreeNode[],
  name: string,
): LinkTarget | undefined {
  const wanted = name.toLowerCase();
  const markdown = wanted.endsWith(".md") ? wanted : `${wanted}.md`;
  let folder: FlatTreeNode | undefined;
  for (let index = treeNodes.length - 1; index >= 0; index -= 1) {
    const node = treeNodes[index];
    if (
      node.kind === "folder" &&
      (node.name.toLowerCase() === wanted ||
        node.relPath.toLowerCase() === wanted ||
        node.path.toLowerCase() === wanted)
    ) {
      folder = node;
      break;
    }
  }
  if (folder) {
    return {
      type: "folder",
      path: folder.relPath,
      name: folder.name,
      relPath: folder.relPath,
    };
  }

  const note = treeNodes.find(
    (node) =>
      node.kind === "file" &&
      (node.name.toLowerCase() === wanted ||
        node.name.toLowerCase() === markdown ||
        node.relPath.toLowerCase() === wanted ||
        node.relPath.toLowerCase() === markdown ||
        node.path.toLowerCase() === wanted ||
        node.path.toLowerCase() === markdown),
  );
  return note
    ? {
        type: "note",
        path: note.path,
        name: note.name,
        relPath: note.relPath,
      }
    : undefined;
}
