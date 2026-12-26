import { basenameWithoutMd } from "@workspace/ui";
import type { LabelMotion } from "../types";

/** Obsidian's `PIXI.TextStyle` font stack (`entry.js:147521`). */
const FONT_STACK =
  'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, "Inter", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Microsoft YaHei Light", sans-serif';

/** Obsidian wraps labels at 300 style px (`wordWrapWidth`). */
const LABEL_WRAP_PX = 300;
/** `t$(current, target, 0.85)` keeps 85% of the gap: 15% per 60 Hz frame. */
const EASE_STEP = 0.1;
/** Obsidian's unrelated-node fade floor (`e$`). */
const HOVER_FADE = 0.2;
/** Focused-label screen offset (`moveText` target). */
const FOCUS_MOVE_PX = 15;
const CULL_MARGIN_TOP = 220;
const CULL_MARGIN_BOTTOM = 20;
const MAX_METRIC_CACHE = 20000;

const OCCUPANCY_CELL = 32;
const LABEL_PAD_X = 4;
const LABEL_PAD_Y = 2;
const OVERVIEW_LANDMARK_CAP = 48;
const MAX_TESTED_CANDIDATES = 600;

export const LABEL_MAX_DRAW_PER_FRAME = 2000;
export const LABEL_MAX_WRAP_PER_FRAME = 256;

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
  /** Subset indices of the hovered node's neighbours, for fade grouping. */
  neighbors: readonly number[] | null;
  /** Per-full-index fade/move state, eased across frames like Obsidian's Text. */
  motions: Map<number, LabelMotion>;
  /** Legacy wrap cache parameter (unused by quantized metric cache). */
  wrapCache?: Map<string, string[]>;
  project: (wx: number, wy: number) => [number, number];
  isTag: boolean[];
  paths: string[];
  labelColor: string;
  labelAlpha?: number;
  scale: number;
  /** Per-full-node timelapse reveal alpha; hidden labels stay hidden. */
  reveal?: Float32Array | null;
  textFadeMult?: number;
  nodeSizeMult?: number;
  sizes?: Float32Array;
  unproject?: (sx: number, sy: number) => [number, number];
  /** Per-frame label budget overrides (tests); defaults are the module caps. */
  maxLabelsPerFrame?: number;
  maxWrapsPerFrame?: number;
  spatialGrid?: {
    count: number;
    queryBounds: (minWx: number, minWy: number, maxWx: number, maxWy: number) => number[];
  };
  /** Per-node landmark priority scores (higher wins collision placement). */
  landmarkScores?: Float32Array;
  /** Pre-sorted node indices descending by landmarkScore (eliminates per-frame sort). */
  landmarkOrder?: Uint32Array;
  /** True while the user is actively zooming, panning, or camera-easing. */
  interacting?: boolean;
  /** Show top hub/tag labels even when zoomed out. */
  overviewLandmarks?: boolean;
  /** Stroke a background halo behind labels for legibility over edges. */
  labelHalo?: boolean;
  /** CSS color used for the label halo stroke. */
  haloColor?: string;
}

export interface LabelPainter {
  paint(opts: OverlayLabelsOptions): boolean;
  reset(): void;
}

interface LabelMetric {
  lines: string[];
  width: number;
  height: number;
}

interface LabelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Obsidian's zoom-octave text fade (`setScale` -> `textAlpha`). */
export function labelTextAlpha(scale: number, fadeMult = 0): number {
  return Math.max(
    0,
    Math.min(1, Math.log2(Math.max(scale, 0.0001)) + 1.0 - fadeMult),
  );
}

/**
 * Obsidian's `Vl(id)`: basename, and a final `.md` is stripped. Attachments and
 * canvas files keep their extension; tags get their `#` back (the snapshot
 * stores the tag without it).
 */
export function labelText(path: string, isTag: boolean): string {
  return isTag ? `#${path}` : basenameWithoutMd(path);
}

/** Greedy word wrap; an unbreakable token is split at the width boundary. */
export function wrapLabel(
  measure: (text: string) => number,
  text: string,
  maxWidth: number,
): string[] {
  if (measure(text) <= maxWidth) return [text];
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line.length > 0) {
      lines.push(line);
      line = "";
    }
    if (measure(word) <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const char of word) {
      const next = chunk + char;
      if (measure(next) > maxWidth && chunk.length > 0) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk = next;
      }
    }
    line = chunk;
  }
  if (line.length > 0) lines.push(line);
  return lines.length > 0 ? lines : [text];
}

class OccupancyGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly buckets: Map<number, LabelRect[]> = new Map();

  constructor(width: number, height: number) {
    this.cols = Math.max(1, Math.ceil(width / OCCUPANCY_CELL));
    this.rows = Math.max(1, Math.ceil(height / OCCUPANCY_CELL));
  }

  private range(rect: LabelRect): [number, number, number, number] {
    const c0 = Math.max(0, Math.min(this.cols - 1, Math.floor(rect.x0 / OCCUPANCY_CELL)));
    const c1 = Math.max(0, Math.min(this.cols - 1, Math.floor(rect.x1 / OCCUPANCY_CELL)));
    const r0 = Math.max(0, Math.min(this.rows - 1, Math.floor(rect.y0 / OCCUPANCY_CELL)));
    const r1 = Math.max(0, Math.min(this.rows - 1, Math.floor(rect.y1 / OCCUPANCY_CELL)));
    return [c0, c1, r0, r1];
  }

  collides(rect: LabelRect): boolean {
    const [c0, c1, r0, r1] = this.range(rect);
    for (let r = r0; r <= r1; r++) {
      const rowOff = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const list = this.buckets.get(rowOff + c);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          if (
            rect.x0 < o.x1 &&
            rect.x1 > o.x0 &&
            rect.y0 < o.y1 &&
            rect.y1 > o.y0
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  insert(rect: LabelRect): void {
    const [c0, c1, r0, r1] = this.range(rect);
    for (let r = r0; r <= r1; r++) {
      const rowOff = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const key = rowOff + c;
        let list = this.buckets.get(key);
        if (!list) {
          list = [];
          this.buckets.set(key, list);
        }
        list.push(rect);
      }
    }
  }
}

export class Canvas2dLabelPainter implements LabelPainter {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly metricCache = new Map<string, LabelMetric>();
  private wasEmpty = true;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  reset(): void {
    this.metricCache.clear();
    this.wasEmpty = true;
  }

  paint(opts: OverlayLabelsOptions): boolean {
    const ctx = this.ctx;
    const {
      canvasW,
      canvasH,
      positions,
      count,
      map,
      hoverIndex,
      neighbors,
      motions,
      project,
      isTag,
      paths,
      labelColor,
      scale,
      landmarkScores,
      landmarkOrder,
      overviewLandmarks = false,
      labelHalo = true,
      haloColor = "#101514",
    } = opts;

    if (count === 0) {
      if (!this.wasEmpty) {
        ctx.clearRect(0, 0, canvasW, canvasH);
        this.wasEmpty = true;
      }
      return false;
    }

    const textAlpha = labelTextAlpha(scale, opts.textFadeMult ?? 0);
    if (!overviewLandmarks && textAlpha <= 0.001 && hoverIndex < 0) {
      if (!this.wasEmpty) {
        ctx.clearRect(0, 0, canvasW, canvasH);
        this.wasEmpty = true;
      }
      return false;
    }

    ctx.clearRect(0, 0, canvasW, canvasH);
    this.wasEmpty = false;

    const hoverMode = hoverIndex >= 0;
    const neighborSet = hoverMode && neighbors ? new Set(neighbors) : null;
    const zoom = Math.sqrt(Math.max(scale, 0.001));
    const mult = opts.nodeSizeMult ?? 1;

    const hasPreSorted =
      landmarkOrder !== undefined && landmarkOrder.length === count;
    let visible: number[];

    const collectFromOrder = (
      bMinX: number | null,
      bMinY: number | null,
      bMaxX: number | null,
      bMaxY: number | null,
    ): number[] => {
      const out: number[] = [];
      const order = landmarkOrder!;
      for (let k = 0; k < order.length && out.length < MAX_TESTED_CANDIDATES; k++) {
        const idx = order[k];
        if (bMinX !== null && bMinY !== null && bMaxX !== null && bMaxY !== null) {
          const wx = positions[idx * 2];
          const wy = positions[idx * 2 + 1];
          if (wx < bMinX || wx > bMaxX || wy < bMinY || wy > bMaxY) continue;
        }
        out.push(idx);
      }
      return out;
    };

    if (opts.spatialGrid && opts.spatialGrid.count > 0 && opts.unproject) {
      const [wx0, wy0] = opts.unproject(-LABEL_WRAP_PX, -CULL_MARGIN_TOP);
      const [wx1, wy1] = opts.unproject(
        canvasW + LABEL_WRAP_PX,
        canvasH + CULL_MARGIN_BOTTOM,
      );
      const bMinX = Math.min(wx0, wx1);
      const bMinY = Math.min(wy0, wy1);
      const bMaxX = Math.max(wx0, wx1);
      const bMaxY = Math.max(wy0, wy1);
      if (hasPreSorted && overviewLandmarks) {
        visible = collectFromOrder(bMinX, bMinY, bMaxX, bMaxY);
      } else {
        visible = opts.spatialGrid.queryBounds(bMinX, bMinY, bMaxX, bMaxY);
        if (hasPreSorted && visible.length > 800) {
          visible = collectFromOrder(bMinX, bMinY, bMaxX, bMaxY);
        } else if (landmarkScores) {
          visible.sort(
            (a, b) => (landmarkScores[b] ?? 0) - (landmarkScores[a] ?? 0),
          );
        }
      }
    } else if (hasPreSorted) {
      visible = collectFromOrder(null, null, null, null);
    } else {
      visible = [];
      for (let i = 0; i < count; i++) visible.push(i);
      // Higher landmarkScore wins placement priority over low-degree leaves.
      if (landmarkScores) {
        visible.sort(
          (a, b) => (landmarkScores[b] ?? 0) - (landmarkScores[a] ?? 0),
        );
      }
    }

    const landmarkFloorSet = new Set<number>();
    if (overviewLandmarks) {
      let granted = 0;
      for (let k = 0; k < visible.length && granted < OVERVIEW_LANDMARK_CAP; k++) {
        const idx = visible[k];
        if ((landmarkScores?.[idx] ?? 0) > 0) {
          landmarkFloorSet.add(idx);
          granted++;
        }
      }
    }

    ctx.fillStyle = labelColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const drawHalo = labelHalo !== false && Boolean(haloColor);
    if (drawHalo) {
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = haloColor;
    }

    const occupancy = new OccupancyGrid(canvasW, canvasH);
    const drawn = new Set<number>();
    let needsFrame = false;
    const maxLabels = opts.maxLabelsPerFrame ?? LABEL_MAX_DRAW_PER_FRAME;
    let drawnCount = 0;
    let testedCount = 0;

    const ordered: number[] = hoverMode
      ? [
          ...(hoverIndex >= 0 ? [hoverIndex] : []),
          ...(neighbors ?? []),
          ...visible,
        ]
      : visible;

    for (const i of ordered) {
      if (i < 0 || i >= count) continue;
      const full = map[i];
      if (full === undefined || drawn.has(full)) continue;
      const focused = i === hoverIndex;
      if (!focused && testedCount >= MAX_TESTED_CANDIDATES) break;

      const related = !hoverMode || focused || (neighborSet?.has(i) ?? false);
      const targetFade = related ? 1 : HOVER_FADE;
      const targetMove = focused ? FOCUS_MOVE_PX : 0;
      let motion = motions.get(full);
      if (!motion) {
        motion = { fade: 0, move: 0 };
        motions.set(full, motion);
      }
      const wasVisible = motion.fade > 0.001;
      motion.fade += (targetFade - motion.fade) * EASE_STEP;
      if (wasVisible) {
        motion.move += (targetMove - motion.move) * EASE_STEP;
      } else {
        motion.move = targetMove;
      }
      if (
        Math.abs(targetFade - motion.fade) > 0.001 ||
        Math.abs(targetMove - motion.move) > 0.01
      ) {
        needsFrame = true;
      }

      const effectiveTextAlpha = landmarkFloorSet.has(i)
        ? Math.max(textAlpha, 0.85)
        : textAlpha;
      const alpha = focused ? 1 : effectiveTextAlpha * motion.fade;
      const revealed = opts.reveal ? (opts.reveal[full] ?? 0) : 1;
      const visibleAlpha = alpha * revealed * (opts.labelAlpha ?? 1);
      if (visibleAlpha <= 0.001) continue;
      if (drawnCount >= maxLabels && !focused) continue;

      testedCount++;

      const isLandmarkOverview = landmarkFloorSet.has(i) && textAlpha < 0.85;
      const size = (opts.sizes ? opts.sizes[i] ?? 8 : 8) * mult;
      const pinned = focused && scale < 1;
      const fontScale = pinned ? 1 : zoom;
      const rawFontSize = (14 + size / 4) * fontScale;
      const fontSize = isLandmarkOverview
        ? Math.max(11, Math.min(14, rawFontSize * 2.2))
        : rawFontSize;
      const quantizedSize = Math.max(8, Math.round(fontSize));
      const [px, py] = project(positions[i * 2], positions[i * 2 + 1]);
      const top = py + (size + 5) * zoom + motion.move;

      ctx.font = `${fontSize}px ${FONT_STACK}`;
      const path = paths[full] ?? "";
      const wrapWidth = isLandmarkOverview ? 180 : LABEL_WRAP_PX * fontScale;
      const cacheKey = `${path}\u0001${quantizedSize}\u0001${Math.round(wrapWidth)}`;
      let metric = this.metricCache.get(cacheKey);
      if (!metric) {
        const text = labelText(path, isTag[full] ?? false);
        const lines = wrapLabel(
          (t) => ctx.measureText(t).width,
          text,
          wrapWidth,
        );
        let maxLineW = 0;
        for (let line = 0; line < lines.length; line++) {
          const w = ctx.measureText(lines[line]).width;
          if (w > maxLineW) maxLineW = w;
        }
        metric = {
          lines,
          width: maxLineW,
          height: lines.length * fontSize,
        };
        if (this.metricCache.size > MAX_METRIC_CACHE) this.metricCache.clear();
        this.metricCache.set(cacheKey, metric);
      }

      const halfW = metric.width * 0.5;
      const rect: LabelRect = {
        x0: px - halfW - LABEL_PAD_X,
        y0: top - LABEL_PAD_Y,
        x1: px + halfW + LABEL_PAD_X,
        y1: top + metric.height + LABEL_PAD_Y,
      };

      // Hovered node always places and claims occupancy first.
      if (!focused && occupancy.collides(rect)) continue;
      occupancy.insert(rect);

      ctx.globalAlpha = visibleAlpha;
      for (let line = 0; line < metric.lines.length; line++) {
        const y = top + line * fontSize;
        if (drawHalo) {
          ctx.strokeText(metric.lines[line], px, y);
        }
        ctx.fillText(metric.lines[line], px, y);
      }
      drawnCount++;
      drawn.add(full);
    }
    ctx.globalAlpha = 1;
    return needsFrame;
  }
}

const OVERLAY_LABEL_PAINTER = Symbol("basalt.graphOverlayLabelPainter");

/** Draw collision-free overlay labels onto the transparent 2D canvas. */
export function drawOverlayLabels(
  ctx: CanvasRenderingContext2D,
  opts: OverlayLabelsOptions,
): boolean {
  const slot = ctx as unknown as Record<
    symbol,
    Canvas2dLabelPainter | undefined
  >;
  let painter = slot[OVERLAY_LABEL_PAINTER];
  if (!painter) {
    painter = new Canvas2dLabelPainter(ctx);
    slot[OVERLAY_LABEL_PAINTER] = painter;
  }
  return painter.paint(opts);
}
