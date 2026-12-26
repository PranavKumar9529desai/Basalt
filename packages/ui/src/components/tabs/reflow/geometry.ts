/** Pure measurements for tab strip reflow. No DOM, no React, no timing. */

export interface TabRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RectMap = ReadonlyMap<string, TabRect>;

export interface TabMove {
  id: string;
  dx: number;
  dy: number;
  fromWidth: number;
  toWidth: number;
  /** Width is held at its previous value until the pointer leaves the strip. */
  frozen?: boolean;
}

export interface TabExit {
  id: string;
  rect: TabRect;
}

export type TabEntry =
  | { id: string; kind: "fade" }
  | { id: string; kind: "edge"; fromX: number };

export interface ReflowPlan {
  moves: TabMove[];
  exits: TabExit[];
  entries: TabEntry[];
}

export interface ComputeReflowOptions {
  /** The full model sequence. An id absent here is a removal, not a hidden tab. */
  currentIds: readonly string[];
  /** Right clip edge of the strip, used as the origin of an edge entry. */
  edgeX?: number;
  reducedMotion?: boolean;
  freezeWidth?: boolean;
}

const EPSILON = 0.5;

export const EMPTY_REFLOW: ReflowPlan = Object.freeze({ moves: [], exits: [], entries: [] });

/**
 * Diff two measured rect maps into the moves, exits and entries of one beat.
 * Rect maps carry only pills that are actually laid out; a zero-rect hidden
 * pill is omitted by the caller.
 */
export function computeReflow(
  previous: RectMap,
  next: RectMap,
  options: ComputeReflowOptions,
): ReflowPlan {
  if (options.reducedMotion) return EMPTY_REFLOW;
  if (next.size === 0) return EMPTY_REFLOW;

  let survivorCount = 0;
  for (const id of next.keys()) {
    if (previous.has(id)) survivorCount += 1;
  }
  if (survivorCount === 0) return EMPTY_REFLOW;

  const current = new Set(options.currentIds);
  const nextOrder = [...next.keys()];

  const exits: TabExit[] = [];
  for (const [id, rect] of previous) {
    if (!next.has(id) && !current.has(id)) exits.push({ id, rect });
  }

  const entries: TabEntry[] = [];
  for (const [id, rect] of next) {
    if (previous.has(id)) continue;
    if (nextOrder.indexOf(id) === nextOrder.length - 1) {
      entries.push({
        id,
        kind: "edge",
        fromX: options.edgeX ?? rect.x + rect.width,
      });
    } else {
      entries.push({ id, kind: "fade" });
    }
  }

  const moves: TabMove[] = [];
  for (const [id, rect] of next) {
    const before = previous.get(id);
    if (!before) continue;
    const rawDx = before.x - rect.x;
    const dx = Math.abs(rawDx) < EPSILON ? 0 : rawDx;
    const rawDy = before.y - rect.y;
    const dy = Math.abs(rawDy) < EPSILON ? 0 : rawDy;
    const toWidth = options.freezeWidth ? before.width : rect.width;
    if (dx === 0 && dy === 0 && toWidth === before.width) continue;
    moves.push({
      id,
      dx,
      dy,
      fromWidth: before.width,
      toWidth,
      ...(options.freezeWidth && rect.width !== before.width ? { frozen: true } : {}),
    });
  }

  return { moves, exits, entries };
}
