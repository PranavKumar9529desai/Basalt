/**
 * Pure viewport-geometry, containment, and 1-D midpoint insertion helpers
 * shared across workspace tab DnD, Kanban DnD, and other pointer drags.
 * Kept strictly pure and DOM-free except for the null-safe `rectOf` reader.
 */
import { DRAG_HYSTERESIS_PX } from "./dragTarget";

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

export interface InsertPosition {
  index: number;
  boundary: number;
}

const ZERO_RECT: DropRect = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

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

export function spread(values: readonly number[]): number {
  return values.length === 0 ? 0 : Math.max(...values) - Math.min(...values);
}

function axisStart(rect: DropRect, axis: "x" | "y"): number {
  return axis === "x" ? rect.x : rect.y;
}

function axisSize(rect: DropRect, axis: "x" | "y"): number {
  return axis === "x" ? rect.width : rect.height;
}

/**
 * Insertion slot from midpoint crossings along one axis. Returns the index
 * (0..rects.length) and the leading/trailing edge coordinate for a pill
 * indicator.
 */
export function insertAlong(
  rects: readonly DropRect[],
  pos: number,
  axis: "x" | "y",
): InsertPosition {
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i]!;
    if (pos < axisStart(rect, axis) + axisSize(rect, axis) / 2) {
      return { index: i, boundary: axisStart(rect, axis) };
    }
  }
  const last = rects[rects.length - 1];
  return {
    index: rects.length,
    boundary: last ? axisStart(last, axis) + axisSize(last, axis) : 0,
  };
}

/**
 * Midpoint insertion with a hysteresis dead-zone around the separating
 * midpoint so jitter cannot oscillate the indicator between adjacent slots.
 */
export function insertAlongWithHysteresis(
  rects: readonly DropRect[],
  pos: number,
  axis: "x" | "y",
  currentIndex: number | null,
  hysteresisPx: number = DRAG_HYSTERESIS_PX,
): InsertPosition {
  const raw = insertAlong(rects, pos, axis);
  if (
    currentIndex === null ||
    currentIndex < 0 ||
    currentIndex > rects.length ||
    raw.index === currentIndex ||
    rects.length === 0
  ) {
    return raw;
  }
  const boundaryFor = (index: number): number => {
    if (index < rects.length) return axisStart(rects[index]!, axis);
    const last = rects[rects.length - 1]!;
    return axisStart(last, axis) + axisSize(last, axis);
  };
  if (raw.index > currentIndex) {
    const crossed = rects[raw.index - 1]!;
    const mid = axisStart(crossed, axis) + axisSize(crossed, axis) / 2;
    if (pos < mid + hysteresisPx) {
      return { index: currentIndex, boundary: boundaryFor(currentIndex) };
    }
    return raw;
  }
  const crossed = rects[currentIndex - 1]!;
  const mid = axisStart(crossed, axis) + axisSize(crossed, axis) / 2;
  if (pos > mid - hysteresisPx) {
    return { index: currentIndex, boundary: boundaryFor(currentIndex) };
  }
  return raw;
}
