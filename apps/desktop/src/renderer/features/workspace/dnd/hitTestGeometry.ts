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

export interface SplitZoneRects {
  overlayRect: DropRect;
  complementRect: DropRect;
}

const ZERO_RECT: DropRect = { x: 0, y: 0, width: 0, height: 0 };

export function num(value: unknown): number | undefined {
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

export function validRect(rect: DropRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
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
  /** Tabs target: the header locks the winner and its top third splits above. */
  readonly tabs?: boolean;
  readonly stacked?: boolean;
  readonly inHeader?: boolean;
  readonly headerHeight?: number;
}

/**
 * Obsidian drop-direction resolution over one container rect: the edge
 * with the smallest normalised distance wins when it is under a third
 * of the pane, otherwise the drop is a centre (tab) drop. For tabs
 * targets the header locks the winner at 0, except the header's top
 * third which resolves to a top split; stacked targets bar the side
 * edges off-header and reset the bar after that top branch.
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
  if (options.tabs && options.stacked && !options.inHeader) {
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
    if (options.tabs) {
      if (!options.stacked && options.inHeader) best = 0;
      if (y - rect.y <= (options.headerHeight ?? 0) / 3) direction = "top";
      else if (options.stacked) best = 1;
    } else {
      direction = "top";
    }
  }
  consider("left", Math.abs(x - rect.x) / rect.width);
  consider("right", Math.abs(x - (rect.x + rect.width)) / rect.width);
  consider("bottom", Math.abs(y - (rect.y + rect.height)) / rect.height);
  return direction;
}

export function unionRect(rects: readonly DropRect[]): DropRect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

export function spread(values: readonly number[]): number {
  return values.length === 0 ? 0 : Math.max(...values) - Math.min(...values);
}
