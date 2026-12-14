import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceRoot } from "./WorkspaceSplit";
import { WorkspaceSidedock, type SidedockSide } from "./WorkspaceSidedock";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { WorkspaceItem, createWorkspaceId } from "./WorkspaceItem";
import type {
  SerializedSidedock,
  SerializedWorkspaceNode,
  SerializedWorkspaceSplit,
  SerializedWorkspaceTabs,
} from "../persistence/schema";

export interface HydrateTreeContext {
  createId: (prefix: string) => string;
}

export function defaultHydrateContext(): HydrateTreeContext {
  return { createId: (prefix) => createWorkspaceId(prefix) };
}

function buildLeaf(
  node: SerializedWorkspaceTabs["children"][number],
): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf({
    id: node.id,
    viewType: node.state.type,
    state: node.state.state,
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
      leaf.history.restore({
        entries: entries.map((entry) => ({ ...entry })),
        index: typeof rawIndex === "number" ? rawIndex : entries.length - 1,
      });
    }
  }
  return leaf;
}

function buildTabs(
  node: SerializedWorkspaceTabs,
  ctx: HydrateTreeContext,
): WorkspaceTabs {
  void ctx;
  const tabs = new WorkspaceTabs({
    id: node.id,
    stacked: node.stacked ?? false,
    dimension: node.dimension ?? null,
  });
  for (const child of node.children) tabs.insertChild(buildLeaf(child));
  tabs.setCurrentTab(node.currentTab, { notify: false });
  return tabs;
}

function buildSplit(
  node: SerializedWorkspaceSplit,
  ctx: HydrateTreeContext,
): WorkspaceSplit {
  const split = new WorkspaceSplit({
    id: node.id,
    direction: node.direction,
    dimension: node.dimension ?? null,
  });
  for (const child of node.children) {
    split.insertChild(buildNode(child, ctx));
  }
  return split;
}

export function buildNode(
  node: SerializedWorkspaceNode,
  ctx: HydrateTreeContext,
): WorkspaceItem {
  if (node.type === "tabs") return buildTabs(node, ctx);
  return buildSplit(node, ctx);
}

export function buildRoot(
  node: SerializedWorkspaceNode,
  ctx: HydrateTreeContext,
): WorkspaceRoot {
  if (node.type === "tabs") {
    const root = new WorkspaceRoot(ctx.createId("root"), "horizontal");
    root.insertChild(buildTabs(node, ctx));
    return root;
  }
  const root = new WorkspaceRoot(node.id, node.direction);
  for (const child of node.children) {
    root.insertChild(buildNode(child, ctx));
  }
  return root;
}

export function buildSidedock(
  node: SerializedSidedock,
  side: SidedockSide,
  ctx: HydrateTreeContext,
): WorkspaceSidedock {
  const dock = new WorkspaceSidedock({
    id: node.id,
    side,
    collapsed: node.collapsed,
    width: node.width,
  });
  for (const child of node.children) {
    dock.insertChild(buildNode(child, ctx));
  }
  return dock;
}
