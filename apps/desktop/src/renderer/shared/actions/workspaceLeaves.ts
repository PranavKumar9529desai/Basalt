import type { ViewTabInfo } from "@workspace/views/contracts";
import {
  Workspace,
  WorkspaceLeaf,
  WorkspaceSidedock,
  WorkspaceTabs,
} from "../../features/workspace";
import type { PathMove } from "./repointPaths";

/**
 * Structural tab record projected from a live leaf for `ViewProps`
 * consumers (commands, headers, agent tools): identity and history come
 * from the leaf itself (`leaf.id`, `leaf.history`).
 */
export interface LeafTabModel {
  id: string;
  path: string;
  title: string;
  viewType: string;
  viewMode?: "edit" | "reading";
  isPinned: boolean;
  createdAt: number;
  historyIndex?: number;
  /** Opaque persisted leaf view state (`leaf.state.viewState`). */
  viewState?: { type?: string; [key: string]: unknown };
}

export type WorkspaceLeafSide = "main" | "left" | "right";

function stringState(leaf: WorkspaceLeaf, key: string): string | undefined {
  const value = leaf.state[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function leafPath(leaf: WorkspaceLeaf): string {
  return stringState(leaf, "path") ?? "";
}

export function leafTitle(leaf: WorkspaceLeaf): string {
  return stringState(leaf, "title") ?? leaf.getTitle();
}

/** Thin delegator: a leaf's pane is its direct parent. */
export function tabsOfLeaf(leaf: WorkspaceLeaf): WorkspaceTabs | null {
  return leaf.parent instanceof WorkspaceTabs ? leaf.parent : null;
}

export function paneIdOfLeaf(leaf: WorkspaceLeaf): string {
  return leaf.parent?.id ?? "";
}

export function sidedockOfLeaf(leaf: WorkspaceLeaf): WorkspaceSidedock | null {
  const root = leaf.getRoot();
  return root instanceof WorkspaceSidedock ? root : null;
}

export function sideOfLeaf(leaf: WorkspaceLeaf): WorkspaceLeafSide {
  const sidedock = sidedockOfLeaf(leaf);
  if (!sidedock) return "main";
  return sidedock.side === "left" ? "left" : "right";
}

function numberState(leaf: WorkspaceLeaf, key: string): number | undefined {
  const value = leaf.state[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/** The `ViewProps.tab` record a legacy view component receives for a leaf. */
export function leafTabInfo(leaf: WorkspaceLeaf): ViewTabInfo {
  const viewState = leaf.state.viewState;
  return {
    id: leaf.id,
    path: leafPath(leaf),
    title: leafTitle(leaf),
    viewType: leaf.viewType,
    viewMode:
      leaf.state.viewMode === "reading" || leaf.state.viewMode === "edit"
        ? leaf.state.viewMode
        : undefined,
    line: numberState(leaf, "line"),
    subpath: stringState(leaf, "subpath"),
    historyIndex: leaf.history.length > 0 ? leaf.history.index : undefined,
    docEpoch: numberState(leaf, "docEpoch"),
    focusOnOpen: leaf.state.focusOnOpen === true,
    renameOnOpen: leaf.state.renameOnOpen === true,
    isDeferred: false,
    viewState:
      viewState && typeof viewState === "object" ? viewState : undefined,
  };
}

/** Structural tab projection of a leaf. */
export function leafToTabModel(leaf: WorkspaceLeaf): LeafTabModel {
  const info = leafTabInfo(leaf);
  return {
    id: leaf.id,
    path: info.path,
    title: info.title,
    viewType: leaf.viewType,
    viewMode: info.viewMode,
    isPinned: leaf.pinned,
    createdAt: numberState(leaf, "createdAt") ?? 0,
    historyIndex: info.historyIndex,
    viewState: info.viewState as LeafTabModel["viewState"],
  };
}

/** Repoint every leaf and its history stops after a disk move. */
export function repointLeafPaths(
  workspace: Workspace,
  moves: PathMove[],
): void {
  for (const leaf of workspace.getAllLeaves()) leaf.repointPaths(moves);
}

/** Prune deleted paths from every leaf's history stops. */
export function pruneLeafHistories(
  workspace: Workspace,
  deletedPaths: readonly string[],
): void {
  if (deletedPaths.length === 0) return;
  for (const leaf of workspace.getAllLeaves()) leaf.pruneHistory(deletedPaths);
}

/** Open (or reveal) a tool view in a sidedock without touching main panes. */
export function openDockView(
  workspace: Workspace,
  side: "left" | "right",
  viewType: string,
  state?: Record<string, unknown>,
): WorkspaceLeaf {
  const sidedock = side === "left" ? workspace.leftSplit : workspace.rightSplit;
  const existing = workspace
    .getAllLeaves()
    .find(
      (leaf) => leaf.viewType === viewType && sidedockOfLeaf(leaf) === sidedock,
    );
  if (existing) {
    workspace.revealLeaf(existing);
    return existing;
  }
  const leaf = workspace.ensureSideLeaf(side, viewType, state ?? {});
  workspace.setActiveLeaf(leaf, { focus: false });
  return leaf;
}

export function activateDockView(
  workspace: Workspace,
  side: "left" | "right",
  viewType: string,
): boolean {
  const sidedock = side === "left" ? workspace.leftSplit : workspace.rightSplit;
  const leaf = workspace
    .getAllLeaves()
    .find((l) => l.viewType === viewType && sidedockOfLeaf(l) === sidedock);
  if (!leaf) return false;
  workspace.revealLeaf(leaf);
  return true;
}

export type PaneDirection = "left" | "right" | "up" | "down";

/** Nearest neighbouring pane in a direction (delegates to `Workspace`). */
export function adjacentTabs(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  direction: PaneDirection,
): WorkspaceTabs | null {
  const adjacent = workspace.getAdjacentLeafInDirection(leaf, direction);
  return adjacent ? tabsOfLeaf(adjacent) : null;
}

export function focusActiveTabHeader(leaf: WorkspaceLeaf): void {
  const header = leaf.tabHeaderEl;
  try {
    header.focus({ preventScroll: true });
  } catch {
    header.focus();
  }
}

export function cycleActiveLeaf(workspace: Workspace, delta: number): void {
  const active = workspace.activeLeaf;
  const pane = active ? tabsOfLeaf(active) : null;
  if (!active || !pane || pane.leaves.length < 2) return;
  const index = pane.leaves.indexOf(active);
  const next =
    pane.leaves[(index + delta + pane.leaves.length) % pane.leaves.length];
  if (next) {
    workspace.setActiveLeaf(next);
    focusActiveTabHeader(next);
  }
}

export function activateLeafIndex(
  workspace: Workspace,
  index: number | "last",
): void {
  const active = workspace.activeLeaf;
  const pane = active ? tabsOfLeaf(active) : null;
  if (!pane || pane.leaves.length === 0) return;
  const leaf =
    index === "last"
      ? pane.leaves[pane.leaves.length - 1]
      : pane.leaves[Math.min(index, pane.leaves.length - 1)];
  if (leaf) {
    workspace.setActiveLeaf(leaf);
    focusActiveTabHeader(leaf);
  }
}

export function closeLeavesWhere(
  workspace: Workspace,
  predicate: (leaf: WorkspaceLeaf) => boolean,
): void {
  for (const leaf of workspace.getAllLeaves().filter(predicate)) {
    if (workspace.getLeafById(leaf.id) === leaf) {
      workspace.closeLeaf(leaf);
    }
  }
}

function mainLeaves(workspace: Workspace): WorkspaceLeaf[] {
  return workspace.getAllLeaves().filter((leaf) => sideOfLeaf(leaf) === "main");
}

function collapseMainToSinglePane(workspace: Workspace): WorkspaceLeaf | null {
  const leaves = mainLeaves(workspace);
  if (leaves.length === 0) return null;
  const target = tabsOfLeaf(leaves[0]!) ?? null;
  if (!target) return null;
  for (const leaf of leaves) {
    if (tabsOfLeaf(leaf) !== target) workspace.moveLeaf(leaf, target);
  }
  const active =
    leaves.find((leaf) => leaf === workspace.activeLeaf) ?? leaves[0]!;
  workspace.setActiveLeaf(active, { focus: false });
  return active;
}

/**
 * Layout presets over the imperative tree, mirroring the legacy preset
 * distribution: default/writing collapse main to one pane, review splits
 * side-by-side with the right dock open, split splits with the left open.
 */
export function applyWorkspacePreset(
  workspace: Workspace,
  presetId: "default" | "writing" | "review" | "split",
): void {
  if (presetId === "default" || presetId === "writing") {
    collapseMainToSinglePane(workspace);
    if (presetId === "default") {
      workspace.leftSplit.setWidth(260);
      if (!activateDockView(workspace, "left", "file-explorer")) {
        workspace.leftSplit.expand();
      }
      activateDockView(workspace, "right", "backlinks");
      workspace.rightSplit.setWidth(280);
      workspace.rightSplit.collapse();
    } else {
      workspace.leftSplit.collapse();
      workspace.rightSplit.collapse();
    }
    return;
  }

  collapseMainToSinglePane(workspace);
  const active =
    workspace.activeLeaf && sideOfLeaf(workspace.activeLeaf) === "main"
      ? workspace.activeLeaf
      : mainLeaves(workspace)[0];
  if (active) {
    const second = workspace.splitLeaf(active, "horizontal");
    // The new pane starts as a clone of the active leaf's view; every other
    // main leaf then moves behind it so the panes read active | rest.
    second.setViewState(
      { type: active.viewType, state: { ...active.state } },
      { pushHistory: false },
    );
    second.setTitle(leafTitle(active));
    const secondPane = tabsOfLeaf(second);
    if (secondPane) {
      for (const leaf of mainLeaves(workspace)) {
        if (
          leaf !== active &&
          leaf !== second &&
          tabsOfLeaf(leaf) === tabsOfLeaf(active)
        ) {
          workspace.moveLeaf(leaf, secondPane);
        }
      }
    }
    workspace.setActiveLeaf(active, { focus: false });
  }
  if (presetId === "review") {
    workspace.leftSplit.collapse();
    workspace.rightSplit.setWidth(320);
    if (!activateDockView(workspace, "right", "backlinks")) {
      activateDockView(workspace, "right", "tags");
    }
    workspace.rightSplit.expand();
  } else {
    workspace.rightSplit.collapse();
    workspace.leftSplit.setWidth(260);
    if (!activateDockView(workspace, "left", "file-explorer")) {
      workspace.leftSplit.expand();
    }
  }
}

/**
 * Drop leaves naming a path the vault no longer has (boot reconciliation:
 * the persisted layout may name notes deleted or moved while the app was
 * closed). `validPaths` carries folder URIs for folders, plain paths for
 * files. One-shot by design: callers invoke it on the boot tree seed only.
 */
export function pruneLeavesMissingFromTree(
  workspace: Workspace,
  validPaths: ReadonlySet<string>,
): void {
  if (validPaths.size === 0) return;
  for (const leaf of workspace.getAllLeaves()) {
    const path = leafPath(leaf);
    if (!path || path.startsWith("view://")) continue;
    if (!validPaths.has(path)) workspace.closeLeaf(leaf);
  }
  for (const leaf of workspace.getAllLeaves()) {
    const missing: string[] = [];
    for (const entry of leaf.history.serialize().entries) {
      const path = entry.path;
      if (path && !path.startsWith("view://") && !validPaths.has(path)) {
        missing.push(path);
      }
    }
    if (missing.length > 0) leaf.pruneHistory(missing);
  }
}
