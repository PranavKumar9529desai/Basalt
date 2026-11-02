import type { Edge, XYPosition } from "@xyflow/react";
import type { CanvasXYNode } from "./mapper";
import type { Side } from "../types";
import {
  CANVAS_ROUTING_CLEARANCE,
  findCanvasRoute,
  type CanvasNodeObstacle,
} from "./route";

const MIN_HANDLE_LENGTH = 70;
const MAX_HANDLE_LENGTH = 150;
const ROUTE_CORNER_RADIUS = 8;


function controlPoint(point: XYPosition, side: Side, length: number): XYPosition {
  switch (side) {
    case "left":
      return { x: point.x - length, y: point.y };
    case "right":
      return { x: point.x + length, y: point.y };
    case "top":
      return { x: point.x, y: point.y - length };
    case "bottom":
      return { x: point.x, y: point.y + length };
  }
}

function controlBoundsIntersectObstacle(
  points: XYPosition[],
  obstacle: CanvasNodeObstacle,
): boolean {
  const left = obstacle.x - CANVAS_ROUTING_CLEARANCE;
  const top = obstacle.y - CANVAS_ROUTING_CLEARANCE;
  const right = obstacle.x + obstacle.width + CANVAS_ROUTING_CLEARANCE;
  const bottom = obstacle.y + obstacle.height + CANVAS_ROUTING_CLEARANCE;
  return !(
    Math.max(...points.map((point) => point.x)) <= left ||
    Math.min(...points.map((point) => point.x)) >= right ||
    Math.max(...points.map((point) => point.y)) <= top ||
    Math.min(...points.map((point) => point.y)) >= bottom
  );
}

function compactRoute(points: XYPosition[]) {
  const compact = points.filter(
    (point, index) =>
      index === 0 ||
      point.x !== points[index - 1]!.x ||
      point.y !== points[index - 1]!.y,
  );
  for (let index = compact.length - 2; index > 0; index--) {
    const before = compact[index - 1]!;
    const point = compact[index]!;
    const after = compact[index + 1]!;
    if (
      (point.x - before.x) * (after.y - point.y) ===
      (point.y - before.y) * (after.x - point.x)
    ) {
      compact.splice(index, 1);
    }
  }
  return compact;
}

function routedPath(
  source: XYPosition,
  sourceControl: XYPosition,
  target: XYPosition,
  targetControl: XYPosition,
  route: XYPosition[],
) {
  const points = compactRoute(route);
  let path = `M${source.x},${source.y} C${sourceControl.x},${sourceControl.y} ${sourceControl.x},${sourceControl.y} ${sourceControl.x},${sourceControl.y}`;

  for (let index = 1; index < points.length - 1; index++) {
    const before = points[index - 1]!;
    const corner = points[index]!;
    const after = points[index + 1]!;
    const incomingLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outgoingLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const incoming = {
      x: (corner.x - before.x) / incomingLength,
      y: (corner.y - before.y) / incomingLength,
    };
    const outgoing = {
      x: (after.x - corner.x) / outgoingLength,
      y: (after.y - corner.y) / outgoingLength,
    };
    const radius = Math.min(
      ROUTE_CORNER_RADIUS,
      incomingLength / 2,
      outgoingLength / 2,
    );
    const entry = {
      x: corner.x - incoming.x * radius,
      y: corner.y - incoming.y * radius,
    };
    const exit = {
      x: corner.x + outgoing.x * radius,
      y: corner.y + outgoing.y * radius,
    };
    path += ` L${entry.x},${entry.y} Q${corner.x},${corner.y} ${exit.x},${exit.y}`;
  }

  path += ` L${targetControl.x},${targetControl.y} C${targetControl.x},${targetControl.y} ${targetControl.x},${targetControl.y} ${target.x},${target.y}`;
  const fullRoute = [source, ...points, target];
  const totalLength = fullRoute.slice(1).reduce(
    (sum, point, index) =>
      sum +
      Math.hypot(
        point.x - fullRoute[index]!.x,
        point.y - fullRoute[index]!.y,
      ),
    0,
  );
  let remaining = totalLength / 2;
  let label = source;
  for (let index = 1; index < fullRoute.length; index++) {
    const start = fullRoute[index - 1]!;
    const end = fullRoute[index]!;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (remaining <= length) {
      const ratio = length === 0 ? 0 : remaining / length;
      label = {
        x: start.x + (end.x - start.x) * ratio,
        y: start.y + (end.y - start.y) * ratio,
      };
      break;
    }
    remaining -= length;
  }
  return { path, labelX: label.x, labelY: label.y };
}

export function resolveCanvasNodeSize(node: CanvasXYNode) {
  const styleWidth =
    typeof node.style?.width === "number"
      ? node.style.width
      : parseInt(String(node.style?.width), 10);
  const styleHeight =
    typeof node.style?.height === "number"
      ? node.style.height
      : parseInt(String(node.style?.height), 10);
  return {
    width:
      node.measured?.width ??
      (Number.isFinite(styleWidth) && styleWidth > 0 ? styleWidth : 250),
    height:
      node.measured?.height ??
      (Number.isFinite(styleHeight) && styleHeight > 0 ? styleHeight : 140),
  };
}

export function withCanvasRoutingObstacles(
  nodes: CanvasXYNode[],
  edges: Edge[],
): Edge[] {
  const obstacles = nodes.map((node) => ({
    id: node.id,
    x: node.position.x,
    y: node.position.y,
    ...resolveCanvasNodeSize(node),
  }));
  return edges.map((edge) => ({
    ...edge,
    data: { ...edge.data, canvasObstacles: obstacles },
  }));
}

function directBezier(
  source: XYPosition,
  sourceControl: XYPosition,
  target: XYPosition,
  targetControl: XYPosition,
) {
  return {
    path: `M${source.x},${source.y} C${sourceControl.x},${sourceControl.y} ${targetControl.x},${targetControl.y} ${target.x},${target.y}`,
    labelX:
      (source.x + 3 * sourceControl.x + 3 * targetControl.x + target.x) / 8,
    labelY:
      (source.y + 3 * sourceControl.y + 3 * targetControl.y + target.y) / 8,
  };
}

interface CanvasEdgeAnchor {
  id: string;
  point: XYPosition;
  side: Side;
}

export function createCanvasBezier(
  source: CanvasEdgeAnchor,
  target: CanvasEdgeAnchor,
  obstacles: CanvasNodeObstacle[] = [],
) {
  const maxHandleLength = Math.min(
    MAX_HANDLE_LENGTH,
    Math.max(
      MIN_HANDLE_LENGTH,
      Math.hypot(
        target.point.x - source.point.x,
        target.point.y - source.point.y,
      ) / 2,
    ),
  );
  const relevantObstacles = obstacles.filter(
    (obstacle) => obstacle.id !== source.id && obstacle.id !== target.id,
  );
  const lengths = [maxHandleLength];
  for (let length = maxHandleLength - 10; length > MIN_HANDLE_LENGTH; length -= 10) {
    lengths.push(length);
  }
  if (lengths[lengths.length - 1] !== MIN_HANDLE_LENGTH) {
    lengths.push(MIN_HANDLE_LENGTH);
  }

  let fallback = directBezier(
    source.point,
    controlPoint(source.point, source.side, MIN_HANDLE_LENGTH),
    target.point,
    controlPoint(target.point, target.side, MIN_HANDLE_LENGTH),
  );
  for (const handleLength of lengths) {
    const sourceControl = controlPoint(source.point, source.side, handleLength);
    const targetControl = controlPoint(target.point, target.side, handleLength);
    const direct = directBezier(
      source.point,
      sourceControl,
      target.point,
      targetControl,
    );
    fallback = direct;
    if (
      !relevantObstacles.some((obstacle) =>
        controlBoundsIntersectObstacle(
          [source.point, sourceControl, targetControl, target.point],
          obstacle,
        ),
      )
    ) {
      return direct;
    }

    const route = findCanvasRoute(sourceControl, targetControl, relevantObstacles);
    if (route) {
      return routedPath(
        source.point,
        sourceControl,
        target.point,
        targetControl,
        route,
      );
    }
  }

  // Overlapping node bounds can enclose even the minimum-length endpoint handles.
  return fallback;
}
