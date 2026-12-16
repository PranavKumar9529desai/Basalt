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
// Obsidian culls a label with a 600x200 box that starts at the node and
// extends downward, so nodes above the viewport still contribute labels that
// fall into it; the top margin covers that drop.
const CULL_MARGIN_TOP = 220;
const CULL_MARGIN_BOTTOM = 20;
const MAX_WRAP_CACHE = 20000;

/**
 * Per-frame label work budgets (ticket #496). Without a cap, a zoom level
 * where thousands of labels are on screen pays a `measureText` + `fillText`
 * per label per frame — and a cache miss per label on every zoom-ease frame,
 * since the wrap cache keys on font size. The draw path now enforces:
 * at most `LABEL_MAX_DRAW_PER_FRAME` labels painted (hovered node and its
 * neighbours first, so caps cannot starve them), and at most
 * `LABEL_MAX_WRAP_PER_FRAME` fresh text wraps measured per frame — labels
 * past the wrap budget fall back to their unwrapped text instead of doing
 * unbounded measurement work.
 */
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
  /** Wrapped-label cache keyed by `full\u0001fontSize`; owned by the draw loop. */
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

/**
 * Draw the label overlay onto the transparent 2D canvas above the WebGL view.
 *
 * Model parity with Obsidian's node Text (`p$`):
 * - one label per node, never culled for overlap; density comes from the
 *   zoom-driven `textAlpha` fade (labels appear from scale 0.5 to 1),
 * - alpha = `textAlpha * fadeAlpha` (non-neighbours ease to 0.2 on hover),
 * - the focused label is pinned to screen size below scale 1, offset 15 px and
 *   eased, like `moveText`,
 * - no halo/stroke, exact font stack, 300 px wrap.
 */
export function drawOverlayLabels(
  ctx: CanvasRenderingContext2D,
  opts: OverlayLabelsOptions,
): boolean {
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
  } = opts;

  ctx.clearRect(0, 0, canvasW, canvasH);
  if (count === 0) return false;
  const textAlpha = labelTextAlpha(scale, opts.textFadeMult ?? 0);
  if (textAlpha <= 0.001 && hoverIndex < 0) {
    // Nothing is visible and nothing is easing in; no extra frame is owed.
    return false;
  }

  const hoverMode = hoverIndex >= 0;
  const neighborSet = hoverMode && neighbors ? new Set(neighbors) : null;
  const zoom = Math.sqrt(Math.max(scale, 0.001));
  const mult = opts.nodeSizeMult ?? 1;

  // Obsidian culls a node's label only when its 600x200 box misses the
  // viewport. The spatial grid already bounds the candidates to the on-screen
  // area plus room for the label box.
  let visible: readonly number[];
  if (opts.spatialGrid && opts.spatialGrid.count > 0 && opts.unproject) {
    const [minWx, minWy] = opts.unproject(-LABEL_WRAP_PX, -CULL_MARGIN_TOP);
    const [maxWx, maxWy] = opts.unproject(
      canvasW + LABEL_WRAP_PX,
      canvasH + CULL_MARGIN_BOTTOM,
    );
    visible = opts.spatialGrid.queryBounds(
      Math.min(minWx, maxWx),
      Math.min(minWy, maxWy),
      Math.max(minWx, maxWx),
      Math.max(minWy, maxWy),
    );
  } else {
    const all: number[] = [];
    for (let i = 0; i < count; i++) all.push(i);
    visible = all;
  }

  ctx.fillStyle = labelColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  // Obsidian owns exactly one Text per node id; duplicate subset entries must
  // not draw a second copy.
  const drawn = new Set<number>();
  let needsFrame = false;
  // Per-frame budgets (see LABEL_MAX_*): the focused label and its neighbours
  // go first so the caps cannot starve the label the user is interacting
  // with; everything else fills the remaining budget in grid order.
  const maxLabels = opts.maxLabelsPerFrame ?? LABEL_MAX_DRAW_PER_FRAME;
  const maxWraps = opts.maxWrapsPerFrame ?? LABEL_MAX_WRAP_PER_FRAME;
  let drawnCount = 0;
  let wrapCount = 0;
  const ordered: readonly number[] = hoverMode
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
    const related = !hoverMode || focused || (neighborSet?.has(i) ?? false);
    const targetFade = related ? 1 : HOVER_FADE;
    const targetMove = focused ? FOCUS_MOVE_PX : 0;
    let motion = motions.get(full);
    if (!motion) {
      motion = { fade: 0, move: 0 };
      motions.set(full, motion);
    }
    // Obsidian snaps `moveText` while the Text is hidden (`v ? t$(l, b) : b`)
    // and only eases it once the label is on screen.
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

    const alpha = focused ? 1 : textAlpha * motion.fade;
    const revealed = opts.reveal ? (opts.reveal[full] ?? 0) : 1;
    const visibleAlpha = alpha * revealed * (opts.labelAlpha ?? 1);
    if (visibleAlpha <= 0.001) continue;
    // Draw budget: past the cap only the focused label still paints.
    if (drawnCount >= maxLabels && !focused) continue;

    const size = (opts.sizes ? opts.sizes[i] ?? 8 : 8) * mult;
    const pinned = focused && scale < 1;
    // Obsidian pins the Text *scale* when focused, but the vertical offset
    // always uses `(c + 5) * sqrt(1/scale)` (screen `(size + 5) * sqrt(scale)`).
    const fontScale = pinned ? 1 : zoom;
    const fontSize = (14 + size / 4) * fontScale;
    const [px, py] = project(positions[i * 2], positions[i * 2 + 1]);
    const top = py + (size + 5) * zoom + motion.move;

    ctx.font = `${fontSize}px ${FONT_STACK}`;
    let lines: string[];
    // Quantized to 0.5px so a zoom ease reuses wraps instead of missing the
    // cache (and re-measuring every label) on each fractional size step.
    const cacheKey = `${full}\u0001${Math.round(fontSize * 2) / 2}`;
    const cached = opts.wrapCache?.get(cacheKey);
    if (cached) {
      lines = cached;
    } else if (wrapCount >= maxWraps) {
      // Wrap budget spent this frame: paint the unwrapped text rather than
      // paying unbounded measureText work.
      lines = [labelText(paths[full] ?? "", isTag[full] ?? false)];
    } else {
      wrapCount++;
      lines = wrapLabel(
        (text) => ctx.measureText(text).width,
        labelText(paths[full] ?? "", isTag[full] ?? false),
        LABEL_WRAP_PX * fontScale,
      );
      if (opts.wrapCache) {
        if (opts.wrapCache.size > MAX_WRAP_CACHE) opts.wrapCache.clear();
        opts.wrapCache.set(cacheKey, lines);
      }
    }
    ctx.globalAlpha = visibleAlpha;
    for (let line = 0; line < lines.length; line++) {
      ctx.fillText(lines[line], px, top + line * fontSize);
    }
    drawnCount++;
    drawn.add(full);
  }
  ctx.globalAlpha = 1;
  return needsFrame;
}
