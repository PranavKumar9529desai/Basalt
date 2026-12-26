//! Frozen fixture for the graph parity harness.
//!
//! The fixture is deliberately independent of vault data, settings, and the
//! active theme: fixed nodes/edges/positions, fixed colors, fixed camera, fixed
//! DPR, fixed canvas size. Both renderers draw this same frame, so a diff
//! measures rendering, not data or layout.

import type { GraphTransform } from "@workspace/graph";

export const PARITY_FIXTURE_VERSION = "graph-parity-v1";
export const FIXTURE_WIDTH = 900;
export const FIXTURE_HEIGHT = 600;
/** Renderer backing-store scale. The screenshot captures 2x CSS pixels. */
export const FIXTURE_DPR = 2;
export const FIXTURE_BACKGROUND = "#1e1e1e";
export const FIXTURE_LABEL_COLOR = "#d7d7d7";
/** Obsidian `--graph-line` on a dark theme, normalized for the shader. */
export const FIXTURE_EDGE_RGB: [number, number, number] = Object.freeze([
  0.36, 0.36, 0.36,
]) as [number, number, number];

export type ParityNodeKind =
  | "note"
  | "tag"
  | "attachment"
  | "unresolved"
  | "folder";

export interface ParityNode {
  path: string;
  x: number;
  y: number;
  /** Obsidian's degree weight; `nodeSize` clamps the resulting radius. */
  weight: number;
  kind: ParityNodeKind;
}

export interface ParityEdge {
  source: number;
  target: number;
  /** Folder hierarchy cue (Obsidian has no folder nodes; Basalt does). */
  folder?: boolean;
}

export const PARITY_NODES: readonly ParityNode[] = [
  { path: "Atlas.md", x: 0, y: 0, weight: 99, kind: "note" },
  { path: "Index.md", x: -210, y: -120, weight: 20, kind: "note" },
  { path: "Daily/2026-11-18.md", x: 200, y: -120, weight: 15, kind: "note" },
  { path: "project", x: 0, y: -230, weight: 60, kind: "tag" },
  { path: "project/atlas", x: 130, y: -270, weight: 6, kind: "tag" },
  { path: "Atlas/Methods.md", x: -170, y: 80, weight: 12, kind: "note" },
  { path: "Atlas/Results.md", x: 90, y: 90, weight: 9, kind: "note" },
  { path: "figure-01.png", x: 260, y: 160, weight: 4, kind: "attachment" },
  { path: "Missing note.md", x: -260, y: 170, weight: 3, kind: "unresolved" },
  { path: "Archive", x: 300, y: -210, weight: 8, kind: "folder" },
  { path: "Archive/2025.md", x: 360, y: -270, weight: 2, kind: "note" },
  { path: "Scratch.md", x: -360, y: -230, weight: 1, kind: "note" },
  { path: "Reading list.md", x: 0, y: 230, weight: 7, kind: "note" },
  { path: "idea", x: -150, y: 270, weight: 5, kind: "tag" },
];

export const PARITY_EDGES: readonly ParityEdge[] = [
  { source: 0, target: 1 },
  { source: 0, target: 2 },
  { source: 0, target: 3 },
  { source: 3, target: 4 },
  { source: 0, target: 5 },
  { source: 0, target: 6 },
  { source: 6, target: 7 },
  { source: 1, target: 8 },
  { source: 9, target: 10, folder: true },
  { source: 0, target: 9 },
  { source: 0, target: 11 },
  { source: 0, target: 12 },
  { source: 12, target: 13 },
  { source: 5, target: 6 },
  { source: 1, target: 5 },
  { source: 2, target: 6 },
  { source: 4, target: 13 },
  { source: 1, target: 12 },
];

const COLOR_BY_KIND: Record<ParityNodeKind, string> = Object.freeze({
  note: "#a8a8a8",
  tag: "#3fb950",
  attachment: "#d6b656",
  unresolved: "#666666",
  folder: "#8a8a8a",
});

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

/** Obsidian `getSize`: `clamp(3 * sqrt(weight + 1), 8, 30)`. */
export function nodeSize(weight: number): number {
  return Math.min(30, Math.max(8, 3 * Math.sqrt(weight + 1)));
}

export interface ParityFrame {
  positions: Float32Array;
  sizes: Float32Array;
  colors: Float32Array;
  alphas: Float32Array;
  flags: Float32Array;
  edges: Uint32Array;
  edgeFolders: Float32Array;
  edgeCount: number;
  paths: string[];
  isTag: boolean[];
  kinds: ParityNodeKind[];
}

/** Build the frozen frame. Fresh arrays every call so callers cannot mutate
 *  another render's buffers. */
export function parityFrame(): ParityFrame {
  const count = PARITY_NODES.length;
  const positions = new Float32Array(count * 2);
  const sizes = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const flags = new Float32Array(count);
  const paths: string[] = [];
  const isTag: boolean[] = [];
  const kinds: ParityNodeKind[] = [];

  for (let i = 0; i < count; i++) {
    const node = PARITY_NODES[i];
    positions[i * 2] = node.x;
    positions[i * 2 + 1] = node.y;
    sizes[i] = nodeSize(node.weight);
    const rgb = hexToRgb(COLOR_BY_KIND[node.kind]);
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
    alphas[i] = node.kind === "unresolved" ? 0.5 : 1;
    paths.push(node.path);
    isTag.push(node.kind === "tag");
    kinds.push(node.kind);
  }

  const edges = new Uint32Array(PARITY_EDGES.length * 2);
  const edgeFolders = new Float32Array(PARITY_EDGES.length);
  for (let i = 0; i < PARITY_EDGES.length; i++) {
    const edge = PARITY_EDGES[i];
    edges[i * 2] = edge.source;
    edges[i * 2 + 1] = edge.target;
    edgeFolders[i] = edge.folder ? 1 : 0;
  }

  return {
    positions,
    sizes,
    colors,
    alphas,
    flags,
    edges,
    edgeFolders,
    edgeCount: PARITY_EDGES.length,
    paths,
    isTag,
    kinds,
  };
}

/** Fixed camera: fit the world bounds with a constant margin, independent of
 *  the window or the display's DPR. */
export function parityView(
  width = FIXTURE_WIDTH,
  height = FIXTURE_HEIGHT,
): GraphTransform {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of PARITY_NODES) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x);
    maxY = Math.max(maxY, node.y);
  }
  const margin = 70;
  const scale = Math.min(
    (width - margin * 2) / Math.max(1, maxX - minX),
    (height - margin * 2) / Math.max(1, maxY - minY),
  );
  return {
    scale,
    ox: width / 2 - ((minX + maxX) / 2) * scale,
    oy: height / 2 - ((minY + maxY) / 2) * scale,
  };
}
