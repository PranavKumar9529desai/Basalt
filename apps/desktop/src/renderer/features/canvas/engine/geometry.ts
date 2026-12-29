// Pure geometry helpers for the native Canvas engine.
import type { CanvasNode, Side } from "../types";

export interface Point {
  x: number;
  y: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type EdgeEnd = "none" | "arrow";

export interface EdgeBezier {
  fromAnchor: Point;
  toAnchor: Point;
  from: Point;
  to: Point;
  cp1: Point;
  cp2: Point;
  path: string;
  center: Point;
}

export const EDGE_ENDPOINT_OFFSET = 7;
export const MIN_CONTROL_DISTANCE = 70;
export const MAX_CONTROL_DISTANCE = 150;

type NodeBox = Pick<CanvasNode, "x" | "y" | "width" | "height">;

export function nodeBBox(node: NodeBox): BBox {
  return {
    minX: node.x,
    minY: node.y,
    maxX: node.x + node.width,
    maxY: node.y + node.height,
  };
}

export function sideMidpoint(bbox: BBox, side: Side): Point {
  switch (side) {
    case "top":
      return { x: (bbox.minX + bbox.maxX) / 2, y: bbox.minY };
    case "right":
      return { x: bbox.maxX, y: (bbox.minY + bbox.maxY) / 2 };
    case "bottom":
      return { x: (bbox.minX + bbox.maxX) / 2, y: bbox.maxY };
    case "left":
      return { x: bbox.minX, y: (bbox.minY + bbox.maxY) / 2 };
  }
}

export function offsetPoint(pt: Point, side: Side, dist: number): Point {
  switch (side) {
    case "top":
      return { x: pt.x, y: pt.y - dist };
    case "right":
      return { x: pt.x + dist, y: pt.y };
    case "bottom":
      return { x: pt.x, y: pt.y + dist };
    case "left":
      return { x: pt.x - dist, y: pt.y };
  }
}

export function inferSide(from: BBox, to: BBox): Side {
  const fromX = (from.minX + from.maxX) / 2;
  const fromY = (from.minY + from.maxY) / 2;
  const toX = (to.minX + to.maxX) / 2;
  const toY = (to.minY + to.maxY) / 2;
  const angle = Math.atan2(toY - fromY, toX - fromX);
  const aspect = Math.atan2(from.maxY - from.minY, from.maxX - from.minX);
  if (angle > -aspect && angle <= aspect) return "right";
  if (angle > aspect && angle <= Math.PI - aspect) return "bottom";
  if (angle > Math.PI - aspect || angle <= -(Math.PI - aspect)) return "left";
  return "top";
}

export function expandBBox(bbox: BBox, pad: number): BBox {
  return {
    minX: bbox.minX - pad,
    minY: bbox.minY - pad,
    maxX: bbox.maxX + pad,
    maxY: bbox.maxY + pad,
  };
}

export function unionBBox(bboxes: readonly BBox[]): BBox | null {
  if (bboxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const bbox of bboxes) {
    minX = Math.min(minX, bbox.minX);
    minY = Math.min(minY, bbox.minY);
    maxX = Math.max(maxX, bbox.maxX);
    maxY = Math.max(maxY, bbox.maxY);
  }
  return { minX, minY, maxX, maxY };
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY
  );
}

export function bboxContains(outer: BBox, inner: BBox): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  );
}

export function connectionExcludeIds(
  nodes: Iterable<CanvasNode>,
  nodeId: string,
): Set<string> {
  const excluded = new Set<string>([nodeId]);
  const list = Array.from(nodes);
  const source = list.find((node) => node.id === nodeId);
  if (!source) return excluded;
  const sourceBox = nodeBBox(source);
  for (const candidate of list) {
    if (candidate.id === nodeId) continue;
    const candidateBox = nodeBBox(candidate);
    const ancestor =
      candidate.type === "group" && bboxContains(candidateBox, sourceBox);
    const descendant =
      source.type === "group" && bboxContains(sourceBox, candidateBox);
    if (ancestor || descendant) excluded.add(candidate.id);
  }
  return excluded;
}

function controlDistance(from: Point, to: Point): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.min(
    MAX_CONTROL_DISTANCE,
    Math.max(MIN_CONTROL_DISTANCE, distance / 2),
  );
}

function cubicPoint(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const a = 1 - t;
  return (
    a * a * a * p0 +
    3 * t * a * a * p1 +
    3 * t * t * a * p2 +
    t * t * t * p3
  );
}

function cubicExtrema(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const roots: number[] = [];
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) {
      const t = -c / b;
      if (t > 0 && t < 1) roots.push(t);
    }
    return roots;
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return roots;
  const sqrt = Math.sqrt(discriminant);
  for (const t of [(-b + sqrt) / (2 * a), (-b - sqrt) / (2 * a)]) {
    if (t > 0 && t < 1) roots.push(t);
  }
  return roots;
}

function bezierPoints(
  fromAnchor: Point,
  fromSide: Side,
  toAnchor: Point,
  toSide: Side,
): Pick<EdgeBezier, "from" | "to" | "cp1" | "cp2"> {
  const from = offsetPoint(fromAnchor, fromSide, EDGE_ENDPOINT_OFFSET);
  const to = offsetPoint(toAnchor, toSide, EDGE_ENDPOINT_OFFSET);
  const distance = controlDistance(from, to);
  return {
    from,
    to,
    cp1: offsetPoint(from, fromSide, distance),
    cp2: offsetPoint(to, toSide, distance),
  };
}

export function computeEdgeBezier(
  fromPt: Point,
  fromSide: Side,
  toPt: Point,
  toSide: Side,
  fromEnd: EdgeEnd,
  toEnd: EdgeEnd,
): EdgeBezier {
  const fromAnchor = { x: fromPt.x, y: fromPt.y };
  const toAnchor = { x: toPt.x, y: toPt.y };
  const { from, to, cp1, cp2 } = bezierPoints(
    fromAnchor,
    fromSide,
    toAnchor,
    toSide,
  );
  const curve =
    `M${from.x},${from.y} C${cp1.x},${cp1.y} ` +
    `${cp2.x},${cp2.y} ${to.x},${to.y}`;
  let path = curve;
  if (fromEnd === "none") {
    path = `M${fromAnchor.x} ${fromAnchor.y} L${from.x} ${from.y} ${path}`;
  }
  if (toEnd === "none") {
    path = `${path} M${to.x} ${to.y} L${toAnchor.x} ${toAnchor.y}`;
  }
  const center = {
    x: cubicPoint(from.x, cp1.x, cp2.x, to.x, 0.5),
    y: cubicPoint(from.y, cp1.y, cp2.y, to.y, 0.5),
  };
  return { fromAnchor, toAnchor, from, to, cp1, cp2, path, center };
}

export function edgeBBox(
  fromBBox: BBox,
  fromSide: Side,
  toBBox: BBox,
  toSide: Side,
): BBox {
  const fromAnchor = sideMidpoint(fromBBox, fromSide);
  const toAnchor = sideMidpoint(toBBox, toSide);
  const { from, to, cp1, cp2 } = bezierPoints(
    fromAnchor,
    fromSide,
    toAnchor,
    toSide,
  );
  let minX = Math.min(fromAnchor.x, toAnchor.x, from.x, to.x);
  let minY = Math.min(fromAnchor.y, toAnchor.y, from.y, to.y);
  let maxX = Math.max(fromAnchor.x, toAnchor.x, from.x, to.x);
  let maxY = Math.max(fromAnchor.y, toAnchor.y, from.y, to.y);
  for (const t of cubicExtrema(from.x, cp1.x, cp2.x, to.x)) {
    const x = cubicPoint(from.x, cp1.x, cp2.x, to.x, t);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  for (const t of cubicExtrema(from.y, cp1.y, cp2.y, to.y)) {
    const y = cubicPoint(from.y, cp1.y, cp2.y, to.y, t);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}
