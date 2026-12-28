/**
 * Pane geometry shared by `app_state`, `workspace_chrome` and the
 * `workspace_layout` tool: pane boxes, split shares and split orientation.
 */
import { WorkspaceSidedock, WorkspaceTabs } from "../../../features/workspace";
import type { Workspace } from "../../../features/workspace";
import { sideOfLeaf, tabsOfLeaf } from "../../actions/workspaceLeaves";
import type { WorkspaceLeafSide } from "../../actions/workspaceLeaves";
import type { MotionBox } from "./motionEvidence";
import { rectBox } from "./motionEvidence";

export interface PaneGeometry extends MotionBox {
  paneId: string;
  side: WorkspaceLeafSide;
  ratio: number;
  activeLeafId: string | null;
  leafCount: number;
}

export interface WorkspaceGeometrySummary {
  panes: PaneGeometry[];
  splitOrientation: "single" | "horizontal" | "vertical";
  splitRatio: number;
}

function sharesOf(dimensions: ReadonlyArray<number | null | undefined>): number[] {
  const valid = dimensions.map((value) =>
    value !== null && value !== undefined && Number.isFinite(value) && value > 0
      ? value
      : null,
  );
  const explicitSum = valid.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const nullCount = valid.filter((value) => value === null).length;
  if (nullCount === 0) {
    return explicitSum > 0
      ? valid.map((value) => ((value ?? 0) / explicitSum) * 100)
      : valid.map(() => (valid.length > 0 ? 100 / valid.length : 0));
  }
  if (explicitSum >= 100 && valid.length > 0) {
    const explicitCount = valid.length - nullCount;
    const targetExplicit = 100 * (explicitCount / valid.length);
    const equalShare = (100 - targetExplicit) / nullCount;
    return valid.map((value) =>
      value !== null ? (value / explicitSum) * targetExplicit : equalShare,
    );
  }
  const equalShare = Math.max(0, 100 - explicitSum) / nullCount;
  return valid.map((value) => (value !== null ? value : equalShare));
}

function ancestorChain(item: unknown): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = item;
  while (current) {
    chain.push(current);
    current = (current as { parent?: unknown }).parent ?? null;
  }
  return chain;
}

function isMainTabs(workspace: Workspace, tabs: WorkspaceTabs): boolean {
  return ancestorChain(tabs).includes(workspace.rootSplit);
}

function paneSide(workspace: Workspace, tabs: WorkspaceTabs): WorkspaceLeafSide {
  const firstLeaf = tabs.getActiveLeaf() ?? tabs.leaves[0];
  if (firstLeaf) return sideOfLeaf(firstLeaf);
  const chain = ancestorChain(tabs);
  if (chain.includes(workspace.leftSplit)) return "left";
  if (chain.includes(workspace.rightSplit)) return "right";
  if (tabs.parent instanceof WorkspaceSidedock) {
    return tabs.parent.side === "left" ? "left" : "right";
  }
  return "main";
}

function paneRatio(tabs: WorkspaceTabs): number {
  const parent = tabs.parent as
    | { children?: unknown[]; dimension?: number | null }
    | null;
  const children = parent?.children;
  if (!Array.isArray(children) || children.length <= 1) return 1;
  const index = children.indexOf(tabs);
  if (index < 0) return 1;
  const shares = sharesOf(
    children.map((child) => (child as { dimension?: number | null }).dimension),
  );
  const share = shares[index] ?? 0;
  return Math.round((share / 100) * 10000) / 10000;
}

export function collectPaneGeometry(workspace: Workspace): PaneGeometry[] {
  const panes: PaneGeometry[] = [];
  workspace.iterateTabs((tabs) => {
    const box = rectBox(tabs.containerEl) ?? { x: 0, y: 0, width: 0, height: 0 };
    const active = tabs.getActiveLeaf();
    panes.push({
      paneId: tabs.id,
      side: paneSide(workspace, tabs),
      ...box,
      ratio: paneRatio(tabs),
      activeLeafId: active?.id ?? null,
      leafCount: tabs.leaves.length,
    });
    return true;
  });
  return panes;
}

export function mainPanes(workspace: Workspace): WorkspaceTabs[] {
  const panes: WorkspaceTabs[] = [];
  workspace.iterateTabs((tabs) => {
    if (isMainTabs(workspace, tabs)) panes.push(tabs);
    return true;
  });
  return panes;
}

function splitAncestorForPair(
  workspace: Workspace,
  first: WorkspaceTabs,
  second: WorkspaceTabs,
): { direction?: string; children?: unknown[] } | null {
  const secondChain = new Set(ancestorChain(second));
  for (const candidate of ancestorChain(first)) {
    if (!secondChain.has(candidate)) continue;
    if (candidate === workspace.rootSplit || candidate === workspace.leftSplit || candidate === workspace.rightSplit) {
      const parent = candidate as { direction?: string; children?: unknown[] };
      if (candidate === workspace.rootSplit && Array.isArray(parent.children) && parent.children.length === 1) {
        continue;
      }
      return parent;
    }
    const parent = candidate as { direction?: string; children?: unknown[] };
    if (Array.isArray(parent.children) && parent.children.length > 1) {
      return parent;
    }
  }
  return null;
}

export function splitOrientationOf(
  workspace: Workspace,
  panes: readonly PaneGeometry[] = collectPaneGeometry(workspace),
): "single" | "horizontal" | "vertical" {
  const main = panes.filter((pane) => pane.side === "main");
  if (main.length <= 1) return "single";
  const mainTabs = mainPanes(workspace);
  if (mainTabs.length >= 2) {
    const ancestor = splitAncestorForPair(workspace, mainTabs[0]!, mainTabs[1]!);
    if (ancestor?.direction === "horizontal" || ancestor?.direction === "vertical") {
      return ancestor.direction;
    }
  }
  return workspace.rootSplit.direction;
}

export function splitRatioOf(
  workspace: Workspace,
  panes: readonly PaneGeometry[] = collectPaneGeometry(workspace),
): number {
  const main = panes.filter((pane) => pane.side === "main");
  if (main.length <= 1) return 1;
  return main[0]!.ratio;
}

export function workspaceGeometrySummary(
  workspace: Workspace,
): WorkspaceGeometrySummary {
  const panes = collectPaneGeometry(workspace);
  return {
    panes,
    splitOrientation: splitOrientationOf(workspace, panes),
    splitRatio: splitRatioOf(workspace, panes),
  };
}

export function paneGeometryForLeaf(
  workspace: Workspace,
  leaf: {
    parent?: unknown;
  },
): PaneGeometry | null {
  const tabs = (leaf.parent as WorkspaceTabs | null) ?? null;
  if (!tabs || !(tabs instanceof WorkspaceTabs)) return null;
  const box = rectBox(tabs.containerEl) ?? { x: 0, y: 0, width: 0, height: 0 };
  const active = tabs.getActiveLeaf();
  return {
    paneId: tabs.id,
    side: paneSide(workspace, tabs),
    ...box,
    ratio: paneRatio(tabs),
    activeLeafId: active?.id ?? null,
    leafCount: tabs.leaves.length,
  };
}

export function paneTabsOfLeaf(leaf: unknown): WorkspaceTabs | null {
  return tabsOfLeaf(leaf as never);
}
