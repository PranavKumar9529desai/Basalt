import type { ViewTabInfo } from "@workspace/views";
import {
  basename,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  joinPath,
  label,
  segmentsOf,
} from "@workspace/utils";
import {
  Workspace,
  WorkspaceLeaf,
  WorkspaceSidedock,
  WorkspaceTabs,
} from "../../features/workspace";
import type { PathMove } from "./repointPaths";

/**
 * Structural tab record projected from a live leaf for legacy `ViewProps`
 * consumers (commands, headers, agent tools). Supersedes the deleted tabs
 * feature's `TabModel`: identity and history come from the leaf itself
 * (`leaf.id`, `leaf.history`, `leaf.state.history` for hydrated legacy
 * snapshots).
 */
export interface LeafTabModel {
  id: string;
  path: string;
  title: string;
  viewType: string;
  viewMode?: "edit" | "reading";
  isPinned: boolean;
  createdAt: number;
  history?: Array<{ path: string; title: string; viewType: string }>;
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

export function tabsOfLeaf(leaf: WorkspaceLeaf): WorkspaceTabs | null {
  return leaf.parent instanceof WorkspaceTabs ? leaf.parent : null;
}

export function paneIdOfLeaf(leaf: WorkspaceLeaf): string {
  return leaf.parent?.id ?? "";
}

export function sidedockOfLeaf(leaf: WorkspaceLeaf): WorkspaceSidedock | null {
  let ancestor = leaf.parent;
  while (ancestor) {
    if (ancestor instanceof WorkspaceSidedock) return ancestor;
    ancestor = ancestor.parent;
  }
  return null;
}

export function sideOfLeaf(leaf: WorkspaceLeaf): WorkspaceLeafSide {
  const sidedock = sidedockOfLeaf(leaf);
  if (!sidedock) return "main";
  return sidedock.side === "left" ? "left" : "right";
}

/** Distinct panes (tab groups) in tree order: main, then left, then right. */
export function allTabs(workspace: Workspace): WorkspaceTabs[] {
  const seen = new Set<WorkspaceTabs>();
  const tabs: WorkspaceTabs[] = [];
  for (const leaf of workspace.getAllLeaves()) {
    const pane = tabsOfLeaf(leaf);
    if (pane && !seen.has(pane)) {
      seen.add(pane);
      tabs.push(pane);
    }
  }
  return tabs;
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
    historyIndex: numberState(leaf, "historyIndex"),
    docEpoch: numberState(leaf, "docEpoch"),
    focusOnOpen: leaf.state.focusOnOpen === true,
    renameOnOpen: leaf.state.renameOnOpen === true,
    isDeferred: false,
    viewState:
      viewState && typeof viewState === "object" ? viewState : undefined,
  };
}

/** Structural tab projection of a leaf for legacy store readers. */
export function leafToTabModel(leaf: WorkspaceLeaf): LeafTabModel {
  const info = leafTabInfo(leaf);
  const history = leaf.state.history;
  return {
    id: leaf.id,
    path: info.path,
    title: info.title,
    viewType: leaf.viewType,
    viewMode: info.viewMode,
    isPinned: leaf.pinned,
    createdAt: numberState(leaf, "createdAt") ?? 0,
    history: Array.isArray(history)
      ? (history as LeafTabModel["history"])
      : undefined,
    historyIndex: info.historyIndex,
    viewState: info.viewState as LeafTabModel["viewState"],
  };
}

export function movedPath(path: string, moves: PathMove[]): string | undefined {
  if (isFolderUri(path)) {
    const moved = movedPath(folderPathFromUri(path), moves);
    return moved !== undefined ? folderUriFor(moved) : undefined;
  }
  const exact = moves.find((move) => move.from === path);
  if (exact) return exact.to;
  const segments = segmentsOf(path);
  for (const { from, to } of moves) {
    const source = segmentsOf(from);
    if (source.length === 0 || source.length > segments.length) continue;
    if (!source.every((segment, index) => segments[index] === segment))
      continue;
    const suffix = segments.slice(source.length).join("/");
    return suffix ? joinPath(to, suffix) : joinPath(to, basename(from));
  }
  return undefined;
}

/** Repoint every leaf (and both of its histories) after a disk move. */
export function repointLeafPaths(
  workspace: Workspace,
  moves: PathMove[],
): void {
  const moveEntryPath = (entryPath: string): string | undefined =>
    movedPath(entryPath, moves);
  for (const leaf of workspace.getAllLeaves()) {
    const path = leafPath(leaf);
    const nextPath = path ? movedPath(path, moves) : undefined;
    const history = leaf.state.history;
    let nextHistory = history;
    if (Array.isArray(history)) {
      let changed = false;
      nextHistory = history.map((entry) => {
        if (
          !entry ||
          typeof entry !== "object" ||
          typeof (entry as { path?: unknown }).path !== "string"
        ) {
          return entry;
        }
        const entryPath = (entry as { path: string }).path;
        const moved = moveEntryPath(entryPath);
        if (!moved) return entry;
        changed = true;
        return { ...entry, path: moved, title: label(moved) };
      });
      if (!changed) nextHistory = history;
    }
    // The live `LeafHistory` stack is what back/forward actually walk;
    // `leaf.state.history` above is only the hydrated legacy projection.
    // Repoint its entries directly or navigation resurrects dead paths.
    const historySnapshot = leaf.history.serialize();
    let historyChanged = false;
    const nextEntries = historySnapshot.entries.map((entry) => {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.path !== "string"
      ) {
        return entry;
      }
      const moved = movedPath(entry.path, moves);
      if (!moved) return entry;
      historyChanged = true;
      return { ...entry, path: moved, title: label(moved) };
    });
    if (!nextPath && nextHistory === history && !historyChanged) continue;
    if (historyChanged) {
      leaf.history.restore({
        entries: nextEntries,
        index: historySnapshot.index,
      });
    }
    leaf.setViewState(
      {
        state: {
          ...leaf.state,
          ...(nextPath ? { path: nextPath, title: label(nextPath) } : {}),
          ...(nextHistory !== history ? { history: nextHistory } : {}),
        },
      },
      { pushHistory: false },
    );
    if (nextPath) leaf.setTitle(label(nextPath));
  }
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
  const leaf = workspace.getLeaf({
    viewType,
    state: state ?? {},
    newTab: true,
  });
  const moved = workspace.moveLeafToSide(leaf, side);
  workspace.setActiveLeaf(moved, { focus: false });
  return moved;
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

/** Nearest neighbouring pane in a direction; tree order breaks zero-rect ties. */
export function adjacentTabs(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  direction: PaneDirection,
): WorkspaceTabs | null {
  const panes = allTabs(workspace).filter((pane) => pane.leaves.length > 0);
  const current = tabsOfLeaf(leaf);
  if (!current || panes.length < 2) return null;
  const currentIndex = panes.indexOf(current);
  const rectOf = (pane: WorkspaceTabs) =>
    pane.containerEl.getBoundingClientRect();
  const currentRect = rectOf(current);
  const hasRects = panes.some((pane) => {
    const rect = rectOf(pane);
    return rect.width > 0 || rect.height > 0;
  });
  if (!hasRects) {
    const delta = direction === "left" || direction === "up" ? -1 : 1;
    return panes[currentIndex + delta] ?? null;
  }
  let best: WorkspaceTabs | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const pane of panes) {
    if (pane === current) continue;
    const rect = rectOf(pane);
    const dx =
      rect.left + rect.width / 2 - (currentRect.left + currentRect.width / 2);
    const dy =
      rect.top + rect.height / 2 - (currentRect.top + currentRect.height / 2);
    const inDirection =
      direction === "left"
        ? dx < 0
        : direction === "right"
          ? dx > 0
          : direction === "up"
            ? dy < 0
            : dy > 0;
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

export function cycleActiveLeaf(workspace: Workspace, delta: number): void {
  const active = workspace.activeLeaf;
  const pane = active ? tabsOfLeaf(active) : null;
  if (!active || !pane || pane.leaves.length < 2) return;
  const index = pane.leaves.indexOf(active);
  const next =
    pane.leaves[(index + delta + pane.leaves.length) % pane.leaves.length];
  if (next) workspace.setActiveLeaf(next);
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
  if (leaf) workspace.setActiveLeaf(leaf);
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
}
