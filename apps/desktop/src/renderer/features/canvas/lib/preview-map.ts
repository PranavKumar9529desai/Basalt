import { basename } from "@workspace/utils";
import { createCanvasBezier } from "./bezier";
import { resolveCanvasColor } from "./colors";
import type { CanvasDocument, CanvasNode, Side } from "../types";

/** Handle diameter in `nodes/CardHandles.tsx` (`w-3.5`). */
const CANVAS_HANDLE_SIZE_PX = 14;

/** Half a handle: React Flow anchors edges at the handle's outer edge. */
export const CANVAS_EDGE_ANCHOR_OFFSET = CANVAS_HANDLE_SIZE_PX / 2;

/** Card label size in document units (matches the leaf's `sat-type-compact`). */
const LABEL_FONT_SIZE = 12;
/** Labels below this on-screen size are noise, so they are dropped. */
const MIN_LABEL_SCREEN_PX = 8;
/** Rough advance width of one character, in em, for truncation only. */
const LABEL_CHAR_EM = 0.55;
const LABEL_INSET = 6;
const NODE_RADIUS = 6;
const GROUP_FILL_OPACITY = 0.1;

const SURFACE_1 = "var(--sat-surface-1, #1b1b1f)";
const BORDER = "var(--sat-layout-border, #3a3a44)";
const TEXT_PRIMARY = "var(--sat-text-primary, #e6e6ea)";
const ACCENT = "var(--sat-accent-fill, #7c6cf0)";

interface PreviewRect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  dash?: string;
}

interface PreviewPath {
  key: string;
  d: string;
  stroke: string;
  /** Document units that paint as 2 screen px, like the leaf's edge. */
  strokeWidth: number;
  /** Arrow marker id, or `null` when the edge draws no arrowhead. */
  markerId: string | null;
}

interface PreviewLabel {
  key: string;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  fill: string;
}

interface PreviewMarker {
  id: string;
  color: string;
}

export interface CanvasPreviewMap {
  viewBox: { x: number; y: number; width: number; height: number };
  /** Document units → screen px for the given target box. */
  scale: number;
  rects: PreviewRect[];
  paths: PreviewPath[];
  labels: PreviewLabel[];
  markers: PreviewMarker[];
  focusRect: PreviewRect | null;
  cards: number;
  connections: number;
}

export interface CanvasPreviewMapOptions {
  /** Target box in screen px (the pane's measured content box). */
  width: number;
  height: number;
  /** Card to ring — the entity a search hit or selection points at. */
  focusId?: string | null;
}

/** 2dp keeps golden tests stable without visible rounding at fit scales. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function nodeWidth(node: CanvasNode): number {
  return Math.max(1, node.width);
}

function nodeHeight(node: CanvasNode): number {
  return Math.max(1, node.height);
}

function anchor(node: CanvasNode, side: Side): { x: number; y: number } {
  const o = CANVAS_EDGE_ANCHOR_OFFSET;
  const w = nodeWidth(node);
  const h = nodeHeight(node);
  switch (side) {
    case "left":
      return { x: node.x - o, y: node.y + h / 2 };
    case "right":
      return { x: node.x + w + o, y: node.y + h / 2 };
    case "top":
      return { x: node.x + w / 2, y: node.y - o };
    case "bottom":
      return { x: node.x + w / 2, y: node.y + h + o };
  }
}

function firstLine(text: string, maxChars: number): string {
  const line = text.split("\n")[0]?.trim() ?? "";
  if (line.length <= maxChars) return line;
  return `${line.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/** Display label for a card, shared by the map, the pills and the chips. */
export function canvasNodeLabel(node: CanvasNode, maxChars?: number): string {
  const label =
    node.type === "text"
      ? node.text.trim()
      : node.type === "file"
        ? basename(node.file) || node.file
        : node.type === "link"
          ? node.url
          : (node.label ?? "");
  if (maxChars === undefined || label.length <= maxChars) return label;
  return `${label.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Extracts `(x, y)` pairs from `createCanvasBezier` SVG path commands (`M`/`L`/`Q`/`C`). */
const PATH_COORD_RE = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;

function expandBoundsFromPath(
  d: string,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): void {
  PATH_COORD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PATH_COORD_RE.exec(d)) !== null) {
    const x = Number.parseFloat(match[1]!);
    const y = Number.parseFloat(match[2]!);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < bounds.minX) bounds.minX = x;
      if (y < bounds.minY) bounds.minY = y;
      if (x > bounds.maxX) bounds.maxX = x;
      if (y > bounds.maxY) bounds.maxY = y;
    }
  }
}

/**
 * Build the reduced-geometry projection for a canvas document.
 *
 * Returns `null` for empty documents — callers render their own empty state.
 */
export function buildCanvasPreviewMap(
  doc: CanvasDocument | null | undefined,
  options: CanvasPreviewMapOptions,
): CanvasPreviewMap | null {
  const nodes = doc?.nodes ?? [];
  if (nodes.length === 0) return null;

  const obstacles = nodes.map((node) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    width: nodeWidth(node),
    height: nodeHeight(node),
  }));

  const rawEdges = (doc?.edges ?? []).flatMap((edge) => {
    const from = nodes.find((n) => n.id === edge.fromNode);
    const to = nodes.find((n) => n.id === edge.toNode);
    if (!from || !to) return [];
    const fromSide = edge.fromSide ?? "right";
    const toSide = edge.toSide ?? "left";
    // Parity with the leaf: `CanvasEdgeInner` falls back to the accent token
    // (its `defaultEdgeOptions` stroke) when an edge carries no colour.
    const stroke = resolveCanvasColor(edge.color, ACCENT);
    // Parity with `mapper.ts`: an arrow only when `toEnd` is (default) "arrow".
    const wantsArrow = (edge.toEnd ?? "arrow") === "arrow";
    const { path } = createCanvasBezier(
      { id: from.id, point: anchor(from, fromSide), side: fromSide },
      { id: to.id, point: anchor(to, toSide), side: toSide },
      obstacles,
    );
    return [{ key: edge.id, d: path, stroke, wantsArrow }];
  });

  const bounds = {
    minX: Math.min(...nodes.map((n) => n.x)),
    minY: Math.min(...nodes.map((n) => n.y)),
    maxX: Math.max(...nodes.map((n) => n.x + nodeWidth(n))),
    maxY: Math.max(...nodes.map((n) => n.y + nodeHeight(n))),
  };
  for (const edge of rawEdges) {
    expandBoundsFromPath(edge.d, bounds);
  }

  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const pad = Math.max(width, height) * 0.02;

  const viewBox = {
    x: round(bounds.minX - pad),
    y: round(bounds.minY - pad),
    width: round(width + pad * 2),
    height: round(height + pad * 2),
  };
  const scale = Math.min(
    options.width / viewBox.width,
    options.height / viewBox.height,
  );

  /** Document units that render as `px` screen pixels. */
  const units = (px: number) => round(px / scale);

  const markers: PreviewMarker[] = [];
  const markerFor = (color: string): string => {
    const existing = markers.find((m) => m.color === color);
    if (existing) return existing.id;
    const id = `canvas-arrow-${markers.length}`;
    markers.push({ id, color });
    return id;
  };

  // Groups sit behind cards in the leaf (`zIndex: -1`), so they are emitted first.
  const ordered = [
    ...nodes.filter((n) => n.type === "group"),
    ...nodes.filter((n) => n.type !== "group"),
  ];

  const rects: PreviewRect[] = ordered.map((node) => {
    const isGroup = node.type === "group";
    const color = node.color ? resolveCanvasColor(node.color, BORDER) : null;
    return {
      key: node.id,
      x: round(node.x),
      y: round(node.y),
      width: round(nodeWidth(node)),
      height: round(nodeHeight(node)),
      rx: isGroup ? NODE_RADIUS * 2 : NODE_RADIUS,
      // Parity with the node components: cards are always surface-1 with the
      // colour on a 2px border; groups are a tinted 1px container.
      fill: isGroup ? (color ?? ACCENT) : SURFACE_1,
      fillOpacity: isGroup ? GROUP_FILL_OPACITY : 1,
      stroke: color ?? BORDER,
      strokeWidth: units(isGroup ? 1 : 2),
      ...(isGroup ? { dash: `${units(6)} ${units(4)}` } : {}),
    };
  });

  const paths: PreviewPath[] = rawEdges.map((edge) => ({
    key: edge.key,
    d: edge.d,
    stroke: edge.stroke,
    strokeWidth: units(2),
    markerId: edge.wantsArrow ? markerFor(edge.stroke) : null,
  }));

  const focused = options.focusId
    ? nodes.find((n) => n.id === options.focusId)
    : undefined;

  // Labels are emitted only where they can be read; the focused card always
  // keeps one label so the pane can connect the ring to the inspector below.
  const labels: PreviewLabel[] = [];
  for (const node of ordered) {
    const text = canvasNodeLabel(node);
    if (!text) continue;
    const screenFont = LABEL_FONT_SIZE * scale;
    if (screenFont < MIN_LABEL_SCREEN_PX && focused?.id !== node.id) continue;
    const usable = nodeWidth(node) - LABEL_INSET * 2;
    const maxChars = Math.floor(usable / (LABEL_FONT_SIZE * LABEL_CHAR_EM));
    if (maxChars < 3) continue;
    labels.push({
      key: node.id,
      x: round(node.x + LABEL_INSET),
      y: round(node.y + LABEL_INSET + LABEL_FONT_SIZE),
      text: firstLine(text, maxChars),
      fontSize: LABEL_FONT_SIZE,
      fill: TEXT_PRIMARY,
    });
  }

  const focusRect: PreviewRect | null = focused
    ? {
        key: `${focused.id}-focus`,
        x: round(focused.x - units(3)),
        y: round(focused.y - units(3)),
        width: round(nodeWidth(focused) + units(6)),
        height: round(nodeHeight(focused) + units(6)),
        rx: round(NODE_RADIUS + units(3)),
        fill: "none",
        fillOpacity: 0,
        stroke: ACCENT,
        strokeWidth: units(2),
      }
    : null;

  return {
    viewBox,
    scale,
    rects,
    paths,
    labels,
    markers,
    focusRect,
    cards: nodes.filter((n) => n.type !== "group").length,
    connections: (doc?.edges ?? []).length,
  };
}
