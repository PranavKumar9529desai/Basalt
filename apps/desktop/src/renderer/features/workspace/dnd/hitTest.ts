import type { Workspace } from "../core/Workspace";
import { WorkspaceParent, type WorkspaceItem } from "../core/WorkspaceItem";
import type { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceTabs } from "../core/WorkspaceTabs";

export type DropDirection = "center" | "top" | "bottom" | "left" | "right";
export type DropSide = "main" | "left" | "right";
export type DropKind = "tab" | "split" | "dock";

export interface DropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RectLike = {
  x?: number;
  y?: number;
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
  width?: number;
  height?: number;
};

export interface PointLike {
  clientX?: number;
  clientY?: number;
  x?: number;
  y?: number;
}

export interface DropTarget {
  kind: DropKind;
  direction: DropDirection;
  side: DropSide;
  tabs: WorkspaceTabs | null;
  overlayRect: DropRect;
  /** Alias of `overlayRect`, kept for callers reading a single rect field. */
  rect: DropRect;
  complementRect: DropRect | null;
  insertIndex: number | null;
  pill: boolean;
}

const ZERO_RECT: DropRect = { x: 0, y: 0, width: 0, height: 0 };

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function normalizeRect(input: RectLike | null | undefined): DropRect {
  if (!input) return { ...ZERO_RECT };
  const rec = input as unknown as Record<string, unknown>;
  const left = num(rec.left) ?? num(rec.x) ?? 0;
  const top = num(rec.top) ?? num(rec.y) ?? 0;
  const right = num(rec.right);
  const bottom = num(rec.bottom);
  const width = num(rec.width) ?? (right !== undefined ? right - left : 0);
  const height = num(rec.height) ?? (bottom !== undefined ? bottom - top : 0);
  return {
    x: num(rec.x) ?? left,
    y: num(rec.y) ?? top,
    width: Math.max(0, width),
    height: Math.max(0, height),
  };
}

export function rectOf(el: Element | null | undefined): DropRect {
  if (!el || typeof el.getBoundingClientRect !== "function") {
    return { ...ZERO_RECT };
  }
  try {
    return normalizeRect(el.getBoundingClientRect() as RectLike);
  } catch {
    return { ...ZERO_RECT };
  }
}

export function rectContains(rect: DropRect, x: number, y: number): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.x &&
    x < rect.x + rect.width &&
    y >= rect.y &&
    y < rect.y + rect.height
  );
}

function validRect(rect: DropRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Outer-edge wedge size for one axis: a third of the pane, 40 px floor. */
export function edgeWedgeSize(dim: number): number {
  if (!Number.isFinite(dim) || dim <= 0) return 0;
  return Math.max(dim / 3, 40);
}

export interface SplitZoneRects {
  overlayRect: DropRect;
  complementRect: DropRect;
}

/** Wedge box on one pane edge plus the remaining rectangle beside it. */
export function splitZoneRects(
  rectInput: RectLike,
  direction: Exclude<DropDirection, "center">,
): SplitZoneRects {
  const rect = normalizeRect(rectInput);
  if (direction === "top" || direction === "bottom") {
    const wedge = Math.min(edgeWedgeSize(rect.height), rect.height);
    const overlayRect: DropRect =
      direction === "top"
        ? { x: rect.x, y: rect.y, width: rect.width, height: wedge }
        : { x: rect.x, y: rect.y + rect.height - wedge, width: rect.width, height: wedge };
    const complementRect: DropRect =
      direction === "top"
        ? { x: rect.x, y: rect.y + wedge, width: rect.width, height: rect.height - wedge }
        : { x: rect.x, y: rect.y, width: rect.width, height: rect.height - wedge };
    return { overlayRect, complementRect };
  }
  const wedge = Math.min(edgeWedgeSize(rect.width), rect.width);
  const overlayRect: DropRect =
    direction === "left"
      ? { x: rect.x, y: rect.y, width: wedge, height: rect.height }
      : { x: rect.x + rect.width - wedge, y: rect.y, width: wedge, height: rect.height };
  const complementRect: DropRect =
    direction === "left"
      ? { x: rect.x + wedge, y: rect.y, width: rect.width - wedge, height: rect.height }
      : { x: rect.x, y: rect.y, width: rect.width - wedge, height: rect.height };
  return { overlayRect, complementRect };
}

export interface TabInsertPosition {
  index: number;
  boundary: number;
}

/**
 * Insertion slot from midpoint crossings along one axis. `horizontal`
 * compares against tab left edges and midpoints; the caller maps the
 * returned boundary onto a pill for its own orientation.
 */
export function computeTabInsertIndex(
  tabRects: readonly RectLike[],
  pos: number,
): TabInsertPosition {
  const rects = tabRects.map((r) => normalizeRect(r)).filter(validRect);
  return insertAlong(rects, pos, "x");
}

function insertAlong(
  rects: readonly DropRect[],
  pos: number,
  axis: "x" | "y",
): TabInsertPosition {
  const start = (r: DropRect) => (axis === "x" ? r.x : r.y);
  const size = (r: DropRect) => (axis === "x" ? r.width : r.height);
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i]!;
    if (pos < start(rect) + size(rect) / 2) {
      return { index: i, boundary: start(rect) };
    }
  }
  const last = rects[rects.length - 1];
  return {
    index: rects.length,
    boundary: last ? start(last) + size(last) : 0,
  };
}

interface CollectedTabs {
  tabs: WorkspaceTabs;
  side: DropSide;
}

/** Typed tree walk over `WorkspaceParent` children (no duck-typing). */
function collectTabsInto(item: WorkspaceItem, side: DropSide, out: CollectedTabs[]): void {
  if (item instanceof WorkspaceTabs) {
    out.push({ tabs: item, side });
    return;
  }
  if (item instanceof WorkspaceParent) {
    for (const child of item.children) collectTabsInto(child, side, out);
  }
}

function collectTabs(workspace: Workspace): CollectedTabs[] {
  const out: CollectedTabs[] = [];
  collectTabsInto(workspace.rootSplit, "main", out);
  collectTabsInto(workspace.leftSplit, "left", out);
  collectTabsInto(workspace.rightSplit, "right", out);
  return out;
}

function firstTabsFor(workspace: Workspace, side: DropSide): WorkspaceTabs | null {
  return collectTabs(workspace).find((c) => c.side === side)?.tabs ?? null;
}

function makeTarget(partial: Omit<DropTarget, "rect">): DropTarget {
  return { ...partial, rect: partial.overlayRect };
}

function dockTarget(
  workspace: Workspace,
  side: "left" | "right",
  overlayRect: DropRect,
): DropTarget {
  return makeTarget({
    kind: "dock",
    direction: "center",
    side,
    tabs: firstTabsFor(workspace, side),
    overlayRect,
    complementRect: null,
    insertIndex: null,
    pill: false,
  });
}

function splitTarget(
  tabs: WorkspaceTabs,
  side: DropSide,
  direction: Exclude<DropDirection, "center">,
  containerRect: DropRect,
): DropTarget {
  const { overlayRect, complementRect } = splitZoneRects(containerRect, direction);
  return makeTarget({
    kind: "split",
    direction,
    side,
    tabs,
    overlayRect,
    complementRect,
    insertIndex: null,
    pill: false,
  });
}

interface IndexedDropRect { leafIndex: number; rect: DropRect; }

function tabRectsOf(tabs: WorkspaceTabs): IndexedDropRect[] {
  const out: IndexedDropRect[] = [];
  tabs.leaves.forEach((leaf, leafIndex) => {
    const rect = rectOf(leaf.tabHeaderEl);
    if (validRect(rect)) out.push({ leafIndex, rect });
  });
  return out;
}

/** Rects whose centre falls inside `container` (all when none do). */
function rectsInside(entries: IndexedDropRect[], container: DropRect): IndexedDropRect[] {
  if (!validRect(container)) return entries;
  const inside = entries.filter(({ rect: r }) => rectContains(container, r.x + r.width / 2, r.y + r.height / 2));
  return inside.length > 0 ? inside : entries;
}

function mappedInsertIndex(entries: readonly IndexedDropRect[], filteredIndex: number, fallbackCount: number): number {
  if (entries.length === 0) return fallbackCount;
  return filteredIndex < entries.length ? entries[filteredIndex]!.leafIndex : entries[entries.length - 1]!.leafIndex + 1;
}

function unionRect(rects: readonly DropRect[]): DropRect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y };
}

function spread(values: readonly number[]): number {
  return values.length === 0 ? 0 : Math.max(...values) - Math.min(...values);
}

/** Normal-mode insertion: midpoints of tabs inside the header inner. */
function normalTabTarget(tabs: WorkspaceTabs, side: DropSide, headerRect: DropRect, innerRect: DropRect, x: number): DropTarget {
  const track = validRect(innerRect) ? innerRect : headerRect;
  const entries = rectsInside(tabRectsOf(tabs), track);
  const rects = entries.map((e) => e.rect);
  const pos = insertAlong(rects, x, "x");
  const boundary = rects.length > 0 ? pos.boundary : x;
  return makeTarget({
    kind: "tab", direction: "center", side, tabs,
    overlayRect: { x: clamp(boundary - 1, track.x, track.x + Math.max(0, track.width - 2)), y: headerRect.y + 6, width: 2, height: Math.max(4, headerRect.height - 12) },
    complementRect: null, insertIndex: mappedInsertIndex(entries, pos.index, tabs.leaves.length), pill: true,
  });
}

/**
 * Stacked insertion along the sticky spines in `.workspace-tab-container`:
 * the axis whose spine starts spread widest (horizontal in the live
 * track), pill clamped to the track under the pointer (body or header).
 */
function stackedTabTarget(tabs: WorkspaceTabs, side: DropSide, track: DropRect, x: number, y: number): DropTarget {
  const entries = rectsInside(tabRectsOf(tabs), rectOf(tabs.bodyEl));
  const rects = entries.map((e) => e.rect);
  const axis = spread(rects.map((r) => r.y)) > spread(rects.map((r) => r.x)) ? "y" : "x";
  const pos = insertAlong(rects, axis === "x" ? x : y, axis);
  const insertIndex = mappedInsertIndex(entries, pos.index, tabs.leaves.length);
  const boundary = rects.length > 0 ? pos.boundary : axis === "x" ? x : y;
  const overlayRect: DropRect = axis === "x"
    ? { x: clamp(boundary - 1, track.x, track.x + Math.max(0, track.width - 2)), y: track.y + 6, width: 2, height: Math.max(4, track.height - 12) }
    : { x: track.x + 6, y: clamp(boundary - 1, track.y, track.y + Math.max(0, track.height - 2)), width: Math.max(4, track.width - 12), height: 2 };
  return makeTarget({ kind: "tab", direction: "center", side, tabs, overlayRect, complementRect: null, insertIndex, pill: true });
}

function toggleMatchesSide(el: HTMLElement, side: "left" | "right"): boolean {
  if (el.dataset.workspaceControl === `dock-${side}` || el.dataset.side === side) return true;
  return side === "right" && el.classList.contains("mod-right");
}

/**
 * Collapse-toggle candidates for one dock: the typed ribbon/workspace
 * reference, then live DOM controls (`[data-workspace-control="dock-*"]`,
 * `.sidebar-toggle-button`). Dropping on a collapsed toggle expands it.
 */
function dockToggleEls(workspace: Workspace, side: "left" | "right"): HTMLElement[] {
  const els: HTMLElement[] = [];
  const typed = side === "left" ? workspace.leftRibbon?.leftDockToggleEl : workspace.rightDockToggleEl;
  if (typed) els.push(typed);
  const host = workspace.containerEl;
  if (host && typeof host.querySelector === "function") {
    const byControl = host.querySelector(`[data-workspace-control="dock-${side}"]`);
    if (byControl instanceof HTMLElement && !els.includes(byControl)) els.push(byControl);
    host.querySelectorAll(".sidebar-toggle-button").forEach((node) => {
      if (node instanceof HTMLElement && toggleMatchesSide(node, side) && !els.includes(node)) els.push(node);
    });
  }
  return els;
}

function parsePoint(args: readonly unknown[]): { x: number; y: number } | null {
  const [a, b] = args;
  if (typeof a === "number" && typeof b === "number") {
    return Number.isFinite(a) && Number.isFinite(b) ? { x: a, y: b } : null;
  }
  if (a && typeof a === "object") {
    const p = a as PointLike;
    const x = num(p.clientX) ?? num(p.x);
    const y = num(p.clientY) ?? num(p.y);
    return x !== undefined && y !== undefined ? { x, y } : null;
  }
  return null;
}

export function hitTest(workspace: Workspace, clientX: number, clientY: number): DropTarget | null;
export function hitTest(workspace: Workspace, point: PointLike): DropTarget | null;
export function hitTest(
  workspace: Workspace,
  pointOrX: PointLike | number,
  clientY?: number,
): DropTarget | null {
  const point = parsePoint([pointOrX, clientY]);
  if (!point || !workspace) return null;
  const { x, y } = point;
  const docks: { side: "left" | "right"; dock: WorkspaceSidedock }[] = [
    { side: "left", dock: workspace.leftSplit },
    { side: "right", dock: workspace.rightSplit },
  ];

  for (const { side, dock } of docks) {
    if (!dock?.collapsed) continue;
    for (const toggle of dockToggleEls(workspace, side)) {
      const toggleRect = rectOf(toggle);
      if (validRect(toggleRect) && rectContains(toggleRect, x, y)) {
        return dockTarget(workspace, side, toggleRect);
      }
    }
  }

  for (const { side, dock } of docks) {
    if (!dock?.collapsed) continue;
    const rect = rectOf(dock.containerEl);
    if (validRect(rect) && rectContains(rect, x, y)) {
      return dockTarget(workspace, side, rect);
    }
    const sashRect = rectOf(dock.resizeHandleEl);
    if (
      validRect(sashRect) &&
      x >= sashRect.x - 6 &&
      x < sashRect.x + sashRect.width + 6 &&
      y >= sashRect.y - 6 &&
      y < sashRect.y + sashRect.height + 6
    ) {
      return dockTarget(workspace, side, sashRect);
    }
    if (rect.height > 0) {
      const edgeX = side === "left" ? rect.x + rect.width : rect.x;
      if (x >= edgeX - 6 && x <= edgeX + 6 && y >= rect.y && y < rect.y + rect.height) {
        return dockTarget(workspace, side, {
          x: edgeX - 2,
          y: rect.y,
          width: 4,
          height: rect.height,
        });
      }
    }
  }

  const collected = collectTabs(workspace);

  for (const { side, dock } of docks) {
    if (dock?.collapsed === false && !collected.some((c) => c.side === side)) {
      const rect = rectOf(dock.containerEl);
      if (validRect(rect) && rectContains(rect, x, y)) {
        return dockTarget(workspace, side, rect);
      }
    }
  }

  for (const { tabs, side } of collected) {
    const dock =
      side === "left"
        ? workspace.leftSplit
        : side === "right"
          ? workspace.rightSplit
          : null;
    if (side !== "main" && dock?.collapsed) continue;

    const containerRect = rectOf(tabs.containerEl);
    const headerRect = rectOf(tabs.headerEl);
    const rawBodyRect = rectOf(tabs.bodyEl);
    const bodyRect = validRect(rawBodyRect) ? rawBodyRect : containerRect;
    const inHeader = validRect(headerRect) && rectContains(headerRect, x, y);
    const inBody = validRect(bodyRect) && rectContains(bodyRect, x, y);

    if (tabs.stacked && inBody) {
      const spines = unionRect(rectsInside(tabRectsOf(tabs), bodyRect).map((e) => e.rect));
      // On a sticky spine the drop is a tab insertion, not an edge split.
      if (spines && rectContains(spines, x, y)) return stackedTabTarget(tabs, side, bodyRect, x, y);
    }
    if (inHeader) {
      if (tabs.stacked) return stackedTabTarget(tabs, side, headerRect, x, y);
      if (y - headerRect.y < headerRect.height / 3) {
        const splitRect = validRect(containerRect) ? containerRect : bodyRect;
        return splitTarget(tabs, side, "top", splitRect);
      }
      return normalTabTarget(tabs, side, headerRect, rectOf(tabs.innerEl), x);
    }

    if (inBody) {
      const wedgeX = edgeWedgeSize(bodyRect.width);
      const wedgeY = edgeWedgeSize(bodyRect.height);
      const candidates: {
        direction: Exclude<DropDirection, "center">;
        dist: number;
        inWedge: boolean;
      }[] = [
        { direction: "top", dist: y - bodyRect.y, inWedge: y - bodyRect.y < wedgeY },
        {
          direction: "bottom",
          dist: bodyRect.y + bodyRect.height - y,
          inWedge: bodyRect.y + bodyRect.height - y < wedgeY,
        },
        { direction: "left", dist: x - bodyRect.x, inWedge: x - bodyRect.x < wedgeX },
        {
          direction: "right",
          dist: bodyRect.x + bodyRect.width - x,
          inWedge: bodyRect.x + bodyRect.width - x < wedgeX,
        },
      ];
      const allowed = candidates
        .filter((c) => c.inWedge)
        .filter((c) => side === "main" || c.direction === "top" || c.direction === "bottom")
        .sort((a, b) => a.dist - b.dist);
      const chosen = allowed[0];
      if (chosen) {
        const splitRect = validRect(containerRect) ? containerRect : bodyRect;
        return splitTarget(tabs, side, chosen.direction, splitRect);
      }
      return makeTarget({
        kind: "tab",
        direction: "center",
        side,
        tabs,
        overlayRect: bodyRect,
        complementRect: null,
        insertIndex: tabs.leaves.length,
        pill: false,
      });
    }
  }

  return null;
}
