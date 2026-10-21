import type { TagEntry } from "../types";

export type TagTreeSortOrder =
  | "count-desc"
  | "count-asc"
  | "name-asc"
  | "name-desc";

export interface TagNode {
  full: string;
  leaf: string;
  count: number;
  entry: TagEntry | null;
  children: TagNode[];
}

export interface FlatTagRow {
  node: TagNode;
  depth: number;
  collapsible: boolean;
  collapsed: boolean;
}

export function buildTagTree(
  tags: TagEntry[],
  sortOrder: TagTreeSortOrder = "count-desc",
): TagNode[] {
  const compare = (a: TagNode, b: TagNode) => {
    if (sortOrder === "count-desc") return b.count - a.count || a.leaf.localeCompare(b.leaf);
    if (sortOrder === "count-asc") return a.count - b.count || a.leaf.localeCompare(b.leaf);
    const order = a.leaf.localeCompare(b.leaf);
    return sortOrder === "name-asc" ? order : -order;
  };
  const roots = new Map<string, TagNode>();
  const byPath = new Map<string, TagNode>();
  const getOrCreate = (full: string, leaf: string): TagNode => {
    const hit = byPath.get(full);
    if (hit) return hit;
    const node: TagNode = { full, leaf, count: 0, entry: null, children: [] };
    byPath.set(full, node);
    const slash = full.lastIndexOf("/");
    if (slash === -1) {
      roots.set(full, node);
    } else {
      const parentPath = full.slice(0, slash);
      const parent = getOrCreate(
        parentPath,
        parentPath.slice(parentPath.lastIndexOf("/") + 1),
      );
      if (!parent.children.some((child) => child.full === node.full)) {
        parent.children.push(node);
      }
    }
    return node;
  };
  for (const entry of tags) {
    const node = getOrCreate(entry.tag, entry.tag.split("/").pop() ?? entry.tag);
    node.entry = entry;
  }
  const aggregate = (node: TagNode): number => {
    let total = node.entry?.count ?? 0;
    for (const child of node.children) total += aggregate(child);
    node.count = total;
    node.children.sort(compare);
    return total;
  };
  const out = [...roots.values()];
  for (const root of out) aggregate(root);
  out.sort(compare);
  return out;
}

export function flattenTree(
  roots: TagNode[],
  collapsed: Set<string>,
  filter: string,
): FlatTagRow[] {
  const rows: FlatTagRow[] = [];
  const walk = (node: TagNode, depth: number) => {
    const isCollapsed = collapsed.has(node.full);
    const collapsible = node.children.length > 0;
    rows.push({ node, depth, collapsible, collapsed: isCollapsed });
    if (collapsible && !isCollapsed && !filter) {
      for (const child of node.children) walk(child, depth + 1);
    }
    // Filtered trees already contain only matching tag paths.
    if (filter) {
      for (const child of node.children) walk(child, depth + 1);
    }
  };
  for (const root of roots) walk(root, 0);
  return rows;
}
