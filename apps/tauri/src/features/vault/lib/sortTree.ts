import type { FileSortOrder, FlatTreeNode, SortOption } from "../types";

export type { FileSortOrder, SortOption };

export const SORT_OPTIONS: readonly SortOption[] = [
  { id: "name-asc", label: "File name (A to Z)" },
  { id: "name-desc", label: "File name (Z to A)" },
  { id: "mtime-desc", label: "Modified time (new to old)" },
  { id: "mtime-asc", label: "Modified time (old to new)" },
  { id: "ctime-desc", label: "Created time (new to old)" },
  { id: "ctime-asc", label: "Created time (old to new)" },
] as const;

/**
 * Sorts a flat pre-order DFS tree into the requested sort order while preserving
 * hierarchical integrity (parent folders always precede their descendants, and
 * siblings within every folder level are sorted according to the criteria).
 *
 * Folders are always grouped before files at every level, matching Obsidian behavior.
 */
export function sortFlatTree(
  nodes: readonly FlatTreeNode[],
  sortOrder: FileSortOrder = "name-asc",
): FlatTreeNode[] {
  if (nodes.length <= 1) return [...nodes];

  // Group nodes by parent relPath
  const byParent = new Map<string, FlatTreeNode[]>();
  for (const node of nodes) {
    const lastSlash = Math.max(node.relPath.lastIndexOf("/"), node.relPath.lastIndexOf("\\"));
    const parentRel = lastSlash === -1 ? "" : node.relPath.slice(0, lastSlash);
    let list = byParent.get(parentRel);
    if (!list) {
      list = [];
      byParent.set(parentRel, list);
    }
    list.push(node);
  }

  // Sibling comparator
  const compareSiblings = (a: FlatTreeNode, b: FlatTreeNode): number => {
    switch (sortOrder) {
      case "name-asc":
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      case "name-desc":
        return b.name.localeCompare(a.name, undefined, { sensitivity: "base", numeric: true });
      case "mtime-desc": {
        const diff = (b.mtime ?? 0) - (a.mtime ?? 0);
        return diff !== 0
          ? diff
          : a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      }
      case "mtime-asc": {
        const diff = (a.mtime ?? 0) - (b.mtime ?? 0);
        return diff !== 0
          ? diff
          : a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      }
      case "ctime-desc": {
        const diff = (b.ctime ?? 0) - (a.ctime ?? 0);
        return diff !== 0
          ? diff
          : a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      }
      case "ctime-asc": {
        const diff = (a.ctime ?? 0) - (b.ctime ?? 0);
        return diff !== 0
          ? diff
          : a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      }
    }
  };

  // Sort each sibling group: folders first, then files
  for (const list of byParent.values()) {
    const folders: FlatTreeNode[] = [];
    const files: FlatTreeNode[] = [];
    for (const item of list) {
      if (item.kind === "folder") {
        folders.push(item);
      } else {
        files.push(item);
      }
    }
    folders.sort(compareSiblings);
    files.sort(compareSiblings);
    list.length = 0;
    list.push(...folders, ...files);
  }

  // Re-emit pre-order DFS starting from vault root ("")
  const result: FlatTreeNode[] = [];
  function traverse(parentRel: string) {
    const children = byParent.get(parentRel);
    if (!children) return;
    for (const child of children) {
      result.push(child);
      if (child.kind === "folder") {
        traverse(child.relPath);
      }
    }
  }

  traverse("");
  return result;
}
