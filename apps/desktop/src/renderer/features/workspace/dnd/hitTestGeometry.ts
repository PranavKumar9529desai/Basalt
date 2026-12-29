import {
  clamp,
  insertAlong,
  normalizeRect,
  num,
  rectContains,
  rectOf,
  spread,
  validRect,
  type DropRect,
  type InsertPosition,
  type PointLike,
  type RectLike,
} from "@workspace/ui/lib/dragGeometry";

export {
  clamp,
  insertAlong,
  normalizeRect,
  num,
  rectContains,
  rectOf,
  spread,
  validRect,
  type DropRect,
  type InsertPosition,
  type PointLike,
  type RectLike,
};

export type DropDirection = "center" | "top" | "bottom" | "left" | "right";
export type DropSide = "main" | "left" | "right";
export type DropKind = "tab" | "split" | "dock";

export interface SplitZoneRects {
  overlayRect: DropRect;
  complementRect: DropRect;
}

/** Outer-edge wedge size for one axis: a third of the pane, 40 px floor. */
export function edgeWedgeSize(dim: number): number {
  if (!Number.isFinite(dim) || dim <= 0) return 0;
  return Math.max(dim / 3, 40);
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

export interface ResolveDropDirectionOptions {
  readonly excluded?: readonly Exclude<DropDirection, "center">[];
  readonly stacked?: boolean;
  readonly inHeader?: boolean;
  readonly headerHeight?: number;
}

/**
 * Obsidian drop-direction resolution over one tabs container rect: the
 * edge with the smallest normalised distance wins when it is under a
 * third of the pane, otherwise the drop is a centre (tab) drop. The
 * header locks the winner at 0, except the header's top third which
 * resolves to a top split; stacked targets bar the side edges
 * off-header and reset the bar after that top branch.
 */
export function resolveDropDirection(
  rectInput: RectLike,
  x: number,
  y: number,
  options: ResolveDropDirectionOptions = {},
): DropDirection {
  const rect = normalizeRect(rectInput);
  if (!validRect(rect)) return "center";
  const excluded = new Set<Exclude<DropDirection, "center">>(options.excluded ?? []);
  if (options.stacked && !options.inHeader) {
    excluded.add("left");
    excluded.add("right");
  }
  let best = 1;
  let direction: DropDirection = "center";
  const consider = (edge: Exclude<DropDirection, "center">, fraction: number): void => {
    if (fraction < 0.33 && fraction < best && !excluded.has(edge)) {
      best = fraction;
      direction = edge;
    }
  };
  const top = Math.abs(y - rect.y) / rect.height;
  if (top < 0.33 && top < best && !excluded.has("top")) {
    best = top;
    if (!options.stacked && options.inHeader) best = 0;
    if (y - rect.y <= (options.headerHeight ?? 0) / 3) direction = "top";
    else if (options.stacked) best = 1;
  }
  consider("left", Math.abs(x - rect.x) / rect.width);
  consider("right", Math.abs(x - (rect.x + rect.width)) / rect.width);
  consider("bottom", Math.abs(y - (rect.y + rect.height)) / rect.height);
  return direction;
}
