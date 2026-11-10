import { basename } from "@workspace/ui";
import { LABEL_CAP, LABEL_MIN_SCALE } from "./geometry";
const LABEL_CULL_MARGIN_X = 120;
/** Hover labels are capped to the focused node plus its nearest neighbours: a
 *  tag hub has hundreds, and naming them all turns the picture into text. */
const HOVER_LABEL_CAP = 24;
const LABEL_CULL_MARGIN_Y = 20;

export interface OverlayLabelsOptions {
  canvasW: number;
  canvasH: number;
  /** Per-node [x, y] world positions of the active subset. */
  positions: Float32Array;
  count: number;
  /** Subset index → full-graph index mapping. */
  map: number[];
  /** Active (hovered) subset index, or -1. */
  hoverIndex: number;
  /** Full-graph indices of the hovered node's neighbors (subset-relative). */
  neighbors: number[] | null;
  project: (wx: number, wy: number) => [number, number];
  isTag: boolean[];
  paths: string[];
  labelColor: string;
  /** Canvas background; drawn as a halo behind each label so text over a dense
   *  link field stays legible (Obsidian's labels sit on a similar backdrop). */
  haloColor?: string;
  scale: number;
  textFadeMult?: number;
  nodeSizeMult?: number;
  sizes?: Float32Array;
  unproject?: (sx: number, sy: number) => [number, number];
  spatialGrid?: {
    count: number;
    queryBounds: (minWx: number, minWy: number, maxWx: number, maxWy: number) => number[];
  };
}

/** Draw the label overlay onto the transparent 2D canvas above the WebGL
 * view. The focused node's neighborhood is always labeled (Obsidian
 * behavior); outside hover, labels appear once the user zooms in.
 * `LABEL_CAP` stays as a hard safety bound either way. */
export function drawOverlayLabels(
  ctx: CanvasRenderingContext2D,
  opts: OverlayLabelsOptions,
): void {
  const {
    canvasW,
    canvasH,
    haloColor,
    positions,
    count,
    map,
    hoverIndex,
    neighbors,
    project,
    isTag,
    paths,
    labelColor,
    scale,
  } = opts;

  ctx.clearRect(0, 0, canvasW, canvasH);
  const hoverMode = hoverIndex >= 0;
  const fadeOffset = opts.textFadeMult ?? 0;
  const octaveAlpha = Math.max(
    0,
    Math.min(1, Math.log2(scale) + 1.0 - fadeOffset),
  );
  if (octaveAlpha <= 0.05 && !hoverMode) return;
  if (scale < LABEL_MIN_SCALE && !hoverMode) return;
  if (count === 0) return;

  ctx.fillStyle = labelColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const mult = opts.nodeSizeMult ?? 1;
  const candidates: Array<{
    x: number;
    y: number;
    fontSize: number;
    focused: boolean;
    text: string;
  }> = [];
  // Obsidian's label law (graph-view.js:160-172 + entry.js:147515): the font is
  // `14 + size/4` at 100% zoom and scales with `sqrt(scale)` (the Text is
  // counter-scaled by `1/sqrt(scale)` in world space); the baseline sits
  // `(size + 5) * sqrt(scale)` below the node; and the focused label is pinned
  // to screen size when zoomed out, so hovering never makes it unreadable.
  const zoom = Math.sqrt(Math.max(scale, 0.001));
  const addCandidate = (i: number, focused = false) => {
    if (i < 0 || i >= count || i * 2 + 1 >= positions.length) return;
    const full = map[i];
    const [px, py] = project(positions[i * 2], positions[i * 2 + 1]);
    if (
      px < -LABEL_CULL_MARGIN_X ||
      px > canvasW + LABEL_CULL_MARGIN_X ||
      py < -LABEL_CULL_MARGIN_Y ||
      py > canvasH + LABEL_CULL_MARGIN_Y
    ) {
      return;
    }
    // Obsidian folds the node-size multiplier into `getSize()`, so it feeds
    // both the glyph and the label metrics.
    const size = (opts.sizes ? opts.sizes[i] ?? 8 : 8) * mult;
    const pinned = focused && scale < 1;
    const fontSize = (14 + size / 4) * (pinned ? 1 : zoom);
    candidates.push({
      x: px,
      y: py + (size + 5) * zoom + (focused ? 15 : 0),
      fontSize,
      focused,
      text: isTag[full] ? `#${paths[full] ?? ""}` : basename(paths[full] ?? ""),
    });
  };
  if (hoverMode) {
    addCandidate(hoverIndex, true);
    for (const neighbor of neighbors ?? []) {
      if (candidates.length > HOVER_LABEL_CAP) break;
      addCandidate(neighbor);
    }
  } else if (opts.spatialGrid && opts.spatialGrid.count > 0 && opts.unproject) {
    const [minWx, minWy] = opts.unproject(-LABEL_CULL_MARGIN_X, -LABEL_CULL_MARGIN_Y);
    const [maxWx, maxWy] = opts.unproject(canvasW + LABEL_CULL_MARGIN_X, canvasH + LABEL_CULL_MARGIN_Y);
    const visibleIndices = opts.spatialGrid.queryBounds(
      Math.min(minWx, maxWx),
      Math.min(minWy, maxWy),
      Math.max(minWx, maxWx),
      Math.max(minWy, maxWy),
    );
    visibleIndices.sort((a, b) => a - b);
    for (let k = 0; k < visibleIndices.length; k++) {
      if (candidates.length >= LABEL_CAP) break;
      addCandidate(visibleIndices[k]);
    }
  } else {
    for (let i = 0; i < count; i++) {
      if (candidates.length >= LABEL_CAP) break;
      addCandidate(i);
    }
  }
  // Prioritize the hovered node, then keep a sparse, stable set of labels.
  // Obsidian does not paint every filename into a dense graph.
  const cellSize = 64;
  const occupied = new Map<string, Array<[number, number, number, number]>>();
  const overlaps = (
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): boolean => {
    const minCellX = Math.floor(left / cellSize);
    const maxCellX = Math.floor(right / cellSize);
    const minCellY = Math.floor(top / cellSize);
    const maxCellY = Math.floor(bottom / cellSize);
    for (let cy = minCellY; cy <= maxCellY; cy++) {
      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const cell = occupied.get(`${cx}:${cy}`);
        if (!cell) continue;
        for (const [l, t, r, b] of cell) {
          if (left < r && right > l && top < b && bottom > t) return true;
        }
      }
    }
    return false;
  };
  const reserve = (
    left: number,
    top: number,
    right: number,
    bottom: number,
  ) => {
    const minCellX = Math.floor(left / cellSize);
    const maxCellX = Math.floor(right / cellSize);
    const minCellY = Math.floor(top / cellSize);
    const maxCellY = Math.floor(bottom / cellSize);
    for (let cy = minCellY; cy <= maxCellY; cy++) {
      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const key = `${cx}:${cy}`;
        const cell = occupied.get(key);
        if (cell) cell.push([left, top, right, bottom]);
        else occupied.set(key, [[left, top, right, bottom]]);
      }
    }
  };

  let drawn = 0;
  for (const candidate of candidates) {
    ctx.font = `${candidate.fontSize}px ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Inter", sans-serif`;
    const width = ctx.measureText(candidate.text).width;
    const left = candidate.x - width / 2;
    const top = candidate.y;
    const right = candidate.x + width / 2;
    const bottom = candidate.y + candidate.fontSize + 2;
    // Only the focused label is exempt: it is drawn first, reserves its box, and
    // neighbours flow around it. Exempting the whole hover set was a regression
    // — it drew every neighbour at once, colliding.
    if (
      !candidate.focused &&
      overlaps(left - 3, top - 2, right + 3, bottom + 2)
    ) {
      continue;
    }
    reserve(left - 3, top - 2, right + 3, bottom + 2);
    ctx.globalAlpha = candidate.focused ? 1 : octaveAlpha;
    if (haloColor) {
      ctx.strokeStyle = haloColor;
      ctx.lineWidth = Math.max(2, candidate.fontSize / 6);
      ctx.lineJoin = "round";
      ctx.strokeText(candidate.text, candidate.x, candidate.y);
    }
    ctx.fillText(candidate.text, candidate.x, candidate.y);
    drawn++;
  }
  ctx.globalAlpha = 1;
}
