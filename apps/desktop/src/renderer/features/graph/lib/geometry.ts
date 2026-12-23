// Camera/viewBox math for the graph canvas (ADR-043 §3 graph split). Pure
// functions over the `ViewTransform` object the engine keeps in `viewRef` —
// fit/center/zoom mutate it in place so the sibling `placed` flag survives.
import type { ViewTransform } from "../types";

export const MIN_SCALE = 1 / 128;
export const MAX_SCALE = 8;
export const LABEL_MIN_SCALE = 0.5; // Obsidian's textAlpha starts at this zoom octave
export const LABEL_CAP = 1500; // skip labels above this many visible nodes
const CENTER_SCALE = 2.2; // zoom level used when flying to a node
export const ARROW_EDGE_CAP = 20000; // skip per-frame arrowheads past this many edges
export const ARROW_SCALE_DELTA_THRESHOLD = 0.15; // minimum log2 scale delta to rebuild arrowheads

/** Test if a camera transform matches the uninitialized default (scale 1, offset 0, 0). */
export function isDefaultCamera(camera: ViewTransform): boolean {
  return (
    Math.abs(camera.scale - 1) < 1e-4 &&
    Math.abs(camera.ox) < 1e-2 &&
    Math.abs(camera.oy) < 1e-2
  );
}

/** World units -> screen CSS px. */
export function toScreen(
  wx: number,
  wy: number,
  view: ViewTransform,
): [number, number] {
  return [wx * view.scale + view.ox, wy * view.scale + view.oy];
}

/** Screen CSS px -> world units. */
export function toWorld(
  sx: number,
  sy: number,
  view: ViewTransform,
): [number, number] {
  return [(sx - view.ox) / view.scale, (sy - view.oy) / view.scale];
}

// Build a triangle (3 verts) at the target end of each edge for arrowheads.
// `r`/`w` are the tip offset and half-width in world units (so they shrink
// with zoom, staying proportional to the constant-size node glyph).
// `reveal` drops edges the timelapse mask still hides; revealed arrows pack
// from the front and the tail is zeroed (degenerate triangles draw nothing).
export function buildArrows(
  positions: Float32Array,
  edges: Uint32Array,
  edgeCount: number,
  scale: number,
  out: Float32Array,
  sizes?: Float32Array,
  nodeSizeMult = 1,
  reveal?: Float32Array | null,
): Float32Array {
  const n = Math.min(edgeCount, ARROW_EDGE_CAP);
  let o = 0;
  for (let e = 0; e < n * 2; e += 2) {
    const u = edges[e];
    const v = edges[e + 1];
    if (reveal) {
      const ru = reveal[u] ?? 1;
      const rv = reveal[v] ?? 1;
      if (Math.min(ru, rv) < 0.001) continue;
    }
    const ux = positions[u * 2];
    const uy = positions[u * 2 + 1];
    const vx = positions[v * 2];
    const vy = positions[v * 2 + 1];
    let dx = vx - ux;
    let dy = vy - uy;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const px = -dy;
    const py = dx;
    // `sizes` is the node radius (Obsidian getSize); the tip offset is that
    // radius in screen px, not half of it.
    const targetRadius = sizes && v < sizes.length ? sizes[v] : 8;
    const screenR = Math.max(
      2.5,
      targetRadius * Math.sqrt(Math.max(scale, 0.0001)) * nodeSizeMult,
    );
    const r = (screenR + 1) / scale;
    const w = Math.max(1.5, 3.5 / scale);
    const tx = vx - dx * r;
    const ty = vy - dy * r;
    const lx = tx - dx * (w * 1.6) + px * w;
    const ly = ty - dy * (w * 1.6) + py * w;
    const rx = tx - dx * (w * 1.6) - px * w;
    const ry = ty - dy * (w * 1.6) - py * w;
    out[o++] = tx;
    out[o++] = ty;
    out[o++] = lx;
    out[o++] = ly;
    out[o++] = rx;
    out[o++] = ry;
  }
  out.fill(0, o);
  return out;
}

/** Zoom a graph opens at, matching Obsidian (`renderer.scale = 1`). Fitting a
 *  25k vault instead puts every node at 1-3 px and the whole graph reads as a
 *  haze; Obsidian's first frame is a readable window into the layout, and "Fit"
 *  is the action that backs out. */
const OPEN_SCALE = 1;

/** Obsidian's opening camera: unit scale with the layout centre on screen. */
export function openView(
  view: ViewTransform,
  width: number,
  height: number,
): void {
  view.scale = OPEN_SCALE;
  view.ox = width / 2;
  view.oy = height / 2;
}

/** Fit `count` positions into width×height with 40px padding, clamped. */
export function fitView(
  view: ViewTransform,
  positions: Float32Array,
  count: number,
  width: number,
  height: number,
): void {
  if (!positions || positions.length < count * 2 || count === 0) return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 2];
    const y = positions[i * 2 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return;
  }
  const pad = 40;
  const bw = Math.max(1e-6, maxX - minX);
  const bh = Math.max(1e-6, maxY - minY);
  const s = Math.min((width - pad * 2) / bw, (height - pad * 2) / bh);
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
  const ox = width / 2 - ((minX + maxX) / 2) * scale;
  const oy = height / 2 - ((minY + maxY) / 2) * scale;
  if (Number.isFinite(scale) && Number.isFinite(ox) && Number.isFinite(oy)) {
    view.scale = scale;
    view.ox = ox;
    view.oy = oy;
  }
}

/** Fit the 95% core ([p2.5, p97.5]) bounds, or exact min/max for count < 20. */
export function fitCoreView(
  view: ViewTransform,
  positions: Float32Array,
  count: number,
  width: number,
  height: number,
  maxScale = 1.0,
): void {
  if (!positions || positions.length < count * 2 || count === 0) return;
  const cap = Math.min(MAX_SCALE, maxScale);
  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;
  if (count < 20) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  } else {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i++) {
      const x = positions[i * 2];
      const y = positions[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      xs.push(x);
      ys.push(y);
    }
    if (xs.length === 0) return;
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    const lo = Math.floor((xs.length - 1) * 0.025);
    const hi = Math.ceil((xs.length - 1) * 0.975);
    minX = xs[lo];
    maxX = xs[hi];
    minY = ys[lo];
    maxY = ys[hi];
  }
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxY)
  ) {
    return;
  }
  const pad = 40;
  const bw = Math.max(1e-6, maxX - minX);
  const bh = Math.max(1e-6, maxY - minY);
  const s = Math.min((width - pad * 2) / bw, (height - pad * 2) / bh);
  const scale = Math.max(MIN_SCALE, Math.min(cap, s));
  const ox = width / 2 - ((minX + maxX) / 2) * scale;
  const oy = height / 2 - ((minY + maxY) / 2) * scale;
  if (Number.isFinite(scale) && Number.isFinite(ox) && Number.isFinite(oy)) {
    view.scale = scale;
    view.ox = ox;
    view.oy = oy;
  }
}

/** Snap the camera to center a world point at a readable scale. */
export function centerView(
  view: ViewTransform,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const s = Math.max(view.scale, CENTER_SCALE);
  view.scale = s;
  view.ox = width / 2 - x * s;
  view.oy = height / 2 - y * s;
}

