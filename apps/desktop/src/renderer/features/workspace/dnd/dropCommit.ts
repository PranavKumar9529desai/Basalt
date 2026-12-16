import type { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import type { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import type { DropSide, DropTarget } from "./hitTest";

/**
 * Index after removing the source from its own tabs list: moving a tab to a
 * slot to its right shifts that slot left by one.
 */
function adjustedIndex(
  leaf: WorkspaceLeaf,
  tabs: WorkspaceTabs,
  index: number | null,
): number | undefined {
  if (index === null) return undefined;
  const sourceTabs = leaf.parent instanceof WorkspaceTabs ? leaf.parent : null;
  if (sourceTabs !== tabs) return index;
  const sourceIndex = tabs.leaves.indexOf(leaf);
  return sourceIndex !== -1 && sourceIndex < index ? index - 1 : index;
}

function expandSide(workspace: Workspace, side: DropSide): void {
  if (side === "left") workspace.leftSplit.expand();
  else if (side === "right") workspace.rightSplit.expand();
}

function dockForSide(
  workspace: Workspace,
  side: "left" | "right",
): WorkspaceSidedock {
  return side === "left" ? workspace.leftSplit : workspace.rightSplit;
}

function commitDock(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  target: DropTarget,
): void {
  if (target.side !== "left" && target.side !== "right") return;
  if (target.tabs) {
    const dock = dockForSide(workspace, target.side);
    dock.expand();
    const index = adjustedIndex(leaf, target.tabs, target.insertIndex);
    workspace.moveLeaf(leaf, target.tabs, index);
    dock.expand();
  } else {
    // Empty dock: core mints the pane and expands the dock itself.
    workspace.moveLeafToSide(leaf, target.side);
  }
  workspace.setActiveLeaf(leaf, { focus: false });
}

function commitTab(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  target: DropTarget,
): void {
  const tabs = target.tabs;
  if (!tabs) return;
  expandSide(workspace, target.side);
  const index = adjustedIndex(leaf, tabs, target.insertIndex);
  workspace.moveLeaf(leaf, tabs, index);
  expandSide(workspace, target.side);
  workspace.setActiveLeaf(leaf, { focus: false });
}

function commitSplit(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  target: DropTarget,
): void {
  const tabs = target.tabs;
  if (!tabs || target.direction === "center") return;
  if (
    target.side !== "main" &&
    (target.direction === "left" || target.direction === "right")
  ) {
    commitTab(workspace, leaf, {
      ...target,
      kind: "tab",
      direction: "center",
    });
    return;
  }
  const needed =
    target.direction === "top" || target.direction === "bottom"
      ? "vertical"
      : "horizontal";
  const before = target.direction === "top" || target.direction === "left";
  // Core owns the new pane, the wrap/reuse decision and scroll
  // preservation; this module only names the target and direction.
  workspace.splitLeafAt(tabs, leaf, needed, before);
  expandSide(workspace, target.side);
  workspace.setActiveLeaf(leaf, { focus: false });
}

/** Move the dragged leaf to the destination a resolved drop target names. */
export function commitDrop(
  workspace: Workspace,
  leaf: WorkspaceLeaf,
  target: DropTarget,
): void {
  if (target.kind === "dock") commitDock(workspace, leaf, target);
  else if (target.kind === "split") commitSplit(workspace, leaf, target);
  else commitTab(workspace, leaf, target);
}
