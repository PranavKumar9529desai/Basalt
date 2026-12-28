/**
 * Per-frame reflow evidence for the typing probes. Owns only DOM sampling: the
 * probe engine decides when a window begins and which surface it watches.
 */
import { rowKeyForRow, rowsForSurface } from "./probe-surfaces";
import type { ReflowFrame } from "./probe-types";
import { collectAnimations, collectDragEvidence } from "./motionEvidence";

const MAX_FRAMES = 240;
const MAX_ROWS = 4;

/** The FLIP runs on the keyed wrapper; a virtualized option is nested inside it. */
export function motionRow(row: HTMLElement): HTMLElement {
  return row.closest<HTMLElement>("[data-reflow-key]") ?? row;
}

/** Only active WAAPI motion counts here; CSS animations and finished beats are not reflow. */
export function runningAnimations(row: HTMLElement): number {
  if (typeof row.getAnimations !== "function") return 0;
  return row.getAnimations().filter(
    (animation) =>
      !["finished", "idle", "paused"].includes(animation.playState) &&
      (typeof CSSAnimation === "undefined" || !(animation instanceof CSSAnimation)),
  ).length;
}

/** One sampled frame plus the two facts a packaged-app proof needs. */
export interface SampledReflowFrame extends ReflowFrame {
  /** Largest px any sampled row has moved from its first-frame position. */
  displacement: number;
  /** Largest px any sampled row moved since the previous frame: one step is a snap. */
  stepDisplacement: number;
  /** Motion preference at window start; a snap with zero animations when true. */
  reducedMotion: boolean;
}

function rowKey(
  surfaceId: string,
  row: HTMLElement,
  element: HTMLElement,
): string {
  return (
    element.getAttribute("data-reflow-key") ||
    row.id ||
    rowKeyForRow(surfaceId, row) ||
    (row.textContent ?? "").trim().slice(0, 24)
  );
}

/** Bounded per-frame trace: an interrupted beat leaves its frames behind. */
export class ReflowSampler {
  private frames: SampledReflowFrame[] = [];
  private startedAt = 0;
  private baseline = new Map<string, { x: number; y: number }>();
  private previous = new Map<string, { x: number; y: number }>();
  private reducedMotion = false;

  begin(): void {
    this.frames = [];
    this.baseline.clear();
    this.previous.clear();
    this.startedAt = performance.now();
    this.reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  sample(list: HTMLElement | null, surfaceId = "palette"): void {
    if (!list || this.frames.length >= MAX_FRAMES) return;
    const rows = rowsForSurface(surfaceId, list).slice(0, MAX_ROWS);
    if (rows.length === 0) return;
    const sampled = rows.map((row) => {
      const element = motionRow(row);
      const rect = element.getBoundingClientRect();
      return {
        key: rowKey(surfaceId, row, element),
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        animations: runningAnimations(element),
      };
    });

    // Keys survive a filter, so comparing both the rest position and the
    // previous frame measures the beat rather than rows coming and going.
    let displacement = 0;
    let stepDisplacement = 0;
    for (const row of sampled) {
      const base = this.baseline.get(row.key);
      if (base) {
        displacement = Math.max(displacement, Math.abs(row.x - base.x), Math.abs(row.y - base.y));
      }
      const prev = this.previous.get(row.key);
      if (prev) {
        stepDisplacement = Math.max(
          stepDisplacement,
          Math.abs(row.x - prev.x),
          Math.abs(row.y - prev.y),
        );
      }
    }
    for (const row of sampled) {
      const point = { x: row.x, y: row.y };
      if (!this.baseline.has(row.key)) this.baseline.set(row.key, point);
      this.previous.set(row.key, point);
    }

    const drag = collectDragEvidence();
    this.frames.push({
      t: Math.round(performance.now() - this.startedAt),
      rows: sampled,
      activeAnimations: sampled.reduce((total, row) => total + row.animations, 0),
      animationRecords: collectAnimations(list, 20),
      dragGhosts: drag.dragGhosts,
      dropIndicators: drag.dropIndicators,
      dragShield: drag.dragShield,
      displacement,
      stepDisplacement,
      reducedMotion: this.reducedMotion,
    });
  }

  finish(): SampledReflowFrame[] {
    return this.frames;
  }
}
