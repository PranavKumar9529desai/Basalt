import type {
  LayoutNode,
  SplitNode,
  LeafNode,
  TabId,
  PaneId,
  TabGroupId,
} from "../types";

/**
 * Pane and group ids are persisted in the workspace snapshot, and a restored
 * tree owns ids from an earlier session. A per-process counter therefore mints
 * an id the snapshot already has (a fresh session starts at 0, the snapshot has
 * `pane-1`), and two leaves with one id mount two editors over one tab — the
 * split path then allocates without bound. A random suffix is unique across
 * sessions, so a restored tree and a fresh split cannot share an id.
 */
function makePaneId(): PaneId {
  return `pane-${crypto.randomUUID()}` as PaneId;
}

function makeTabGroupId(): TabGroupId {
  return `group-${crypto.randomUUID()}` as TabGroupId;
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

/**
 * Find any node (leaf or split) by pane id.
 *
 * Returned identity is preserved for unchanged subtrees: `mapLeaf`/`mapSplit`
 * only rebuild the path they touch, so a selector built on this returns the
 * same reference when a *sibling* changed. That is what lets each pane
 * subscribe to its own node instead of the whole tree.
 */
export function findNode(root: LayoutNode, paneId: PaneId): LayoutNode | null {
  if (root.id === paneId) return root;
  if (root.type === "leaf") return null;
  for (const child of root.children) {
    const found = findNode(child, paneId);
    if (found) return found;
  }
  return null;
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

export const MIN_PANE_FRACTION = 0.10; // 10% minimum partition fraction (ADR-043)

/**
 * Normalize an array of split child sizes so that:
 * 1. Each size is >= MIN_PANE_FRACTION
 * 2. The sum of all sizes is exactly 1.0 (within floating point precision)
 */
export function normalizeSplitSizes(sizes: (number | undefined)[]): number[] {
  const count = sizes.length;
  if (count <= 1) return [1.0];

  const defaultShare = 1 / count;
  const raw = sizes.map((s) =>
    typeof s === "number" && Number.isFinite(s) && s > 0 ? s : defaultShare,
  );

  // If even equal distribution cannot satisfy min fraction, return equal shares
  const minTotal = count * MIN_PANE_FRACTION;
  if (minTotal >= 1.0) {
    return Array.from({ length: count }, () => defaultShare);
  }

  // 1. Clamp each share to at least MIN_PANE_FRACTION
  const clamped = raw.map((s) => Math.max(MIN_PANE_FRACTION, s));

  // 2. Distribute remaining space above minimum fraction proportionally
  const availableExcess = 1.0 - minTotal;
  const rawExcess = clamped.map((s) => s - MIN_PANE_FRACTION);
  const rawExcessSum = rawExcess.reduce((acc, s) => acc + s, 0);

  if (rawExcessSum <= 0) {
    return Array.from({ length: count }, () => defaultShare);
  }

  return rawExcess.map(
    (e) => MIN_PANE_FRACTION + (e / rawExcessSum) * availableExcess,
  );
}

/**
 * Immutable self-healing normalizer for the layout tree (ADR-043).
 * Enforces:
 * 1. Leaf Minimality: Prunes empty leaves unless the tree collapses to 0 leaves.
 * 2. Root Void Guard: Never returns null or an empty split; falls back to an empty root leaf.
 * 3. Split Branch Degree Constraint: Splits with < 2 children are unwrapped or collapsed.
 * 4. Normalized Partition Geometry: All sibling sizes sum to exactly 1.0.
 */
export function healLayoutTree(node: LayoutNode | null): LayoutNode {
  if (!node) return createLeaf([]);

  if (node.type === "leaf") {
    return node;
  }

  // 1. Recursively heal children
  const healedChildren = node.children
    .map((c) => healLayoutTree(c))
    .filter(
      (child): child is LayoutNode =>
        child.type !== "leaf" || child.tabGroup.tabIds.length > 0,
    );

  // 2. Structural collapses
  if (healedChildren.length === 0) {
    return createLeaf([]);
  }

  if (healedChildren.length === 1) {
    const single = healedChildren[0];
    return { ...single, size: node.size ?? 1.0 };
  }

  // 3. Normalize partition sizes across sibling children
  const normalizedSizes = normalizeSplitSizes(healedChildren.map((c) => c.size));
  const sizedChildren = healedChildren.map((child, i) => ({
    ...child,
    size: normalizedSizes[i],
  }));

  return {
    ...node,
    children: sizedChildren,
  };
}


/** Find the parent split of a leaf. */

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

export type PaneDirection = "left" | "right" | "up" | "down";

interface AncestorStep {
  split: SplitNode;
  childIndex: number;
}

function pathToPane(
  node: LayoutNode,
  paneId: PaneId,
  ancestors: AncestorStep[],
): AncestorStep[] | null {
  if (node.type === "leaf") return node.id === paneId ? ancestors : null;
  for (let childIndex = 0; childIndex < node.children.length; childIndex += 1) {
    const child = node.children[childIndex];
    if (!child) continue;
    const found = pathToPane(child, paneId, [
      ...ancestors,
      { split: node, childIndex },
    ]);
    if (found) return found;
  }
  return null;
}

function alignedWith(
  orientation: SplitNode["orientation"],
  direction: PaneDirection,
): boolean {
  return (
    (orientation === "horizontal" &&
      (direction === "left" || direction === "right")) ||
    (orientation === "vertical" && (direction === "up" || direction === "down"))
  );
}

/**
 * Nearest pane in `direction`, walking out through nested splits. Split
 * orientation decides which axis a direction follows: horizontal children are
 * side by side, vertical children stacked. `collectLeaves` is pre-order, so a
 * subtree's first leaf sits on its left/top edge and its last on right/bottom.
 */
export function adjacentPane(
  root: LayoutNode,
  paneId: PaneId,
  direction: PaneDirection,
): PaneId | null {
  const ancestors = pathToPane(root, paneId, []);
  if (!ancestors) return null;
  const forward = direction === "right" || direction === "down";

  for (let depth = ancestors.length - 1; depth >= 0; depth -= 1) {
    const step = ancestors[depth];
    if (!step || !alignedWith(step.split.orientation, direction)) continue;
    const siblings = forward
      ? step.split.children.slice(step.childIndex + 1)
      : step.split.children.slice(0, step.childIndex).reverse();
    for (const sibling of siblings) {
      const leaves = collectLeaves(sibling);
      const facing = forward ? leaves[0] : leaves[leaves.length - 1];
      if (facing) return facing.id;
    }
  }
  return null;
}

/**
 * Leaves that touch the top of the pane column, ordered left → right.
 *
 * A horizontal split lays children side by side (all of them start at the top);
 * a vertical split stacks rows, so only the first child reaches the top. This is
 * the basalt form of Obsidian's top-edge walk (`updateFrameless`, entry.js
 * ~178735), which stamps `mod-top` on exactly these tab groups.
 */
export function topEdgeLeaves(root: LayoutNode): LeafNode[] {
  if (root.type === "leaf") return [root];
  const band = root.orientation === "horizontal" ? root.children : root.children.slice(0, 1);
  return band.flatMap(topEdgeLeaves);
}

/**
 * Pane sitting at each end of the header band.
 *
 * Window chrome belongs to one cell per edge, never to every pane: the caption
 * buttons, the dock toggle and the frame gutter are reserved here. Mirrors
 * Obsidian's `mod-top-left-space` / `mod-top-right-space`, which are stamped on
 * the leftmost/rightmost top tab group rather than on each group.
 */
export function bandEdgePaneIds(root: LayoutNode): { left: PaneId | null; right: PaneId | null } {
  const top = topEdgeLeaves(root);
  return {
    left: top[0]?.id ?? null,
    right: top[top.length - 1]?.id ?? null,
  };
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

/** Deserialize a layout node from persistence. v2 snapshots carry a
 *  preview tab id that v3 no longer has, so the group is rebuilt field by
 *  field instead of spread. */
export function deserializeNode(
  node: import("../types").SerializedLayoutNode | import("../types").SerializedLayoutNodeV2,
): LayoutNode {
  if (node.type === "leaf") {
    const group = node.tabGroup;
    return {
      id: node.id,
      type: "leaf",
      tabGroup: {
        id: group.id,
        tabIds: group.tabIds,
        activeTabId: group.activeTabId,
        isStacked: group.isStacked,
      },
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
