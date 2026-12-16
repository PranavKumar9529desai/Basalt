import type { Workspace } from "../core/Workspace";
import { WorkspaceParent, type WorkspaceItem } from "../core/WorkspaceItem";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import type { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import {
  clamp,
  edgeWedgeSize,
  normalizeRect,
  num,
  rectContains,
  rectOf,
  resolveDropDirection,
  splitZoneRects,
  spread,
  validRect,
  type DropDirection,
  type DropKind,
  type DropRect,
  type DropSide,
  type PointLike,
  type RectLike,
  type SplitZoneRects,
} from "./hitTestGeometry";

export {
  edgeWedgeSize,
  normalizeRect,
  rectContains,
  rectOf,
  splitZoneRects,
  type DropDirection,
  type DropKind,
  type DropRect,
  type DropSide,
  type PointLike,
  type RectLike,
  type SplitZoneRects,
};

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

export interface TabHitRect {
  leafIndex: number;
  rect: DropRect;
}

/** Cached rects for one pane, captured once at drag start. */
export interface PaneHitRects {
  tabs: WorkspaceTabs;
  side: DropSide;
  stacked: boolean;
  containerRect: DropRect;
  headerRect: DropRect;
  innerRect: DropRect;
  bodyRect: DropRect;
  tabRects: TabHitRect[];
}

/** Cached rects for one dock; `toggleRect` is the typed toggle's rect. */
export interface DockHitRects {
  side: "left" | "right";
  collapsed: boolean;
  containerRect: DropRect;
  sashRect: DropRect;
  toggleRect: DropRect;
}

/**
 * Every rect a drag needs, read exactly once. `hitTest` with a snapshot
 * performs no layout reads and no DOM queries per move; callers recapture
 * on scroll/resize/layout-change invalidation.
 */
export interface HitTestSnapshot {
  panes: readonly PaneHitRects[];
  docks: readonly DockHitRects[];
}

function tabRectsOf(tabs: WorkspaceTabs): TabHitRect[] {
  const out: TabHitRect[] = [];
  tabs.leaves.forEach((leaf, leafIndex) => {
    const rect = rectOf(leaf.tabHeaderEl);
    if (validRect(rect)) out.push({ leafIndex, rect });
  });
  return out;
}

/**
 * The typed dock toggle for a side — the ribbon's left toggle or the
 * workspace-owned right toggle, resolved directly with no per-move DOM
 * search for toggle-like controls.
 */
function dockToggleEl(workspace: Workspace, side: "left" | "right"): HTMLElement | null {
  if (side === "left") return workspace.leftRibbon?.leftDockToggleEl ?? null;
  return workspace.rightDockToggleEl ?? null;
}

export function captureHitTestSnapshot(workspace: Workspace): HitTestSnapshot {
  const panes = collectTabs(workspace).map(({ tabs, side }) => ({
    tabs,
    side,
    stacked: tabs.stacked,
    containerRect: rectOf(tabs.containerEl),
    headerRect: rectOf(tabs.headerEl),
    innerRect: rectOf(tabs.innerEl),
    bodyRect: rectOf(tabs.bodyEl),
    tabRects: tabRectsOf(tabs),
  }));
  const docks = (["left", "right"] as const).map((side) => {
    const dock: WorkspaceSidedock | undefined =
      side === "left" ? workspace.leftSplit : workspace.rightSplit;
    return {
      side,
      collapsed: dock?.collapsed ?? true,
      containerRect: rectOf(dock?.containerEl),
      sashRect: rectOf(dock?.resizeHandleEl),
      toggleRect: rectOf(dockToggleEl(workspace, side)),
    };
  });
  return { panes, docks };
}

function makeTarget(partial: Omit<DropTarget, "rect">): DropTarget {
  return { ...partial, rect: partial.overlayRect };
}

function dockTarget(
  side: "left" | "right",
  overlayRect: DropRect,
  tabs: WorkspaceTabs | null,
): DropTarget {
  return makeTarget({
    kind: "dock",
    direction: "center",
    side,
    tabs,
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

/** Rects whose centre falls inside `container` (all when none do). */
function rectsInside(entries: TabHitRect[], container: DropRect): TabHitRect[] {
  if (!validRect(container)) return entries;
  const inside = entries.filter(({ rect: r }) => rectContains(container, r.x + r.width / 2, r.y + r.height / 2));
  return inside.length > 0 ? inside : entries;
}

function mappedInsertIndex(entries: readonly TabHitRect[], filteredIndex: number, fallbackCount: number): number {
  if (entries.length === 0) return fallbackCount;
  return filteredIndex < entries.length ? entries[filteredIndex]!.leafIndex : entries[entries.length - 1]!.leafIndex + 1;
}

/** Normal-mode insertion: midpoints of tabs inside the header inner. */
function normalTabTarget(tabs: WorkspaceTabs, side: DropSide, headerRect: DropRect, innerRect: DropRect, x: number, tabRects: readonly TabHitRect[]): DropTarget {
  const track = validRect(innerRect) ? innerRect : headerRect;
  const entries = rectsInside([...tabRects], track);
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
function stackedTabTarget(tabs: WorkspaceTabs, side: DropSide, track: DropRect, x: number, y: number, tabRects: readonly TabHitRect[], bodyRect: DropRect): DropTarget {
  const entries = rectsInside([...tabRects], bodyRect);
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

export interface HitTestOptions {
  /** Dragged leaf; over its sole-tab pane the centre tab target is hidden. */
  sourceLeaf?: WorkspaceLeaf | null;
  /**
   * Rects cached at drag start (see `captureHitTestSnapshot`). When given,
   * hit testing is pure arithmetic over the snapshot: no layout reads, no
   * DOM queries. When omitted, rects are read live, containment-first.
   */
  snapshot?: HitTestSnapshot | null;
}

/**
 * Per-pane rect access: the container rect is read first and gates every
 * other read, so header, body and tab rects for panes away from the
 * pointer stay unread. With a snapshot every accessor returns cached rects.
 */
interface PaneAccess {
  tabs: WorkspaceTabs;
  side: DropSide;
  stacked: boolean;
  containerRect: DropRect;
  headerRect: () => DropRect;
  innerRect: () => DropRect;
  bodyRect: () => DropRect;
  tabRects: () => readonly TabHitRect[];
}

interface DockAccess {
  side: "left" | "right";
  collapsed: boolean;
  toggleRect: () => DropRect;
  containerRect: () => DropRect;
  sashRect: () => DropRect;
}

export function hitTest(
  workspace: Workspace,
  clientX: number,
  clientY: number,
  options?: HitTestOptions,
): DropTarget | null;
export function hitTest(
  workspace: Workspace,
  point: PointLike,
  options?: HitTestOptions,
): DropTarget | null;
export function hitTest(
  workspace: Workspace,
  pointOrX: PointLike | number,
  clientYOrOptions?: number | HitTestOptions,
  maybeOptions?: HitTestOptions,
): DropTarget | null {
  const clientY = typeof clientYOrOptions === "number" ? clientYOrOptions : undefined;
  const options =
    typeof clientYOrOptions === "object" && clientYOrOptions !== null
      ? clientYOrOptions
      : maybeOptions;
  const point = parsePoint([pointOrX, clientY]);
  if (!point || !workspace) return null;
  const { x, y } = point;
  const snapshot = options?.snapshot ?? null;

  const panes: PaneAccess[] = snapshot
    ? snapshot.panes.map((pane) => ({
        tabs: pane.tabs,
        side: pane.side,
        stacked: pane.stacked,
        containerRect: pane.containerRect,
        headerRect: () => pane.headerRect,
        innerRect: () => pane.innerRect,
        bodyRect: () => pane.bodyRect,
        tabRects: () => pane.tabRects,
      }))
    : collectTabs(workspace).map(({ tabs, side }) => ({
        tabs,
        side,
        stacked: tabs.stacked,
        containerRect: rectOf(tabs.containerEl),
        headerRect: () => rectOf(tabs.headerEl),
        innerRect: () => rectOf(tabs.innerEl),
        bodyRect: () => rectOf(tabs.bodyEl),
        tabRects: () => tabRectsOf(tabs),
      }));

  const docks: DockAccess[] = snapshot
    ? snapshot.docks.map((dock) => ({
        side: dock.side,
        collapsed: dock.collapsed,
        toggleRect: () => dock.toggleRect,
        containerRect: () => dock.containerRect,
        sashRect: () => dock.sashRect,
      }))
    : (["left", "right"] as const).map((side) => {
        const dock = side === "left" ? workspace.leftSplit : workspace.rightSplit;
        return {
          side,
          collapsed: dock?.collapsed ?? true,
          toggleRect: () => rectOf(dockToggleEl(workspace, side)),
          containerRect: () => rectOf(dock?.containerEl),
          sashRect: () => rectOf(dock?.resizeHandleEl),
        };
      });

  const firstTabs = (side: DropSide): WorkspaceTabs | null =>
    panes.find((pane) => pane.side === side)?.tabs ?? null;
  const dockCollapsed = (side: "left" | "right"): boolean =>
    docks.find((dock) => dock.side === side)?.collapsed ?? true;

  // Collapsed-dock toggles first: dropping on one expands the dock.
  for (const dock of docks) {
    if (!dock.collapsed) continue;
    const toggleRect = dock.toggleRect();
    if (validRect(toggleRect) && rectContains(toggleRect, x, y)) {
      return dockTarget(dock.side, toggleRect, firstTabs(dock.side));
    }
  }

  for (const dock of docks) {
    if (!dock.collapsed) continue;
    const rect = dock.containerRect();
    if (validRect(rect) && rectContains(rect, x, y)) {
      return dockTarget(dock.side, rect, firstTabs(dock.side));
    }
    const sashRect = dock.sashRect();
    if (
      validRect(sashRect) &&
      x >= sashRect.x - 6 &&
      x < sashRect.x + sashRect.width + 6 &&
      y >= sashRect.y - 6 &&
      y < sashRect.y + sashRect.height + 6
    ) {
      return dockTarget(dock.side, sashRect, firstTabs(dock.side));
    }
    if (rect.height > 0) {
      const edgeX = dock.side === "left" ? rect.x + rect.width : rect.x;
      if (x >= edgeX - 6 && x <= edgeX + 6 && y >= rect.y && y < rect.y + rect.height) {
        return dockTarget(dock.side, { x: edgeX - 2, y: rect.y, width: 4, height: rect.height }, firstTabs(dock.side));
      }
    }
  }

  // Expanded but empty docks accept the drop over their container.
  for (const dock of docks) {
    if (dock.collapsed === false && !panes.some((pane) => pane.side === dock.side)) {
      const rect = dock.containerRect();
      if (validRect(rect) && rectContains(rect, x, y)) {
        return dockTarget(dock.side, rect, firstTabs(dock.side));
      }
    }
  }

  for (const pane of panes) {
    if (pane.side !== "main" && dockCollapsed(pane.side)) continue;

    // Containment first: header/body/tab rects are read only for the pane
    // the pointer is actually over.
    const containerRect = pane.containerRect;
    if (!validRect(containerRect) || !rectContains(containerRect, x, y)) continue;

    const headerRect = pane.headerRect();
    const rawBodyRect = pane.bodyRect();
    const bodyRect = validRect(rawBodyRect) ? rawBodyRect : containerRect;
    const inHeader = validRect(headerRect) && rectContains(headerRect, x, y);
    const inBody = validRect(bodyRect) && rectContains(bodyRect, x, y);

    const direction = resolveDropDirection(containerRect, x, y, {
      stacked: pane.stacked,
      inHeader,
      headerHeight: validRect(headerRect) ? headerRect.height : 0,
      excluded: pane.side === "main" ? undefined : ["left", "right"],
    });
    if (direction !== "center") {
      return splitTarget(pane.tabs, pane.side, direction, containerRect);
    }
    // A sole tab has nowhere to reorder to inside its own pane, but an edge
    // split is still meaningful: only the centre target is suppressed.
    const isSingleTabSelf =
      options?.sourceLeaf != null &&
      options.sourceLeaf.parent === pane.tabs &&
      pane.tabs.leaves.length <= 1;
    if (isSingleTabSelf) continue;
    if (pane.stacked) {
      const track = inBody || !validRect(headerRect) ? bodyRect : headerRect;
      return stackedTabTarget(pane.tabs, pane.side, track, x, y, pane.tabRects(), rawBodyRect);
    }
    const effectiveHeaderRect = validRect(headerRect) ? headerRect : containerRect;
    return normalTabTarget(pane.tabs, pane.side, effectiveHeaderRect, pane.innerRect(), x, pane.tabRects());
  }

  return null;
}
