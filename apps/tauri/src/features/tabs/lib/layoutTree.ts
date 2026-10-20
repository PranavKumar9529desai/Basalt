import type {
  LayoutNode,
  SplitNode,
  LeafNode,
  TabId,
  PaneId,
  TabGroupId,
} from "../types";

let nextPaneId = 0;

function makePaneId(): PaneId {
  return `pane-${++nextPaneId}` as PaneId;
}

function makeTabGroupId(): TabGroupId {
  return `group-${++nextPaneId}` as TabGroupId;
}

/** Create a leaf node containing a single tab group. */
export function createLeaf(tabIds: TabId[] = []): LeafNode {
  return {
    id: makePaneId(),
    type: "leaf",
    tabGroup: {
      id: makeTabGroupId(),
      tabIds,
      activeTabId: tabIds.length > 0 ? tabIds[tabIds.length - 1] : null,
      previewTabId: null,
    },
  };
}

/** Create a split node with two children. Children get equal half shares. */
export function createSplit(
  orientation: "horizontal" | "vertical",
  first: LayoutNode,
  second: LayoutNode,
): SplitNode {
  return {
    id: makePaneId(),
    type: "split",
    orientation,
    children: [
      { ...first, size: 0.5 },
      { ...second, size: 0.5 },
    ],
  };
}

/** Find a leaf node by pane ID. */
export function findLeaf(root: LayoutNode, paneId: PaneId): LeafNode | null {
  if (root.type === "leaf") {
    return root.id === paneId ? root : null;
  }
  for (const child of root.children) {
    const found = findLeaf(child, paneId);
    if (found) return found;
  }
  return null;
}

/** Find the leaf containing a specific tab. */
export function findLeafByTab(root: LayoutNode, tabId: TabId): LeafNode | null {
  if (root.type === "leaf") {
    return root.tabGroup.tabIds.includes(tabId) ? root : null;
  }
  for (const child of root.children) {
    const found = findLeafByTab(child, tabId);
    if (found) return found;
  }
  return null;
}

/** Immutably map over the single leaf at `paneId`, returning the new tree. */
export function mapLeaf(
  root: LayoutNode,
  paneId: PaneId,
  updater: (leaf: LeafNode) => LeafNode,
): LayoutNode {
  if (root.type === "leaf") {
    return root.id === paneId ? updater(root) : root;
  }
  let changed = false;
  const children = root.children.map((child) => {
    const next = mapLeaf(child, paneId, updater);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/** Immutably map over every leaf in the tree. */
export function mapLeaves(
  root: LayoutNode,
  updater: (leaf: LeafNode) => LeafNode,
): LayoutNode {
  if (root.type === "leaf") return updater(root);
  let changed = false;
  const children = root.children.map((child) => {
    const next = mapLeaves(child, updater);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/**
 * Recursively remove leaves whose tabGroup has zero tabIds. After removal,
 * any split with a single child is unwrapped to that child. Used at v2
 * hydration to heal persisted snapshots containing empty splits (e.g. an
 * accidental split with no active tab that persisted across sessions).
 */
export function pruneEmptyLeaves(root: LayoutNode): LayoutNode {
  if (root.type === "leaf") return root;
  const pruned = root.children
    .map((child) => pruneEmptyLeaves(child))
    .filter(
      (child): child is LayoutNode =>
        child.type !== "leaf" || child.tabGroup.tabIds.length > 0,
    );
  if (pruned.length === 0) {
    const leaves = collectLeaves(root);
    return leaves[0] ?? root;
  }
  if (pruned.length === 1) return pruned[0];
  return { ...root, children: pruned };
}

/** Find the parent split of a leaf. */
export function findParent(
  root: LayoutNode,
  childId: PaneId,
): SplitNode | null {
  if (root.type === "leaf") return null;
  for (const child of root.children) {
    if (child.id === childId) return root;
    const found = findParent(child, childId);
    if (found) return found;
  }
  return null;
}

/** Find a split node by id (sash resize targets a split, not a leaf). */
export function findSplit(root: LayoutNode, splitId: PaneId): SplitNode | null {
  if (root.type === "split") {
    if (root.id === splitId) return root;
    for (const child of root.children) {
      const found = findSplit(child, splitId);
      if (found) return found;
    }
  }
  return null;
}

/** Immutably map over the split node at `splitId`, returning the new tree. */
export function mapSplit(
  root: LayoutNode,
  splitId: PaneId,
  updater: (split: SplitNode) => SplitNode,
): LayoutNode {
  if (root.type === "leaf") return root;
  if (root.id === splitId) return updater(root);
  let changed = false;
  const children = root.children.map((child) => {
    const next = mapSplit(child, splitId, updater);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/** Remove a leaf from the tree and unwrap single-child splits. */
export function removeLeaf(
  root: LayoutNode,
  paneId: PaneId,
): LayoutNode | null {
  if (root.type === "leaf") {
    return root.id === paneId ? null : root;
  }

  const newChildren = root.children
    .map((child) => removeLeaf(child, paneId))
    .filter((child): child is LayoutNode => child !== null);

  if (newChildren.length === 0) return null;
  if (newChildren.length === 1) return newChildren[0];

  return { ...root, children: newChildren };
}

export interface SplitResult {
  root: LayoutNode;
  newLeafId: PaneId;
}

export type SplitPlacement = "before" | "after";

/**
 * Split a leaf in the given direction, creating a new sibling. `placement`
 * "after" puts the fresh pane to the right/below (second child); "before" puts
 * it to the left/above (first child) — used by edge-drop split zones.
 * Returns the new tree and the NEW leaf's id.
 */
/** Split a leaf in the given direction, creating a new sibling. `placement`
 * "after" puts the fresh pane to the right/below (second child); "before" puts
 * it to the left/above (first child) — used by edge-drop split zones.
 * Returns the new tree and the NEW leaf's id. */
export function splitLeaf(
  root: LayoutNode,
  targetId: PaneId,
  direction: "horizontal" | "vertical",
  newTabIds: TabId[] = [],
  placement: SplitPlacement = "after",
): SplitResult {
  if (root.type === "leaf") {
    if (root.id !== targetId) return { root, newLeafId: targetId };
    const newLeaf = createLeaf(newTabIds);
    newLeaf.tabGroup.isStacked = root.tabGroup.isStacked;
    const split = createSplit(direction, root, newLeaf);
    // createSplit orders [existing, new]; "before" drag directions (left/top)
    // need [new, existing]. Each child carries its own size, so a plain swap
    // preserves proportions.
    if (placement === "before") split.children.reverse();
    return { root: split, newLeafId: newLeaf.id };
  }

  let newLeafId = targetId;
  const newChildren = root.children.map((child) => {
    const result = splitLeaf(child, targetId, direction, newTabIds, placement);
    if (result.root !== child) {
      newLeafId = result.newLeafId;
    }
    return result.root;
  });

  return {
    root: { ...root, children: newChildren },
    newLeafId,
  };
}

/** Collect all leaf nodes in tree order. */
export function collectLeaves(root: LayoutNode): LeafNode[] {
  if (root.type === "leaf") return [root];
  return root.children.flatMap(collectLeaves);
}

/** Serialize a layout node for persistence. */
export function serializeNode(
  node: LayoutNode,
): import("../types").SerializedLayoutNode {
  if (node.type === "leaf") {
    return {
      id: node.id,
      type: "leaf",
      tabGroup: { ...node.tabGroup },
      size: node.size,
    };
  }
  return {
    id: node.id,
    type: "split",
    orientation: node.orientation,
    children: node.children.map(serializeNode),
    size: node.size,
  };
}

/** Deserialize a layout node from persistence. */
export function deserializeNode(
  node: import("../types").SerializedLayoutNode,
): LayoutNode {
  if (node.type === "leaf") {
    return {
      id: node.id,
      type: "leaf",
      tabGroup: { ...node.tabGroup },
      size: node.size,
    };
  }
  return {
    id: node.id,
    type: "split",
    orientation: node.orientation,
    children: node.children.map(deserializeNode),
    size: node.size,
  };
}
