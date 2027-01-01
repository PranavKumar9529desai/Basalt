/**
 * `workspace_layout` — drive docks, panes, split ratio, source modes and path
 * loading through the existing imperative Workspace tree and editor registry.
 */
import { getEditorControllerRegistry } from "../../../features/editor/runtime";
import type { WorkspaceTabs } from "../../../features/workspace";
import type { Workspace } from "../../../features/workspace";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { openNote } from "../../actions/workspaceActions";
import {
  leafTitle,
  tabsOfLeaf,
} from "../../actions/workspaceLeaves";
import {
  collectPaneGeometry,
  mainPanes,
  splitOrientationOf,
  splitRatioOf,
  workspaceGeometrySummary,
} from "./paneGeometry";

export interface WorkspaceLayoutArgs {
  docks?: { left?: boolean; right?: boolean };
  panes?: "single" | "split";
  paths?: string[];
  splitRatio?: number;
  leftSourceMode?: boolean;
  rightMode?: "live" | "source";
}

interface PaneHost {
  children?: unknown[];
  parent?: unknown;
  recomputeChildrenDimensions?: () => void;
}

function normalizeRatio(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0 || raw > 100) {
    throw new Error(
      "workspace_layout: `splitRatio` must be a number in (0, 1] or (1, 100] as a percent",
    );
  }
  const ratio = raw > 1 ? raw / 100 : raw;
  return Math.round(Math.max(0.05, Math.min(0.95, ratio)) * 10000) / 10000;
}

function validateArgs(args: WorkspaceLayoutArgs): {
  docks?: { left?: boolean; right?: boolean };
  panes?: "single" | "split";
  paths?: string[];
  splitRatio?: number;
  leftSourceMode?: boolean;
  rightMode?: "live" | "source";
} {
  if (args.docks !== undefined) {
    if (!args.docks || typeof args.docks !== "object" || Array.isArray(args.docks)) {
      throw new Error("workspace_layout: `docks` must be an object");
    }
    for (const key of ["left", "right"] as const) {
      if (args.docks[key] !== undefined && typeof args.docks[key] !== "boolean") {
        throw new Error(`workspace_layout: \`docks.${key}\` must be a boolean`);
      }
    }
  }
  if (args.panes !== undefined && args.panes !== "single" && args.panes !== "split") {
    throw new Error('workspace_layout: `panes` must be "single" or "split"');
  }
  if (args.paths !== undefined) {
    if (!Array.isArray(args.paths)) {
      throw new Error("workspace_layout: `paths` must be an array of strings");
    }
    for (const path of args.paths) {
      if (typeof path !== "string" || !path.trim()) {
        throw new Error("workspace_layout: every `paths` entry must be a non-empty string");
      }
    }
  }
  if (args.leftSourceMode !== undefined && typeof args.leftSourceMode !== "boolean") {
    throw new Error("workspace_layout: `leftSourceMode` must be a boolean");
  }
  if (
    args.rightMode !== undefined &&
    args.rightMode !== "live" &&
    args.rightMode !== "source"
  ) {
    throw new Error('workspace_layout: `rightMode` must be "live" or "source"');
  }
  return {
    docks: args.docks,
    panes: args.panes,
    paths: args.paths,
    splitRatio:
      typeof args.splitRatio === "number" ? normalizeRatio(args.splitRatio) : undefined,
    leftSourceMode: args.leftSourceMode,
    rightMode: args.rightMode,
  };
}

function ensurePaneLeaf(workspace: Workspace, pane: WorkspaceTabs): void {
  if (pane.getActiveLeaf() ?? pane.leaves[0]) return;
  const created = workspace.createLeaf("empty");
  workspace.moveLeaf(created, pane);
  workspace.setActiveLeaf(created, { focus: false });
}

function collapseToSinglePane(workspace: Workspace): void {
  const panes = mainPanes(workspace);
  if (panes.length === 0) return;
  const activePane = workspace.activeLeaf
    ? tabsOfLeaf(workspace.activeLeaf)
    : null;
  const target =
    (activePane && panes.includes(activePane) ? activePane : panes[0])!;
  for (const pane of panes) {
    if (pane === target) continue;
    for (const leaf of Array.from(pane.leaves)) {
      workspace.moveLeaf(leaf, target);
    }
  }
  const active = workspace.activeLeaf;
  if (active && tabsOfLeaf(active) === target) {
    workspace.setActiveLeaf(active, { focus: false });
  } else {
    const fallback = target.getActiveLeaf() ?? target.leaves[0];
    if (fallback) workspace.setActiveLeaf(fallback, { focus: false });
  }
}

function splitToTwoPanes(workspace: Workspace): void {
  let panes = mainPanes(workspace);
  if (panes.length === 0) {
    panes = [workspace.ensureRootTabs()];
  }
  if (panes.length === 1) {
    const pane = panes[0]!;
    ensurePaneLeaf(workspace, pane);
    const anchor = pane.getActiveLeaf() ?? pane.leaves[0]!;
    const created = workspace.splitLeaf(anchor, "horizontal");
    if (anchor.viewType !== "empty") {
      created.setViewState(
        { type: anchor.viewType, state: { ...anchor.state } },
        { pushHistory: false },
      );
      created.setTitle(leafTitle(anchor));
    }
    workspace.setActiveLeaf(anchor, { focus: false });
    return;
  }
  if (panes.length > 2) {
    const keep = panes.slice(0, 2) as [WorkspaceTabs, WorkspaceTabs];
    for (const pane of panes.slice(2)) {
      for (const leaf of Array.from(pane.leaves)) {
        workspace.moveLeaf(leaf, keep[1]);
      }
    }
  }
}

function directChildContaining(ancestor: unknown, item: unknown): unknown {
  let current = item;
  for (let guard = 0; guard < 32; guard += 1) {
    const parent = (current as { parent?: unknown } | null)?.parent ?? null;
    if (!parent) return null;
    if (parent === ancestor) return current;
    current = parent;
  }
  return null;
}

function commonAncestor(first: unknown, second: unknown): PaneHost | null {
  const chain = new Set<unknown>();
  let current: unknown = first;
  while (current) {
    chain.add(current);
    current = (current as { parent?: unknown }).parent ?? null;
  }
  let candidate: unknown = second;
  while (candidate) {
    if (chain.has(candidate)) return candidate as PaneHost;
    candidate = (candidate as { parent?: unknown }).parent ?? null;
  }
  return null;
}

function applySplitRatio(workspace: Workspace, ratio: number): number {
  const panes = mainPanes(workspace);
  if (panes.length < 2) return splitRatioOf(workspace);
  const [first, second] = panes as [WorkspaceTabs, WorkspaceTabs];
  const parent = commonAncestor(first, second);
  if (!parent || !Array.isArray(parent.children)) return splitRatioOf(workspace);
  const branchA = directChildContaining(parent, first);
  const branchB = directChildContaining(parent, second);
  if (!branchA || !branchB) return splitRatioOf(workspace);
  (branchA as { dimension?: number | null }).dimension = ratio * 100;
  (branchB as { dimension?: number | null }).dimension = (1 - ratio) * 100;
  parent.recomputeChildrenDimensions?.();
  workspace.rootSplit.recomputeChildrenDimensions();
  workspace.handleLayoutChange("resize");
  return splitRatioOf(workspace);
}

function applySourceMode(
  pane: WorkspaceTabs,
  mode: "source" | "live",
  sideLabel: string,
): { paneId: string; leafId: string; sourceMode: boolean; mode: "edit" } {
  const leaf = pane.getActiveLeaf() ?? pane.leaves[0];
  if (!leaf) {
    throw new Error(
      `workspace_layout: ${sideLabel} pane has no leaf to switch to ${mode} mode`,
    );
  }
  const controller = getEditorControllerRegistry()?.get(leaf.id);
  if (!controller) {
    throw new Error(
      `workspace_layout: ${sideLabel} pane has no mounted editor controller for leaf ${leaf.id}; open a markdown note there first`,
    );
  }
  controller.setMode("edit");
  controller.setSourceMode(mode === "source");
  return {
    paneId: pane.id,
    leafId: leaf.id,
    sourceMode: controller.isSourceMode(),
    mode: "edit",
  };
}

async function openPaths(
  workspace: Workspace,
  rawPaths: readonly string[],
  split: boolean,
): Promise<Array<{ path: string; tabId: string; paneId: string | null }>> {
  if (rawPaths.length === 0) return [];
  let panes = mainPanes(workspace);
  if (panes.length === 0) panes = [workspace.ensureRootTabs()];
  const targets = split
    ? [panes[0]!, panes[panes.length - 1]!]
    : [panes[0]!];
  const opened: Array<{ path: string; tabId: string; paneId: string | null }> = [];
  for (let index = 0; index < rawPaths.length; index += 1) {
    const path = rawPaths[index]!;
    const pane = targets[Math.min(index, targets.length - 1)]!;
    ensurePaneLeaf(workspace, pane);
    const anchor = pane.getActiveLeaf() ?? pane.leaves[0];
    if (anchor) workspace.setActiveLeaf(anchor, { focus: false });
    const tabId = await openNote(path, { mode: "tab" });
    if (!tabId) {
      throw new Error(
        `workspace_layout: note_open returned no tab for "${path}" (is the vault loaded?)`,
      );
    }
    const leaf = workspace.getLeafById(tabId);
    opened.push({
      path,
      tabId,
      paneId: leaf ? (tabsOfLeaf(leaf)?.id ?? null) : null,
    });
  }
  return opened;
}

function dockSnapshot(
  workspace: Workspace,
  side: "left" | "right",
): { open: boolean; width: number } {
  const split = side === "left" ? workspace.leftSplit : workspace.rightSplit;
  return { open: !split.collapsed, width: split.width };
}

export async function workspaceLayout(args: WorkspaceLayoutArgs): Promise<unknown> {
  const validated = validateArgs(args);
  const runtime = getAppRuntime();
  const workspace = runtime?.workspace;
  if (!workspace) {
    throw new Error("workspace_layout: no live workspace runtime");
  }

  if (validated.docks?.left !== undefined) {
    if (validated.docks.left) workspace.leftSplit.expand();
    else workspace.leftSplit.collapse();
  }
  if (validated.docks?.right !== undefined) {
    if (validated.docks.right) workspace.rightSplit.expand();
    else workspace.rightSplit.collapse();
  }

  if (validated.panes === "single") collapseToSinglePane(workspace);
  else if (validated.panes === "split") splitToTwoPanes(workspace);

  const openedPaths =
    validated.paths && validated.paths.length > 0
      ? await openPaths(
          workspace,
          validated.paths.map((path) => path.trim()),
          validated.panes === "split",
        )
      : [];

  const appliedRatio =
    validated.splitRatio !== undefined
      ? applySplitRatio(workspace, validated.splitRatio)
      : splitRatioOf(workspace);

  const panes = mainPanes(workspace);
  let leftSource: ReturnType<typeof applySourceMode> | null = null;
  let rightSource: ReturnType<typeof applySourceMode> | null = null;
  if (validated.leftSourceMode !== undefined) {
    const leftPane = panes[0] ?? workspace.ensureRootTabs();
    ensurePaneLeaf(workspace, leftPane);
    leftSource = applySourceMode(
      leftPane,
      validated.leftSourceMode ? "source" : "live",
      "left",
    );
  }
  if (validated.rightMode !== undefined) {
    const rightPane = panes[panes.length - 1];
    if (!rightPane || panes.length < 2) {
      throw new Error(
        'workspace_layout: `rightMode` requires two panes; pass panes:"split" first',
      );
    }
    ensurePaneLeaf(workspace, rightPane);
    rightSource = applySourceMode(rightPane, validated.rightMode, "right");
  }

  const geometry = workspaceGeometrySummary(workspace);
  return {
    docks: {
      left: dockSnapshot(workspace, "left"),
      right: dockSnapshot(workspace, "right"),
    },
    panes: {
      count: geometry.panes.filter((pane) => pane.side === "main").length,
      mode: geometry.splitOrientation === "single" ? "single" : "split",
      splitOrientation: geometry.splitOrientation,
      splitRatio: geometry.splitOrientation === "single" ? 1 : appliedRatio,
      geometry: collectPaneGeometry(workspace).filter(
        (pane) => pane.side === "main",
      ),
    },
    splitOrientation: splitOrientationOf(workspace, geometry.panes),
    splitRatio: appliedRatio,
    opened: openedPaths,
    sourceMode: {
      left: leftSource,
      right: rightSource,
    },
  };
}
