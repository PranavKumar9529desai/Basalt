import type { TagEntry } from "../types";

export type TagTreeSortOrder =
  | "count-desc"
  | "count-asc"
  | "name-asc"
  | "name-desc";

/** The one ordering definition for tag rows (flat lists and tree siblings). */
export function sortTagEntries(
  entries: TagEntry[],
  sortOrder: TagTreeSortOrder,
): TagEntry[] {
  return [...entries].sort((a, b) => {
    if (sortOrder === "count-desc") {
      return b.recursive - a.recursive || a.tag.localeCompare(b.tag);
    }
    if (sortOrder === "count-asc") {
      return a.recursive - b.recursive || a.tag.localeCompare(b.tag);
    }
    const order = a.tag.localeCompare(b.tag);
    return sortOrder === "name-asc" ? order : -order;
  });
}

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

/**
 * Arrange canonical tag keys into a tree. The backend already emits a row for
 * every ancestor with its distinct-note count, so a missing ancestor (older
 * payloads) falls back to summing children for display only.
 */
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
  const getOrCreate = (full: string): TagNode => {
    const hit = byPath.get(full);
    if (hit) return hit;
    const parts = full.split("/");
    const leaf = parts[parts.length - 1];
    const node: TagNode = { full, leaf, count: 0, entry: null, children: [] };
    byPath.set(full, node);
    if (parts.length === 1) {
      roots.set(full, node);
    } else {
      const parent = getOrCreate(parts.slice(0, -1).join("/"));
      parent.children.push(node);
    }
    return node;
  };
  for (const entry of tags) {
    const node = getOrCreate(entry.tag);
    node.entry = entry;
    node.count = entry.recursive;
  }
  const aggregate = (node: TagNode): number => {
    if (node.entry) {
      node.count = node.entry.recursive;
    } else {
      let total = 0;
      for (const child of node.children) total += aggregate(child);
      node.count = total;
    }
    node.children.sort(compare);
    return node.count;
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

/** Tags that own at least one descendant tag (`#a` for `#a/b`). */
export function makeHasNestedTag(keys: Set<string>): (key: string) => boolean {
  return (key) => {
    const prefix = `${key}/`;
    for (const candidate of keys) {
      if (candidate.startsWith(prefix)) return true;
    }
    return false;
  };
}

/** Every node with children, depth-first: the rows an expand-all controls. */
export function collectExpandableTags(nodes: TagNode[]): string[] {
  const out: string[] = [];
  const walk = (list: TagNode[]) => {
    for (const node of list) {
      if (node.children.length) {
        out.push(node.full);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}
