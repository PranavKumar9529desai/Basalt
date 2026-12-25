import type { FlatTreeNode, VaultTreeColumns } from "../types";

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

/**
 * Columnar ancestor-stack visibility. A row is visible only when every open
 * ancestor folder on the depth stack is expanded; closing an ancestor hides
 * the whole subtree even when a nested folder is still remembered as open.
 * Works directly over typed columns and matching Rust's pre-order rows.
 */
export function filterVisibleRows(
  columns: VaultTreeColumns,
  openFolders: ReadonlySet<string>,
): Uint32Array {
  const count = columns.count;
  if (count === 0) return new Uint32Array(0);
  const flags = columns.flags;
  const depth = columns.depth;
  const paths = columns.paths;
  const result = new Uint32Array(count);
  const stackDepths: number[] = [];
  const stackClosed: boolean[] = [];
  let visibleCount = 0;
  let hiddenAncestors = 0;

  for (let row = 0; row < count; row++) {
    const rowDepth = depth[row]!;
    while (
      stackDepths.length > 0 &&
      stackDepths[stackDepths.length - 1]! >= rowDepth
    ) {
      stackDepths.pop();
      if (stackClosed.pop()) hiddenAncestors--;
    }
    if (hiddenAncestors === 0) result[visibleCount++] = row;
    if ((flags[row]! & 1) !== 0) {
      const closed = !openFolders.has(paths[row]!);
      stackDepths.push(rowDepth);
      stackClosed.push(closed);
      if (closed) hiddenAncestors++;
    }
  }

  return visibleCount === count
    ? result
    : result.slice(0, visibleCount);
}

export interface VisibleTreeCacheKey {
  readonly treeVersion: number;
  readonly openFoldersVersion: number;
  readonly sortOrder: string;
}

export interface VisibleTreeSelection {
  readonly key: VisibleTreeCacheKey;
  readonly rows: Uint32Array;
  readonly nodes: FlatTreeNode[];
}

function sameCacheKey(
  a: VisibleTreeCacheKey | null,
  b: VisibleTreeCacheKey,
): boolean {
  return (
    a !== null &&
    a.treeVersion === b.treeVersion &&
    a.openFoldersVersion === b.openFoldersVersion &&
    a.sortOrder === b.sortOrder
  );
}

/**
 * One-entry projection cache keyed by
 * `(treeVersion, openFoldersVersion, sortOrder)`. Owned by the vault tree
 * controller; readers get the cached visible rows until any key changes.
 */
export class VisibleTreeCache {
  private entry: VisibleTreeSelection | null = null;

  get(key: VisibleTreeCacheKey): VisibleTreeSelection | null {
    return sameCacheKey(this.entry?.key ?? null, key) ? this.entry : null;
  }

  set(entry: VisibleTreeSelection): VisibleTreeSelection {
    this.entry = entry;
    return entry;
  }

  /** Re-key the current selection when metadata patches bump only the tree
   *  version while keeping the same visible node array identity. */
  rekey(key: VisibleTreeCacheKey): void {
    if (!this.entry) return;
    this.entry = { ...this.entry, key };
  }

  clear(): void {
    this.entry = null;
  }
}
