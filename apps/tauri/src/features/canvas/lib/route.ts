import type { XYPosition } from "@xyflow/react";

export interface CanvasNodeObstacle {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type Rect = CanvasNodeObstacle;
interface QueueEntry {
  index: number;
  cost: number;
  priority: number;
}

export const CANVAS_ROUTING_CLEARANCE = 20;
const ROUTE_CLEARANCE = CANVAS_ROUTING_CLEARANCE;
const ROUTE_PADDING = 320;
class MinHeap {
  private items: QueueEntry[] = [];

  push(entry: QueueEntry) {
    const items = this.items;
    let index = items.length;
    items.push(entry);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent]!.priority <= entry.priority) break;
      items[index] = items[parent]!;
      index = parent;
    }
    items[index] = entry;
  }

  pop(): QueueEntry | undefined {
    const items = this.items;
    const first = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        if (left >= items.length) break;
        const right = left + 1;
        const child =
          right < items.length && items[right]!.priority < items[left]!.priority
            ? right
            : left;
        if (items[child]!.priority >= last.priority) break;
        items[index] = items[child]!;
        index = child;
      }
      items[index] = last;
    }
    return first;
  }
}

function segmentClear(start: XYPosition, end: XYPosition, rects: Rect[]) {
  return rects.every((rect) => {
    if (start.y === end.y) {
      return !(
        start.y > rect.y &&
        start.y < rect.y + rect.height &&
        Math.max(Math.min(start.x, end.x), rect.x) <
          Math.min(Math.max(start.x, end.x), rect.x + rect.width)
      );
    }
    return !(
      start.x > rect.x &&
      start.x < rect.x + rect.width &&
      Math.max(Math.min(start.y, end.y), rect.y) <
        Math.min(Math.max(start.y, end.y), rect.y + rect.height)
    );
  });
}

function pointInside(point: XYPosition, rect: Rect) {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

export function findCanvasRoute(
  start: XYPosition,
  end: XYPosition,
  obstacles: CanvasNodeObstacle[],
): XYPosition[] | null {
  // ponytail: compressed-grid A* avoids dense raster allocations; use a spatial index if rectangle scans become hot at larger scales.
  const rects = obstacles.map((rect) => ({
    ...rect,
    x: rect.x - ROUTE_CLEARANCE,
    y: rect.y - ROUTE_CLEARANCE,
    width: rect.width + ROUTE_CLEARANCE * 2,
    height: rect.height + ROUTE_CLEARANCE * 2,
  }));
  if (rects.some((rect) => pointInside(start, rect) || pointInside(end, rect))) {
    return null;
  }

  const bounds = rects.reduce(
    (current, rect) => ({
      minX: Math.min(current.minX, rect.x),
      minY: Math.min(current.minY, rect.y),
      maxX: Math.max(current.maxX, rect.x + rect.width),
      maxY: Math.max(current.maxY, rect.y + rect.height),
    }),
    {
      minX: Math.min(start.x, end.x),
      minY: Math.min(start.y, end.y),
      maxX: Math.max(start.x, end.x),
      maxY: Math.max(start.y, end.y),
    },
  );
  const xs = [
    ...new Set([
      start.x,
      end.x,
      bounds.minX - ROUTE_PADDING,
      bounds.maxX + ROUTE_PADDING,
      ...rects.flatMap((rect) => [rect.x, rect.x + rect.width]),
    ]),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set([
      start.y,
      end.y,
      bounds.minY - ROUTE_PADDING,
      bounds.maxY + ROUTE_PADDING,
      ...rects.flatMap((rect) => [rect.y, rect.y + rect.height]),
    ]),
  ].sort((a, b) => a - b);
  const xIndexes = new Map(xs.map((x, index) => [x, index]));
  const yIndexes = new Map(ys.map((y, index) => [y, index]));
  const width = xs.length;
  const startIndex = yIndexes.get(start.y)! * width + xIndexes.get(start.x)!;
  const endIndex = yIndexes.get(end.y)! * width + xIndexes.get(end.x)!;
  const queue = new MinHeap();
  const costs = new Map([[startIndex, 0]]);
  const parents = new Map<number, number>();
  const closed = new Set<number>();
  const pointAt = (index: number): XYPosition => ({
    x: xs[index % width]!,
    y: ys[Math.floor(index / width)]!,
  });
  const heuristic = (point: XYPosition) =>
    Math.abs(point.x - end.x) + Math.abs(point.y - end.y);
  queue.push({ index: startIndex, cost: 0, priority: heuristic(start) });

  while (true) {
    const current = queue.pop();
    if (!current) return null;
    if (closed.has(current.index)) continue;
    if (current.index === endIndex) break;
    closed.add(current.index);

    const xIndex = current.index % width;
    const yIndex = Math.floor(current.index / width);
    const neighbors = [
      yIndex > 0 ? current.index - width : -1,
      xIndex + 1 < width ? current.index + 1 : -1,
      yIndex + 1 < ys.length ? current.index + width : -1,
      xIndex > 0 ? current.index - 1 : -1,
    ];
    const currentPoint = pointAt(current.index);
    for (const nextIndex of neighbors) {
      if (nextIndex < 0 || closed.has(nextIndex)) continue;
      const nextPoint = pointAt(nextIndex);
      if (!segmentClear(currentPoint, nextPoint, rects)) continue;
      const cost =
        current.cost +
        Math.hypot(nextPoint.x - currentPoint.x, nextPoint.y - currentPoint.y);
      if (cost >= (costs.get(nextIndex) ?? Infinity)) continue;
      costs.set(nextIndex, cost);
      parents.set(nextIndex, current.index);
      queue.push({
        index: nextIndex,
        cost,
        priority: cost + heuristic(nextPoint),
      });
    }
  }

  const route = [pointAt(endIndex)];
  for (let index = endIndex; index !== startIndex; ) {
    const parent = parents.get(index);
    if (parent === undefined) return null;
    index = parent;
    route.push(pointAt(index));
  }
  return route.reverse();
}
