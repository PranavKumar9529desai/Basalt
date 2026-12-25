/**
 * Pure selection, open-folder, and paste-eligibility helpers for
 * `FileExplorerController`.
 */
import type { FlatTreeNode } from "../../features/vault/types";
import type { CutItem, ExplorerMenuTarget } from "./FileExplorerControllerTypes";

export function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

export function addOpenFolderAncestors(
  current: ReadonlySet<string>,
  relPath: string,
): Set<string> | null {
  const parts = relPath.split("/").filter(Boolean);
  let next: Set<string> | null = null;
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    if ((next ?? current).has(acc)) continue;
    next ??= new Set(current);
    next.add(acc);
  }
  return next;
}

export function canPasteCutItems(
  cutItems: readonly CutItem[],
  target: ExplorerMenuTarget | null,
): boolean {
  if (cutItems.length === 0 || !target || target.kind === "file") return false;
  const destPath = target.kind === "folder" ? (target.node?.path ?? null) : null;
  if (!destPath) return true;
  return cutItems.every(
    (item) =>
      item.path !== destPath &&
      !(item.isFolder && destPath.startsWith(`${item.path}/`)),
  );
}

export function computeNextSelection(
  node: FlatTreeNode,
  modifiers: { altKey?: boolean; shiftKey?: boolean },
  current: {
    selectedIds: ReadonlySet<string>;
    anchorId: string | null;
    visiblePaths: () => string[];
  },
): { selectedIds: Set<string>; anchorId: string | null } {
  const clickedId = node.path;
  if (modifiers.shiftKey && current.anchorId) {
    const visible = current.visiblePaths();
    const start = visible.indexOf(current.anchorId);
    const end = visible.indexOf(clickedId);
    const next = new Set<string>();
    if (start !== -1 && end !== -1) {
      const [lo, hi] = start < end ? [start, end] : [end, start];
      for (let i = lo; i <= hi; i += 1) next.add(visible[i]!);
    } else {
      next.add(clickedId);
    }
    return { selectedIds: next, anchorId: current.anchorId };
  }
  if (modifiers.altKey) {
    const next = new Set(current.selectedIds);
    if (next.has(clickedId)) next.delete(clickedId);
    else next.add(clickedId);
    return { selectedIds: next, anchorId: current.anchorId };
  }
  return { selectedIds: new Set([clickedId]), anchorId: clickedId };
}
