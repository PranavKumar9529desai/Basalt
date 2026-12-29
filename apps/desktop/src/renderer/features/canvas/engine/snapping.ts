// Canvas snapping and selection alignment math.

export interface BBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface SnapPoint {
  readonly x: number;
  readonly y: number;
}

export interface SnapGuideline {
  readonly axis: "x" | "y";
  readonly from: SnapPoint;
  readonly to: SnapPoint;
  readonly points: readonly SnapPoint[];
}

export interface SnapResult {
  readonly dx: number;
  readonly dy: number;
  readonly snappedX: boolean;
  readonly snappedY: boolean;
  readonly guidelines: readonly SnapGuideline[];
}

export interface SelectionNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SelectionMode =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom"
  | "distribute-h"
  | "distribute-v"
  | "justify-h"
  | "justify-v"
  | "arrange-h"
  | "arrange-v"
  | "arrange-grid";

const EPSILON = 1e-9;
const SNAP_DISTANCE_PX = 15;

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON;
}

/** 5 snap anchors per bbox: 4 corners + center. */
function bboxSnapPoints(bbox: BBox): SnapPoint[] {
  return [
    { x: bbox.minX, y: bbox.minY },
    { x: bbox.minX, y: bbox.maxY },
    { x: bbox.maxX, y: bbox.minY },
    { x: bbox.maxX, y: bbox.maxY },
    { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 },
  ];
}

function uniqueSorted(values: readonly number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const unique: number[] = [];
  for (const value of sorted) {
    if (unique.length === 0 || !sameNumber(unique[unique.length - 1], value)) {
      unique.push(value);
    }
  }
  return unique;
}

function uniqueSortedPoints(points: readonly SnapPoint[]): SnapPoint[] {
  const sorted = [...points].sort((a, b) =>
    a.x !== b.x ? a.x - b.x : a.y - b.y,
  );
  const unique: SnapPoint[] = [];
  for (const point of sorted) {
    const last = unique[unique.length - 1];
    const duplicate =
      last && sameNumber(last.x, point.x) && sameNumber(last.y, point.y);
    if (!duplicate) unique.push(point);
  }
  return unique;
}

function nearestValue(
  sortedValues: readonly number[],
  target: number,
): number | null {
  if (sortedValues.length === 0) return null;
  let low = 0;
  let high = sortedValues.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const value = sortedValues[mid];
    if (value === target) return value;
    if (value < target) low = mid + 1;
    else high = mid - 1;
  }
  const upper = sortedValues[low];
  const lower = sortedValues[high];
  if (upper === undefined) return lower ?? null;
  if (lower === undefined) return upper;
  const upperDistance = Math.abs(upper - target);
  const lowerDistance = Math.abs(target - lower);
  // Ties pick the lower coordinate, matching Obsidian's binary search.
  return upperDistance < lowerDistance ? upper : lower;
}

interface AxisMatch {
  readonly movingCoord: number;
  readonly candidateCoord: number;
  readonly delta: number;
}

function findClosestAxisMatch(
  movingPoints: readonly SnapPoint[],
  candidatePoints: readonly SnapPoint[],
  axis: "x" | "y",
  maxDistance: number,
): AxisMatch | null {
  const axisValue = (point: SnapPoint): number =>
    axis === "x" ? point.x : point.y;
  const movingCoords = uniqueSorted(movingPoints.map(axisValue));
  const candidateCoords = uniqueSorted(candidatePoints.map(axisValue));
  let best: AxisMatch | null = null;
  let bestAbs = Number.POSITIVE_INFINITY;
  for (const movingCoord of movingCoords) {
    const candidateCoord = nearestValue(candidateCoords, movingCoord);
    if (candidateCoord === null) continue;
    const delta = candidateCoord - movingCoord;
    const distance = Math.abs(delta);
    if (distance <= maxDistance + EPSILON && distance < bestAbs - EPSILON) {
      bestAbs = distance;
      best = { movingCoord, candidateCoord, delta };
    }
  }
  return best;
}

function buildSnapGuideline(
  axis: "x" | "y",
  line: number,
  movingPoints: readonly SnapPoint[],
  candidatePoints: readonly SnapPoint[],
  dx: number,
  dy: number,
): SnapGuideline {
  const merged: SnapPoint[] = [];
  for (const point of movingPoints) {
    merged.push(
      axis === "x"
        ? { x: line, y: point.y + dy }
        : { x: point.x + dx, y: line },
    );
  }
  for (const point of candidatePoints) merged.push(point);
  const points = uniqueSortedPoints(merged);
  const first = points[0] ?? { x: line, y: line };
  let from = first;
  let to = first;
  for (const point of points) {
    if (axis === "x") {
      if (point.y < from.y) from = point;
      if (point.y > to.y) to = point;
    } else {
      if (point.x < from.x) from = point;
      if (point.x > to.x) to = point;
    }
  }
  return { axis, from, to, points };
}

function guidelinesForAxis(
  axis: "x" | "y",
  movingPoints: readonly SnapPoint[],
  candidatePoints: readonly SnapPoint[],
  dx: number,
  dy: number,
): SnapGuideline[] {
  const coord = (point: SnapPoint): number =>
    axis === "x" ? point.x : point.y;
  const delta = axis === "x" ? dx : dy;
  const lines: number[] = [];
  for (const mp of movingPoints) {
    const snapped = coord(mp) + delta;
    for (const cp of candidatePoints) {
      const target = coord(cp);
      if (sameNumber(snapped, target) && !lines.some((v) => sameNumber(v, target))) {
        lines.push(target);
      }
    }
  }
  lines.sort((a, b) => a - b);
  return lines.map((line) =>
    buildSnapGuideline(
      axis,
      line,
      movingPoints.filter((point) => sameNumber(coord(point) + delta, line)),
      candidatePoints.filter((point) => sameNumber(coord(point), line)),
      dx,
      dy,
    ),
  );
}

export function snapDistanceForScale(scale: number): number {
  return Math.ceil(SNAP_DISTANCE_PX / scale);
}

export function computeDragSnap(opts: {
  movingBBox: BBox;
  candidates: readonly BBox[];
  scale: number;
  gridSpacing: number;
  snapToObjects: boolean;
  snapToGrid: boolean;
}): SnapResult {
  const { movingBBox, candidates, scale, gridSpacing } = opts;
  let dx = 0;
  let dy = 0;
  let snappedX = false;
  let snappedY = false;
  let xMatch: AxisMatch | null = null;
  let yMatch: AxisMatch | null = null;
  const guidelines: SnapGuideline[] = [];

  const movingPoints = bboxSnapPoints(movingBBox);
  const candidatePoints = candidates.flatMap(bboxSnapPoints);

  if (opts.snapToObjects && candidatePoints.length > 0) {
    const maxDistance = snapDistanceForScale(scale);
    xMatch = findClosestAxisMatch(
      movingPoints,
      candidatePoints,
      "x",
      maxDistance,
    );
    yMatch = findClosestAxisMatch(
      movingPoints,
      candidatePoints,
      "y",
      maxDistance,
    );
    if (xMatch) {
      dx = xMatch.delta;
      snappedX = true;
    }
    if (yMatch) {
      dy = yMatch.delta;
      snappedY = true;
    }
  }

  if (opts.snapToGrid && Number.isFinite(gridSpacing) && gridSpacing > 0) {
    if (!xMatch) {
      dx =
        Math.round(movingBBox.minX / gridSpacing) * gridSpacing -
        movingBBox.minX;
      snappedX = true;
    }
    if (!yMatch) {
      dy =
        Math.round(movingBBox.minY / gridSpacing) * gridSpacing -
        movingBBox.minY;
      snappedY = true;
    }
  }

  if (xMatch) {
    guidelines.push(...guidelinesForAxis("x", movingPoints, candidatePoints, dx, dy));
  }
  if (yMatch) {
    guidelines.push(...guidelinesForAxis("y", movingPoints, candidatePoints, dx, dy));
  }

  return { dx, dy, snappedX, snappedY, guidelines };
}

export function computeResizeSnap(opts: {
  value: number;
  axis: "x" | "y";
  candidates: readonly BBox[];
  scale: number;
  gridSpacing: number;
  snapToObjects: boolean;
  snapToGrid: boolean;
}): { value: number; snapped: boolean; guideline: SnapGuideline | null } {
  const { value, axis, candidates, scale, gridSpacing } = opts;
  const candidatePoints = candidates.flatMap(bboxSnapPoints);
  let snappedValue = value;
  let snapped = false;
  let guideline: SnapGuideline | null = null;

  if (opts.snapToObjects && candidatePoints.length > 0) {
    const maxDistance = snapDistanceForScale(scale);
    const axisValue = (point: SnapPoint): number =>
      axis === "x" ? point.x : point.y;
    const coords = uniqueSorted(candidatePoints.map(axisValue));
    const target = nearestValue(coords, value);
    if (target !== null && Math.abs(target - value) <= maxDistance + EPSILON) {
      snapped = true;
      snappedValue = target;
      const matchingPoints: SnapPoint[] = [];
      let minPerp = Number.POSITIVE_INFINITY;
      let maxPerp = Number.NEGATIVE_INFINITY;
      for (const bbox of candidates) {
        const bboxPoints = bboxSnapPoints(bbox);
        const pointsOnLine = bboxPoints.filter((point) =>
          sameNumber(axisValue(point), target),
        );
        if (pointsOnLine.length === 0) continue;
        matchingPoints.push(...pointsOnLine);
        if (axis === "x") {
          minPerp = Math.min(minPerp, bbox.minY);
          maxPerp = Math.max(maxPerp, bbox.maxY);
        } else {
          minPerp = Math.min(minPerp, bbox.minX);
          maxPerp = Math.max(maxPerp, bbox.maxX);
        }
      }
      const points = uniqueSortedPoints(matchingPoints);
      const from: SnapPoint =
        axis === "x" ? { x: target, y: minPerp } : { x: minPerp, y: target };
      const to: SnapPoint =
        axis === "x" ? { x: target, y: maxPerp } : { x: maxPerp, y: target };
      guideline = { axis, from, to, points };
    }
  }

  if (
    !snapped &&
    opts.snapToGrid &&
    Number.isFinite(gridSpacing) &&
    gridSpacing > 0
  ) {
    snappedValue = Math.round(value / gridSpacing) * gridSpacing;
    snapped = true;
  }

  return { value: snappedValue, snapped, guideline };
}

function unionBounds(nodes: readonly SelectionNode[]): BBox {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  }
  return { minX, minY, maxX, maxY };
}

function distributeAxis(
  result: SelectionNode[],
  axis: "x" | "y",
  bounds: BBox,
): void {
  const position = axis === "x" ? "x" : "y";
  const size = axis === "x" ? "width" : "height";
  const secondary = axis === "x" ? "y" : "x";
  const sorted = [...result].sort((a, b) =>
    a[position] !== b[position]
      ? a[position] - b[position]
      : a[secondary] - b[secondary],
  );
  let total = 0;
  for (const node of sorted) total += node[size];
  const extent =
    axis === "x" ? bounds.maxX - bounds.minX : bounds.maxY - bounds.minY;
  const gap = (extent - total) / (sorted.length - 1);
  for (let index = 1; index < sorted.length - 1; index++) {
    const previous = sorted[index - 1];
    sorted[index][position] = previous[position] + previous[size] + gap;
  }
}

export function computeSelectionAlignment(
  nodes: readonly SelectionNode[],
  mode: SelectionMode,
  gridSpacing: number,
  bounds?: BBox,
): ReadonlyArray<SelectionNode> {
  if (nodes.length === 0) return [];
  const result = nodes.map((node) => ({ ...node }));
  const selectionBounds = bounds ?? unionBounds(result);
  const alignX =
    mode === "left" ? 0 : mode === "center" ? 0.5 : mode === "right" ? 1 : null;
  const alignY =
    mode === "top" ? 0 : mode === "middle" ? 0.5 : mode === "bottom" ? 1 : null;
  if (alignX !== null || alignY !== null) {
    const { minX, minY, maxX, maxY } = selectionBounds;
    for (const node of result) {
      if (alignX !== null) node.x = minX + (maxX - minX - node.width) * alignX;
      if (alignY !== null) {
        node.y = minY + (maxY - minY - node.height) * alignY;
      }
    }
    return result;
  }

  if (result.length <= 1) return result;

  switch (mode) {
    case "distribute-h":
      distributeAxis(result, "x", selectionBounds);
      break;
    case "distribute-v":
      distributeAxis(result, "y", selectionBounds);
      break;
    case "justify-h":
      for (const node of result) {
        node.x = selectionBounds.minX;
        node.width = selectionBounds.maxX - selectionBounds.minX;
      }
      break;
    case "justify-v":
      for (const node of result) {
        node.y = selectionBounds.minY;
        node.height = selectionBounds.maxY - selectionBounds.minY;
      }
      break;
    case "arrange-h":
    case "arrange-v":
    case "arrange-grid": {
      const sortedByY = [...result].sort((a, b) => a.y - b.y);
      const rows: (typeof result)[] = [];
      let rowBottom = Number.NEGATIVE_INFINITY;
      for (const node of sortedByY) {
        if (node.y < rowBottom) {
          const row = rows[rows.length - 1];
          row.push(node);
          const bottom = node.y + node.height;
          if (bottom < rowBottom) rowBottom = bottom;
        } else {
          rows.push([node]);
          rowBottom = node.y + node.height;
        }
      }
      for (const row of rows) row.sort((a, b) => a.x - b.x);
      const flattened = rows.flat();
      if (mode === "arrange-h") {
        for (let index = 1; index < flattened.length; index++) {
          const previous = flattened[index - 1];
          const node = flattened[index];
          node.x = previous.x + previous.width + gridSpacing;
          node.y = previous.y;
        }
      } else if (mode === "arrange-v") {
        for (let index = 1; index < flattened.length; index++) {
          const previous = flattened[index - 1];
          const node = flattened[index];
          node.x = previous.x;
          node.y = previous.y + previous.height + gridSpacing;
        }
      } else {
        let rowY = selectionBounds.minY;
        for (const row of rows) {
          const first = row[0];
          if (!first) continue;
          first.x = selectionBounds.minX;
          first.y = rowY;
          let rowHeight = first.height;
          for (let index = 1; index < row.length; index++) {
            const previous = row[index - 1];
            const node = row[index];
            node.x = previous.x + previous.width + gridSpacing;
            node.y = rowY;
            rowHeight = Math.max(rowHeight, node.height);
          }
          rowY += rowHeight + gridSpacing;
        }
      }
      break;
    }
  }

  return result;
}
