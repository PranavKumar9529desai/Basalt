import type { Workspace } from "../core/Workspace";
import type { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import type { WorkspaceTabs } from "../core/WorkspaceTabs";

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
        : {
            x: rect.x,
            y: rect.y + rect.height - wedge,
            width: rect.width,
            height: wedge,
          };
    const complementRect: DropRect =
      direction === "top"
        ? {
            x: rect.x,
            y: rect.y + wedge,
            width: rect.width,
            height: rect.height - wedge,
          }
        : { x: rect.x, y: rect.y, width: rect.width, height: rect.height - wedge };
    return { overlayRect, complementRect };
  }
  const wedge = Math.min(edgeWedgeSize(rect.width), rect.width);
  const overlayRect: DropRect =
    direction === "left"
      ? { x: rect.x, y: rect.y, width: wedge, height: rect.height }
      : {
          x: rect.x + rect.width - wedge,
          y: rect.y,
          width: wedge,
          height: rect.height,
        };
  const complementRect: DropRect =
    direction === "left"
      ? {
          x: rect.x + wedge,
          y: rect.y,
          width: rect.width - wedge,
          height: rect.height,
        }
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
  inSidedock: boolean;
}

interface TreeNodeLike {
  kind?: unknown;
  children?: readonly unknown[];
  headerEl?: Element;
  bodyEl?: Element;
  leaves?: readonly unknown[];
}

function collectInto(
  item: unknown,
  side: DropSide,
  inSidedock: boolean,
  out: CollectedTabs[],
): void {
  if (!item || typeof item !== "object") return;
  const node = item as TreeNodeLike;
  const isTabs =
    node.kind === "tabs" ||
    (Boolean(node.headerEl) && Boolean(node.bodyEl) && Array.isArray(node.leaves));
  if (isTabs) {
    out.push({ tabs: item as WorkspaceTabs, side, inSidedock });
    return;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) collectInto(child, side, inSidedock, out);
  }
}

function collectTabs(workspace: Workspace): CollectedTabs[] {
  const out: CollectedTabs[] = [];
  collectInto(workspace.rootSplit, "main", false, out);
  collectInto(workspace.leftSplit, "left", true, out);
  collectInto(workspace.rightSplit, "right", true, out);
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

function tabRectsOf(tabs: WorkspaceTabs): DropRect[] {
  return tabs.leaves
    .map((leaf) => rectOf(leaf.tabHeaderEl))
    .filter(validRect);
}

function headerTabTarget(
  tabs: WorkspaceTabs,
  side: DropSide,
  headerRect: DropRect,
  x: number,
  y: number,
): DropTarget {
  if (tabs.stacked) {
    const rects = tabRectsOf(tabs);
    const pos = insertAlong(rects, y, "y");
    const boundary = rects.length > 0 ? pos.boundary : y;
    const pillY = clamp(
      boundary - 1,
      headerRect.y,
      headerRect.y + Math.max(0, headerRect.height - 2),
    );
    return makeTarget({
      kind: "tab",
      direction: "center",
      side,
      tabs,
      overlayRect: {
        x: headerRect.x + 6,
        y: pillY,
        width: Math.max(4, headerRect.width - 12),
        height: 2,
      },
      complementRect: null,
      insertIndex: rects.length > 0 ? pos.index : tabs.leaves.length,
      pill: true,
    });
  }
  const rects = tabRectsOf(tabs);
  const pos = insertAlong(rects, x, "x");
  const boundary = rects.length > 0 ? pos.boundary : x;
  const pillX = clamp(
    boundary - 1,
    headerRect.x,
    headerRect.x + Math.max(0, headerRect.width - 2),
  );
  return makeTarget({
    kind: "tab",
    direction: "center",
    side,
    tabs,
    overlayRect: {
      x: pillX,
      y: headerRect.y + 6,
      width: 2,
      height: Math.max(4, headerRect.height - 12),
    },
    complementRect: null,
    insertIndex: rects.length > 0 ? pos.index : tabs.leaves.length,
    pill: true,
  });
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
  const ribbon = workspace.leftRibbon;
  const docks: { side: "left" | "right"; dock: WorkspaceSidedock; toggle: Element | undefined }[] = [
    { side: "left", dock: workspace.leftSplit, toggle: ribbon?.leftDockToggleEl },
    { side: "right", dock: workspace.rightSplit, toggle: workspace.rightDockToggleEl },
  ];

  for (const { side, dock, toggle } of docks) {
    if (!dock?.collapsed) continue;
    const toggleRect = rectOf(toggle);
    if (validRect(toggleRect) && rectContains(toggleRect, x, y)) {
      return dockTarget(workspace, side, toggleRect);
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

  for (const { tabs, side, inSidedock } of collected) {
    const dock =
      side === "left"
        ? workspace.leftSplit
        : side === "right"
          ? workspace.rightSplit
          : null;
    if (inSidedock && dock?.collapsed) continue;

    const containerRect = rectOf(tabs.containerEl);
    const headerRect = rectOf(tabs.headerEl);
    const rawBodyRect = rectOf(tabs.bodyEl);
    const bodyRect = validRect(rawBodyRect) ? rawBodyRect : containerRect;

    if (validRect(headerRect) && rectContains(headerRect, x, y)) {
      if (!tabs.stacked && y - headerRect.y < headerRect.height / 3) {
        const splitRect = validRect(containerRect) ? containerRect : bodyRect;
        return splitTarget(tabs, side, "top", splitRect);
      }
      return headerTabTarget(tabs, side, headerRect, x, y);
    }

    if (validRect(bodyRect) && rectContains(bodyRect, x, y)) {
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
        .filter((c) => !inSidedock || c.direction === "top" || c.direction === "bottom")
        .sort((a, b) => a.dist - b.dist);
      const chosen = allowed[0];
      if (chosen) {
        return splitTarget(tabs, side, chosen.direction, bodyRect);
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
