import { WorkspaceItem, WorkspaceParent, withSuppressedPruning } from "./WorkspaceItem";
import { WorkspaceLeaf, leafHistoryWindow, restoreScrollOffsets, snapshotScrollOffsets, withScrollPreservation } from "./WorkspaceLeaf";
import type { GetLeafOptions, Workspace, WorkspacePaneDirection, WorkspaceSide } from "./Workspace";
import { WorkspaceSidedock, type SidedockSide } from "./WorkspaceSidedock";
import { WorkspaceRoot, WorkspaceSplit, type SplitDirection } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import type {
  SerializedSidedock,
  SerializedWorkspaceLeaf,
  SerializedWorkspaceNode,
  SerializedWorkspaceSplit,
  SerializedWorkspaceTabs,
} from "../persistence/schema";

/**
 * Private layout primitives for `Workspace` (not exported from the feature
 * barrel): tree walks, hydration builders, and split surgery shared by the
 * coordinator's leaf operations.
 */
export type AdjacentDirection = "left" | "right" | "up" | "down";
export type CreateId = (prefix: string) => string;

export function walkTree(item: WorkspaceItem, visit: (item: WorkspaceItem) => void): void {
  visit(item);
  if (item instanceof WorkspaceParent) {
    for (const child of item.children.slice()) walkTree(child, visit);
  }
}

/** Dispose every disposable node in a tree (tabs, splits, docks, leaves). */
export function disposeTree(item: WorkspaceItem): void {
  walkTree(item, (node) => {
    if (node instanceof WorkspaceTabs) node.dispose();
    if (node instanceof WorkspaceSidedock) node.dispose();
    else if (node instanceof WorkspaceSplit) node.dispose();
    if (node instanceof WorkspaceLeaf) node.dispose();
  });
}

export function tabsOfLeaf(leaf: WorkspaceLeaf): WorkspaceTabs | null {
  return leaf.parent instanceof WorkspaceTabs ? leaf.parent : null;
}

export function sidedockOfLeaf(leaf: WorkspaceLeaf): WorkspaceSidedock | null {
  let current: WorkspaceItem | null = (leaf.parent as unknown as WorkspaceItem | null) ?? null;
  while (current) {
    if (current instanceof WorkspaceSidedock) return current;
    current = (current.parent as unknown as WorkspaceItem | null) ?? null;
  }
  return null;
}

export function firstTabsIn(tree: WorkspaceItem): WorkspaceTabs | null {
  let found: WorkspaceTabs | null = null;
  walkTree(tree, (item) => {
    if (!found && item instanceof WorkspaceTabs) found = item;
  });
  return found;
}

export function collectLeaves(tree: WorkspaceItem): WorkspaceLeaf[] {
  const leaves: WorkspaceLeaf[] = [];
  walkTree(tree, (item) => {
    if (item instanceof WorkspaceLeaf) leaves.push(item);
  });
  return leaves;
}

/** Resolve the leaf a DOM event originated in, via `data-leaf-id` holders. */
export function leafFromEvent(
  event: Event,
  byId: (id: string) => WorkspaceLeaf | null,
): WorkspaceLeaf | null {
  const target = event.target as HTMLElement | null;
  const holder = target?.closest?.("[data-leaf-id]") as HTMLElement | null;
  const id = holder?.dataset.leafId;
  return id ? byId(id) : null;
}

/** Find the pane occupying the top-right corner of a split subtree. */
export function topRightTabsIn(item: WorkspaceItem): WorkspaceTabs | null {
  let cur: WorkspaceItem | undefined = item;
  while (cur) {
    if (cur instanceof WorkspaceTabs) return cur;
    if (cur instanceof WorkspaceParent && cur.children.length > 0) {
      const next: WorkspaceItem | undefined =
        cur instanceof WorkspaceSplit && cur.direction === "horizontal"
          ? cur.children[cur.children.length - 1]
          : cur.children[0];
      cur = next;
      continue;
    }
    return null;
  }
  return null;
}

/** Find the pane occupying the top-left corner of a split subtree. */
export function topLeftTabsIn(item: WorkspaceItem): WorkspaceTabs | null {
  let cur: WorkspaceItem | undefined = item;
  while (cur) {
    if (cur instanceof WorkspaceTabs) return cur;
    if (cur instanceof WorkspaceParent && cur.children.length > 0) {
      cur = cur.children[0];
      continue;
    }
    return null;
  }
  return null;
}

/**
 * Panes on the top row of a subtree: a horizontal split puts every child's
 * top row on the global top edge; a vertical split (or sidedock) only its
 * first child's.
 */
export function topRowTabsIn(item: WorkspaceItem, out: WorkspaceTabs[] = []): WorkspaceTabs[] {
  if (item instanceof WorkspaceTabs) {
    out.push(item);
    return out;
  }
  if (item instanceof WorkspaceParent) {
    const horizontal = item instanceof WorkspaceSplit && item.direction === "horizontal";
    for (const child of horizontal ? item.children : item.children.slice(0, 1)) {
      topRowTabsIn(child, out);
    }
  }
  return out;
}

/** Nearest neighbouring pane in a direction; tree order breaks zero-rect ties. */
export function adjacentTabsByDirection(
  panes: WorkspaceTabs[],
  current: WorkspaceTabs | null,
  direction: AdjacentDirection,
): WorkspaceTabs | null {
  const visible = panes.filter((pane) => pane.leaves.length > 0);
  if (!current || visible.length < 2) return null;
  const currentIndex = visible.indexOf(current);
  if (currentIndex === -1) return null;
  const rectOf = (pane: WorkspaceTabs) => pane.containerEl.getBoundingClientRect();
  const currentRect = rectOf(current);
  const hasRects = visible.some((pane) => {
    const rect = rectOf(pane);
    return rect.width > 0 || rect.height > 0;
  });
  if (!hasRects) {
    const delta = direction === "left" || direction === "up" ? -1 : 1;
    return visible[currentIndex + delta] ?? null;
  }
  let best: WorkspaceTabs | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const pane of visible) {
    if (pane === current) continue;
    const rect = rectOf(pane);
    const dx = rect.left + rect.width / 2 - (currentRect.left + currentRect.width / 2);
    const dy = rect.top + rect.height / 2 - (currentRect.top + currentRect.height / 2);
    const inDirection =
      direction === "left" ? dx < 0 : direction === "right" ? dx > 0 : direction === "up" ? dy < 0 : dy > 0;
    if (!inDirection) continue;
    const score =
      direction === "left" || direction === "right"
        ? Math.abs(dx) + Math.abs(dy) * 4
        : Math.abs(dy) + Math.abs(dx) * 4;
    if (score < bestScore) {
      bestScore = score;
      best = pane;
    }
  }
  return best;
}

function inSidedockSubtree(item: WorkspaceItem): boolean {
  for (let cur = item.parent as WorkspaceItem | null; cur; cur = cur.parent as WorkspaceItem | null) {
    if (cur instanceof WorkspaceSidedock) return true;
  }
  return false;
}

/**
 * Insert `pane` beside `targetTabs` along `direction`: reuse a matching
 * parent split (halving the target's share) or wrap the target in a new
 * split (sidedock parents wrap instead — a dock is a single column). Returns
 * false when the target has no parent (caller seeds a fallback pane).
 */
export function insertPaneBeside(
  targetTabs: WorkspaceTabs,
  pane: WorkspaceTabs,
  direction: SplitDirection,
  before: boolean,
  createId: CreateId,
): boolean {
  const effectiveDirection: SplitDirection = inSidedockSubtree(targetTabs) ? "vertical" : direction;
  const parent = targetTabs.parent;
  if (parent instanceof WorkspaceSplit && !(parent instanceof WorkspaceSidedock) && parent.direction === effectiveDirection) {
    if (targetTabs.dimension !== null) {
      const half = targetTabs.dimension / 2;
      targetTabs.dimension = half;
      pane.dimension = half;
    }
    const at = parent.children.indexOf(targetTabs);
    parent.insertChild(pane, before ? at : at + 1);
    return true;
  }
  if (parent instanceof WorkspaceParent) {
    const inheritedDimension = targetTabs.dimension;
    targetTabs.dimension = null;
    const wrap = new WorkspaceSplit({ id: createId("split"), direction: effectiveDirection, dimension: inheritedDimension });
    parent.replaceChild(targetTabs, wrap);
    if (before) {
      wrap.insertChild(pane, 0);
      wrap.insertChild(targetTabs, 1);
    } else {
      wrap.insertChild(targetTabs, 0);
      wrap.insertChild(pane, 1);
    }
    return true;
  }
  return false;
}

function buildLeaf(node: SerializedWorkspaceLeaf): WorkspaceLeaf {
  // Strip session-local `docEpoch` from persisted state so a new session's
  // first `nextDocEpoch()` cannot collide with a saved epoch and trigger a
  // false rename rekey in EditorController.
  const { docEpoch: _persistedDocEpoch, ...restoredState } = node.state.state;
  const leaf = new WorkspaceLeaf({
    id: node.id,
    viewType: node.state.type,
    state: restoredState,
    pinned: node.pinned ?? false,
  });
  // Persisted back/forward stacks ride in the view state
  // (`state.history` / `state.historyIndex`, see migrateV3ToV4).
  const rawHistory = node.state.state.history;
  if (Array.isArray(rawHistory) && rawHistory.length > 0) {
    const entries = rawHistory.filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === "object" && entry !== null && !Array.isArray(entry),
    );
    if (entries.length > 0) {
      const rawIndex = node.state.state.historyIndex;
      const index = typeof rawIndex === "number" ? rawIndex : entries.length - 1;
      leaf.history.restore(leafHistoryWindow(entries.map((entry) => ({ ...entry })), index));
    }
  }
  return leaf;
}

// Hydration assembles children directly, then syncs DOM once per parent.
function adoptChildren(parent: WorkspaceParent, children: WorkspaceItem[]): void {
  for (const child of children) child.parent = parent;
  parent.children = children;
  (parent as unknown as { syncChildrenDom(): void }).syncChildrenDom();
  parent.recomputeChildrenDimensions();
}

function buildTabs(node: SerializedWorkspaceTabs): WorkspaceTabs {
  const tabs = new WorkspaceTabs({ id: node.id, stacked: node.stacked ?? false, dimension: node.dimension ?? null });
  tabs.currentTab = node.children.length === 0 ? 0 : Math.min(Math.max(0, node.currentTab), node.children.length - 1);
  adoptChildren(tabs, node.children.map((child) => buildLeaf(child)));
  return tabs;
}

function buildSplit(node: SerializedWorkspaceSplit, createId: CreateId): WorkspaceSplit {
  const split = new WorkspaceSplit({ id: node.id, direction: node.direction, dimension: node.dimension ?? null });
  adoptChildren(split, node.children.map((child) => buildNode(child, createId)));
  return split;
}
function buildNode(node: SerializedWorkspaceNode, createId: CreateId): WorkspaceItem {
  return node.type === "tabs" ? buildTabs(node) : buildSplit(node, createId);
}
export function buildRoot(node: SerializedWorkspaceNode, createId: CreateId): WorkspaceRoot {
  if (node.type === "tabs") {
    const root = new WorkspaceRoot(createId("root"), "horizontal");
    adoptChildren(root, [buildTabs(node)]);
    return root;
  }
  const root = new WorkspaceRoot(node.id, node.direction, node.dimension ?? null);
  adoptChildren(root, node.children.map((child) => buildNode(child, createId)));
  return root;
}
export function buildSidedock(node: SerializedSidedock, side: SidedockSide, createId: CreateId): WorkspaceSidedock {
  const dock = new WorkspaceSidedock({ id: node.id, side, collapsed: node.collapsed, width: node.width });
  adoptChildren(dock, node.children.map((child) => buildNode(child, createId)));
  return dock;
}

// Leaf lifecycle operations, implemented against the owning `Workspace`
// (whose public coordinator methods they drive) so `Workspace.ts` stays a
// thin deep delegator within the per-file line budget.
function sideTreeOf(ws: Workspace, side: WorkspaceSide): WorkspaceRoot | WorkspaceSidedock {
  return side === "main" ? ws.rootSplit : side === "left" ? ws.leftSplit : ws.rightSplit;
}
function sideOfLeafImpl(leaf: WorkspaceLeaf): WorkspaceSide {
  const sidedock = sidedockOfLeaf(leaf);
  return sidedock ? sidedock.side : "main";
}
export function findReusableLeaf(ws: Workspace, requestedType: string | undefined): WorkspaceLeaf | null {
  for (const candidate of [ws.activeLeaf, ws.mostRecentNavigationLeaf]) {
    if (!candidate || candidate.pinned) continue;
    if (!ws.isNavigationView(candidate.viewType)) continue;
    if (requestedType !== undefined && candidate.viewType !== requestedType) continue;
    return candidate;
  }
  return null;
}
export function createLeafInActiveTabs(ws: Workspace, viewType: string, state?: Record<string, unknown>): WorkspaceLeaf {
  const activeTabs = ws.activeLeaf ? tabsOfLeaf(ws.activeLeaf) : null;
  const activeIsNavigation = ws.activeLeaf ? ws.isNavigationView(ws.activeLeaf.viewType) : false;
  let tabs: WorkspaceTabs | null = null;
  if (activeTabs && (!ws.isNavigationView(viewType) || activeIsNavigation)) tabs = activeTabs;
  if (!tabs && ws.mostRecentNavigationLeaf) tabs = tabsOfLeaf(ws.mostRecentNavigationLeaf);
  tabs ??= firstTabsIn(ws.rootSplit) ?? ws.ensureRootTabs();
  ws.bindItem(tabs);
  const leaf = ws.createLeaf(viewType, state);
  tabs.insertChild(leaf);
  return leaf;
}
export function splitLeafToNewLeaf(
  ws: Workspace,
  anchor: WorkspaceLeaf | null,
  viewType: string,
  state: Record<string, unknown> | undefined,
  direction: SplitDirection = "horizontal",
): WorkspaceLeaf {
  const newLeaf = ws.createLeaf(viewType, state);
  return withScrollPreservation(anchor?.containerEl ?? newLeaf.containerEl, () => {
    const anchorTabs = anchor ? tabsOfLeaf(anchor) : null;
    if (!anchorTabs || !anchorTabs.parent) {
      ws.ensureRootTabs().insertChild(newLeaf);
      return newLeaf;
    }
    const newTabs = ws.createTabs();
    newTabs.insertChild(newLeaf);
    const desired: SplitDirection = anchor?.isInSidedock() ? "vertical" : direction;
    if (!insertPaneBeside(anchorTabs, newTabs, desired, false, (p) => ws.nextId(p))) {
      ws.ensureRootTabs().insertChild(newLeaf);
    }
    return newLeaf;
  });
}
export function getLeafImpl(ws: Workspace, options: GetLeafOptions = {}): WorkspaceLeaf {
  const explicit = options.leaf;
  if (explicit && !explicit.pinned && (options.viewType === undefined || explicit.viewType === options.viewType)) {
    ws.revealLeaf(explicit);
    return explicit;
  }
  if (!options.newTab && !options.split) {
    const reusable = findReusableLeaf(ws, options.viewType);
    if (reusable) { ws.setActiveLeaf(reusable); return reusable; }
  }
  const viewType = options.viewType ?? "markdown";
  const leaf = options.split
    ? splitLeafToNewLeaf(ws, explicit ?? ws.activeLeaf ?? ws.mostRecentNavigationLeaf, viewType, options.state, options.direction)
    : createLeafInActiveTabs(ws, viewType, options.state);
  ws.setActiveLeaf(leaf);
  ws.handleLayoutChange();
  return leaf;
}
export function splitLeafImpl(ws: Workspace, leaf: WorkspaceLeaf, direction: SplitDirection = "horizontal"): WorkspaceLeaf {
  const created = splitLeafToNewLeaf(ws, leaf, leaf.viewType, {}, direction);
  ws.setActiveLeaf(created);
  ws.handleLayoutChange();
  return created;
}
export function moveLeafImpl(ws: Workspace, leaf: WorkspaceLeaf, targetTabs: WorkspaceTabs, index?: number): WorkspaceLeaf {
  ws.bindItem(targetTabs);
  ws.bindItem(leaf);
  const wasActive = ws.activeLeaf === leaf;
  const sourceTabs = tabsOfLeaf(leaf);
  if (sourceTabs === targetTabs) {
    targetTabs.moveChild(leaf, index);
    ws.handleLayoutChange();
    return leaf;
  }
  withScrollPreservation(leaf.containerEl, () => {
    ws.withSuppressedLayoutChange(() => {
      if (sourceTabs) sourceTabs.removeChild(leaf, { notify: false });
      else leaf.detach();
      targetTabs.insertChild(leaf, index);
    });
  });
  ws.handleLayoutChange();
  ws.bumpVersion();
  if (wasActive) ws.setActiveLeaf(leaf, { focus: false });
  return leaf;
}
export function splitLeafAtImpl(
  ws: Workspace,
  targetTabs: WorkspaceTabs,
  leaf: WorkspaceLeaf,
  direction: SplitDirection,
  before: boolean,
): WorkspaceTabs {
  ws.bindItem(targetTabs);
  ws.bindItem(leaf);
  const pane = ws.createTabs();
  const sourceTabs = tabsOfLeaf(leaf);
  const scrollSnapshot = snapshotScrollOffsets(leaf.containerEl);
  ws.withSuppressedLayoutChange(() => {
    withSuppressedPruning(() => {
      if (sourceTabs) sourceTabs.removeChild(leaf, { notify: false });
      else leaf.detach();
      pane.insertChild(leaf);
    });
    if (!insertPaneBeside(targetTabs, pane, direction, before, (p) => ws.nextId(p))) ws.rootSplit.insertChild(pane);
  });
  restoreScrollOffsets(leaf.containerEl, scrollSnapshot);
  sourceTabs?.pruneDegenerate();
  ws.setActiveLeaf(leaf, { focus: false });
  ws.handleLayoutChange();
  return pane;
}
export function ensureSideTabsImpl(ws: Workspace, side: WorkspaceSide): WorkspaceTabs {
  const tree = sideTreeOf(ws, side);
  let tabs = firstTabsIn(tree);
  if (!tabs) {
    tabs = ws.createTabs();
    tree.insertChild(tabs);
  }
  ws.bindItem(tabs);
  return tabs;
}
export function ensureSideLeafImpl(
  ws: Workspace,
  side: WorkspaceSide,
  viewType?: string,
  state?: Record<string, unknown>,
): WorkspaceLeaf {
  if (viewType !== undefined) {
    let existing: WorkspaceLeaf | null = null;
    ws.iterateLeaves((leaf) => {
      if (leaf.viewType === viewType && sideOfLeafImpl(leaf) === side) { existing = leaf; return false; }
      return true;
    });
    if (existing) {
      if (side !== "main") (side === "left" ? ws.leftSplit : ws.rightSplit).expand();
      return existing;
    }
  }
  const tabs = ensureSideTabsImpl(ws, side);
  if (side !== "main") (side === "left" ? ws.leftSplit : ws.rightSplit).expand();
  const current = viewType === undefined ? (tabs.getActiveLeaf() ?? tabs.leaves[0]) : undefined;
  if (current) return current;
  const leaf = ws.createLeaf(viewType ?? "empty", state);
  tabs.insertChild(leaf);
  ws.handleLayoutChange();
  return leaf;
}
export function moveLeafToSideImpl(ws: Workspace, leaf: WorkspaceLeaf, side: WorkspaceSide): WorkspaceLeaf {
  const tabs = ensureSideTabsImpl(ws, side);
  if (side !== "main") (side === "left" ? ws.leftSplit : ws.rightSplit).expand();
  return moveLeafImpl(ws, leaf, tabs);
}
export function getAdjacentLeafImpl(
  ws: Workspace,
  leafOrDirection: WorkspaceLeaf | WorkspacePaneDirection,
  direction?: WorkspacePaneDirection,
): WorkspaceLeaf | null {
  const leaf = typeof leafOrDirection === "string" ? ws.activeLeaf : leafOrDirection;
  const dir = typeof leafOrDirection === "string" ? leafOrDirection : direction;
  if (!leaf || !dir) return null;
  const current = tabsOfLeaf(leaf);
  if (!current) return null;
  const panes: WorkspaceTabs[] = [];
  ws.iterateTabs((tabs) => { panes.push(tabs); return true; });
  const target = adjacentTabsByDirection(panes, current, dir);
  return target?.getActiveLeaf() ?? target?.leaves[0] ?? null;
}
export function syncActiveLeafValidityImpl(ws: Workspace): void {
  if (ws.activeLeaf && ws.getLeafById(ws.activeLeaf.id) !== ws.activeLeaf) ws.activeLeaf = null;
  const recent = ws.mostRecentNavigationLeaf;
  if (recent && ws.getLeafById(recent.id) !== recent) ws.mostRecentNavigationLeaf = null;
  if (!ws.activeLeaf) {
    const fallback = ws.mostRecentNavigationLeaf ?? firstTabsIn(ws.rootSplit)?.getActiveLeaf() ?? ws.getAllLeaves()[0] ?? null;
    if (fallback) ws.setActiveLeaf(fallback, { focus: false, expandDock: false });
  } else if (!ws.mostRecentNavigationLeaf && ws.isNavigationView(ws.activeLeaf.viewType)) {
    ws.mostRecentNavigationLeaf = ws.activeLeaf;
  }
}
export function syncLeafSubscriptionsImpl(ws: Workspace, knownLeaves?: readonly WorkspaceLeaf[]): void {
  const leaves = knownLeaves ?? ws.getAllLeaves();
  const ids = new Set(leaves.map((leaf) => leaf.id));
  for (const [id, sub] of Array.from(ws.subscriptions)) {
    if (!ids.has(id)) { sub.dispose(); ws.subscriptions.delete(id); }
  }
  for (const leaf of leaves) {
    if (!ws.subscriptions.has(leaf.id)) ws.subscriptions.set(leaf.id, leaf.onDidChange(() => ws.bumpVersion()));
  }
}
export function notifyLeavesIfChangedImpl(ws: Workspace): void {
  const signature = ws.getMountedLeaves().map((leaf) => `${leaf.id}:${leaf.viewType}`).join(",");
  if (signature === ws.mountedSignature) return;
  ws.mountedSignature = signature;
  syncLeafSubscriptionsImpl(ws);
  ws.bumpVersion();
}
