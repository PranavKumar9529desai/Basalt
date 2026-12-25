import type {
  SerializedSidedock,
  SerializedWorkspaceLeaf,
  SerializedWorkspaceNode,
  SerializedWorkspaceTabs,
  WorkspaceSnapshotV5,
} from "./schema";

/**
 * Persisted-data migration for the retired Assets dock view.
 *
 * Snapshots saved before the Assets view was removed still contain leaves
 * whose view type is `"assets"`. Drop those leaves, repair active/current tab
 * indices, remove emptied tab groups, and collapse a dock left with nothing.
 * Idempotent: a snapshot without asset leaves is returned unchanged.
 */
export function retireAssetsView(
  snapshot: WorkspaceSnapshotV5,
): WorkspaceSnapshotV5 {
  const main = pruneNode(snapshot.main, true) as SerializedWorkspaceNode;
  const left = pruneDock(snapshot.left);
  const right = pruneDock(snapshot.right);

  let active = snapshot.active;
  if (active !== null && !containsLeaf([main, ...left.children, ...right.children], active)) {
    active = null;
  }

  if (
    main === snapshot.main &&
    left === snapshot.left &&
    right === snapshot.right &&
    active === snapshot.active
  ) {
    return snapshot;
  }
  return { ...snapshot, main, left, right, active };
}

const ASSETS_VIEW_TYPE = "assets";

function isAssetsLeaf(leaf: SerializedWorkspaceLeaf): boolean {
  return leaf.state.type === ASSETS_VIEW_TYPE;
}

function pruneTabs(
  node: SerializedWorkspaceTabs,
  isRoot: boolean,
): SerializedWorkspaceNode | null {
  if (!node.children.some(isAssetsLeaf)) return node;
  const previousCurrent = node.children[node.currentTab];
  const children = node.children.filter((leaf) => !isAssetsLeaf(leaf));
  if (children.length === 0) {
    return isRoot
      ? { ...node, currentTab: 0, children: [] }
      : null;
  }
  const keptCurrent = previousCurrent && !isAssetsLeaf(previousCurrent)
    ? children.findIndex((leaf) => leaf.id === previousCurrent.id)
    : -1;
  const currentTab = keptCurrent >= 0
    ? keptCurrent
    : Math.min(node.currentTab, children.length - 1);
  return { ...node, currentTab, children };
}

function pruneNode(
  node: SerializedWorkspaceNode,
  isRoot: boolean,
): SerializedWorkspaceNode | null {
  if (node.type === "tabs") return pruneTabs(node, isRoot);

  let changed = false;
  const children: SerializedWorkspaceNode[] = [];
  for (const child of node.children) {
    const next = pruneNode(child, false);
    if (next !== child) changed = true;
    if (next !== null) children.push(next);
  }
  if (children.length === 0) {
    return isRoot
      ? { id: node.id, type: "tabs", currentTab: 0, children: [] }
      : null;
  }
  return changed ? { ...node, children } : node;
}

function pruneDock(dock: SerializedSidedock): SerializedSidedock {
  let changed = false;
  const children: SerializedWorkspaceNode[] = [];
  for (const child of dock.children) {
    const next = pruneNode(child, false);
    if (next !== child) changed = true;
    if (next !== null) children.push(next);
  }
  const collapsed = children.length === 0 && dock.children.length > 0
    ? true
    : dock.collapsed;
  if (!changed && collapsed === dock.collapsed) return dock;
  return { ...dock, children, collapsed };
}

function containsLeaf(
  nodes: SerializedWorkspaceNode[],
  id: string,
): boolean {
  for (const node of nodes) {
    if (node.type === "tabs") {
      if (node.children.some((leaf) => leaf.id === id)) return true;
    } else if (containsLeaf(node.children, id)) {
      return true;
    }
  }
  return false;
}
