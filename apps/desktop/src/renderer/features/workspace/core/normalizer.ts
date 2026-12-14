import { WorkspaceItem, createWorkspaceId } from "./WorkspaceItem";
import { WorkspaceParent } from "./WorkspaceParent";
import { WorkspaceRoot } from "./WorkspaceRoot";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";

export function countLeaves(item: WorkspaceItem): number {
  if (item.kind === "leaf") return 1;
  if (item instanceof WorkspaceParent) {
    return item.children.reduce((sum, child) => sum + countLeaves(child), 0);
  }
  return 0;
}

function normalizeDimensions(split: WorkspaceParent): void {
  if (split.children.length === 0) return;
  if (split.children.length === 1) {
    const sole = split.children[0]!;
    if (sole.dimension !== null) sole.dimension = 100;
    return;
  }
  for (const child of split.children) {
    if (
      child.dimension !== null &&
      (!Number.isFinite(child.dimension) || child.dimension < 0)
    ) {
      child.dimension = null;
    }
  }
  const nullChildren = split.children.filter((child) => child.dimension === null);
  const explicitSum = split.children.reduce(
    (total, child) => total + (child.dimension ?? 0),
    0,
  );
  if (nullChildren.length > 0) {
    // A newly inserted sibling (`dimension === null`) cannot starve at 0%
    // when existing siblings already sum to >= 100 (e.g. a sole pane at 100%).
    if (explicitSum >= 100) {
      const targetExplicit =
        100 * ((split.children.length - nullChildren.length) / split.children.length);
      if (explicitSum > 0) {
        for (const child of split.children) {
          if (child.dimension !== null) {
            child.dimension = (child.dimension / explicitSum) * targetExplicit;
          }
        }
      }
    }
    return;
  }
  const sum = explicitSum;
  if (sum <= 0) {
    for (const child of split.children) child.dimension = null;
    return;
  }
  if (Math.abs(sum - 100) > 0.0001) {
    for (const child of split.children) {
      child.dimension = ((child.dimension ?? 0) / sum) * 100;
    }
  }
}

/**
 * Prune degenerate branches under `parent`, bottom-up: empty tab panes go,
 * single-child non-root splits unwrap, and dimension sets are normalized to
 * percentages. The root split keeps at least one pane.
 */
function normalizeChildren(parent: WorkspaceParent, isRoot: boolean): void {
  const snapshot = parent.children.slice();
  for (const child of snapshot) {
    normalizeNode(child, false);
  }
  let changed = true;
  while (changed) {
    changed = false;
    const current = parent.children.slice();
    for (const child of current) {
      const soleChild = parent.children.length === 1;
      if (child instanceof WorkspaceTabs && child.children.length === 0) {
        if (isRoot && soleChild) continue;
        parent.removeChild(child);
        child.dispose();
        changed = true;
        continue;
      }
      if (
        child instanceof WorkspaceParent &&
        child.kind === "split" &&
        child.children.length === 0
      ) {
        if (isRoot && soleChild) continue;
        parent.removeChild(child);
        if (child instanceof WorkspaceSplit) child.dispose();
        changed = true;
        continue;
      }
      if (
        child instanceof WorkspaceParent &&
        child.kind === "split" &&
        child.children.length === 1
      ) {
        const only = child.children[0]!;
        if (only.dimension === null && child.dimension !== null) {
          only.dimension = child.dimension;
        }
        parent.replaceChild(child, only);
        if (child instanceof WorkspaceSplit) child.dispose();
        changed = true;
      }
    }
  }
  normalizeDimensions(parent);
  parent.recomputeChildrenDimensions();
}

function normalizeNode(item: WorkspaceItem, isRoot: boolean): void {
  if (item instanceof WorkspaceParent) {
    normalizeChildren(item, isRoot);
  }
  if (item instanceof WorkspaceSidedock) {
    item.collapseIfEmpty(countLeaves(item));
  }
}

/** Self-healing pass over one top-level tree (root, left, or right). */
export function normalizeLayoutTree(root: WorkspaceItem): void {
  normalizeNode(root, true);
  if (root instanceof WorkspaceRoot && root.children.length === 0) {
    root.insertChild(new WorkspaceTabs({ id: createWorkspaceId("pane") }));
  }
}
