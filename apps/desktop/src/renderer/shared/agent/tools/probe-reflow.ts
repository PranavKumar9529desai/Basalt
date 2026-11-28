/**
 * Per-frame reflow evidence for the typing probes. Owns only DOM sampling: the
 * probe engine decides when a window begins and which surface it watches.
 */
import { ROW_SELECTOR } from "./probe-surfaces";
import type { ReflowFrame } from "./probe-types";

const MAX_FRAMES = 240;
const MAX_ROWS = 4;

/** The FLIP runs on the keyed wrapper; a virtualized option is nested inside it. */
export function motionRow(row: HTMLElement): HTMLElement {
  return row.closest<HTMLElement>("[data-reflow-key]") ?? row;
}

/** Only WAAPI motion counts here; CSS animations and transitions are not reflow. */
export function runningAnimations(row: HTMLElement): number {
  if (typeof row.getAnimations !== "function") return 0;
  return row.getAnimations().filter(
    (animation) => typeof CSSAnimation === "undefined" || !(animation instanceof CSSAnimation),
  ).length;
}

function rowKey(row: HTMLElement): string {
  return (
    row.getAttribute("data-reflow-key") ||
    row.id ||
    (row.textContent ?? "").trim().slice(0, 24)
  );
}

/** Bounded per-frame trace: an interrupted beat leaves its frames behind. */
export class ReflowSampler {
  private frames: ReflowFrame[] = [];
  private startedAt = 0;

  begin(): void {
    this.frames = [];
    this.startedAt = performance.now();
  }

  sample(list: HTMLElement | null): void {
    if (!list || this.frames.length >= MAX_FRAMES) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR)).slice(0, MAX_ROWS);
    if (rows.length === 0) return;
    const sampled = rows.map((row) => {
      const element = motionRow(row);
      const rect = element.getBoundingClientRect();
      return {
        key: rowKey(element),
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        animations: runningAnimations(element),
      };
    });
    this.frames.push({
      t: Math.round(performance.now() - this.startedAt),
      rows: sampled,
      activeAnimations: sampled.reduce((total, row) => total + row.animations, 0),
    });
  }

  finish(): ReflowFrame[] {
    return this.frames;
  }
}
