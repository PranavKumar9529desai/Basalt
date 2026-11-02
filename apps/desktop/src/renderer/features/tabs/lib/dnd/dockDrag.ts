/**
 * Dock drag target resolution (ADR-043 §3) — pure geometry over measured
 * rects so the pointer-delegated drag hook stays thin and unit-testable.
 * A strip hit resolves to a gap index (reorder inside the origin group,
 * merge into another group); pointer in the dock's top/bottom edge band
 * resolves to a group split.
 */
import type { DockGroupId, DockTabId } from "../../types";

export type DockDropTarget =
  | { kind: "reorder"; groupId: DockGroupId; index: number }
  | { kind: "merge"; groupId: DockGroupId; index: number }
  | { kind: "split"; position: "before" | "after" };

export interface TabSpan {
  id: DockTabId;
  left: number;
  right: number;
}

export interface DockGroupStripSpan {
  groupId: DockGroupId;
  top: number;
  bottom: number;
  tabs: TabSpan[];
}

export interface Bounds {
  top: number;
  bottom: number;
}

/**
 * Gap index (0..tabs.length) the pointer's x falls into, decided by tab
 * midpoints: index i means "insert before tabs[i]".
 */
export function gapIndex(tabs: TabSpan[], x: number): number {
  let i = 0;
  while (i < tabs.length && x > (tabs[i].left + tabs[i].right) / 2) i += 1;
  return i;
}

/**
 * Resolve a pointer position to a drop target. Strips win over edge bands
 * (a tab row is a reorder/merge surface); the edge bands split the group
 * into a new group above the dock (before) or below it (after). Pointer
 * in the unowned gap between groups resolves to null (no-op).
 */
export function resolveDropTarget(
  dock: Bounds,
  edgeSize: number,
  dockGroupStripSpans: DockGroupStripSpan[],
  originGroupId: DockGroupId,
  x: number,
  y: number,
): DockDropTarget | null {
  for (const span of dockGroupStripSpans) {
    if (y >= span.top && y <= span.bottom) {
      const index = gapIndex(span.tabs, x);
      return span.groupId === originGroupId
        ? { kind: "reorder", groupId: span.groupId, index }
        : { kind: "merge", groupId: span.groupId, index };
    }
  }
  if (y >= dock.top && y < dock.top + edgeSize) {
    return { kind: "split", position: "before" };
  }
  if (y > dock.bottom - edgeSize && y <= dock.bottom) {
    return { kind: "split", position: "after" };
  }
  return null;
}
