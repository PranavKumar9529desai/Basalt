import { basename } from "@workspace/ui";
import { LABEL_CAP } from "./geometry";
const LABEL_CULL_MARGIN_X = 120;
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
  scale: number;
  textFadeMult?: number;
  nodeSizeMult?: number;
  sizes?: Float32Array;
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
  if (scale < 0.65 && !hoverMode) return;
  if (count === 0) return;

  ctx.fillStyle = labelColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const mult = opts.nodeSizeMult ?? 1;
  const pscale = 1.0 / Math.sqrt(Math.max(scale, 0.0001));
  const candidates: Array<{
    x: number;
    y: number;
    fontSize: number;
    isHovered: boolean;
    text: string;
  }> = [];
  const addCandidate = (i: number) => {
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
    const isHovered = i === hoverIndex;
    const baseRadius = opts.sizes ? opts.sizes[i] ?? 8 : 8;
    const screenRadius = Math.min(32, Math.max(2.5, baseRadius * pscale * mult));
    const hoverDrop = isHovered ? 15 : 0;
    const hoverFontScale = isHovered && scale < 1 ? Math.min(2.5, 1 / scale) : 1;
    const fontSize = Math.round(Math.min(16, Math.max(11, 11 + baseRadius / 4)) * hoverFontScale);
    candidates.push({
      x: px,
      y: py + screenRadius + 5 + hoverDrop,
      fontSize,
      isHovered,
      text: isTag[full] ? `#${paths[full] ?? ""}` : basename(paths[full] ?? ""),
    });
  };
  if (hoverMode) {
    addCandidate(hoverIndex);
    for (const neighbor of neighbors ?? []) {
      if (candidates.length >= LABEL_CAP) break;
      addCandidate(neighbor);
    }
  } else {
    if (count >= LABEL_CAP) return;
    for (let i = 0; i < count; i++) addCandidate(i);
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
    if (!candidate.isHovered && overlaps(left - 3, top - 2, right + 3, bottom + 2)) {
      continue;
    }
    reserve(left - 3, top - 2, right + 3, bottom + 2);
    ctx.globalAlpha = candidate.isHovered ? 1 : octaveAlpha;
    ctx.fillText(candidate.text, candidate.x, candidate.y);
    drawn++;
  }
  ctx.globalAlpha = 1;
}
