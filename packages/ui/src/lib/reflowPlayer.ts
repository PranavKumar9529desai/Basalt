/** The shared measured-FLIP player behind keyed-list reflow. DOM only, no app state. */

export interface ReflowRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ReflowRects = ReadonlyMap<string, ReflowRect>;

export interface ReflowMeasurement {
  rects: ReflowRects;
  edgeX: number;
}

export interface ReflowStep {
  element: HTMLElement;
  dx?: number;
  dy?: number;
  /** Move via the independent `translate` property, leaving an inline `transform` alone. */
  independentTranslate?: boolean;
  opacity?: readonly [from: number, to: number];
  scale?: readonly [from: number, to: number];
  width?: readonly [from: string, to: string];
  cleanup?: () => void;
}

export interface ReflowTiming {
  duration: number;
  easing: string;
}

function readToken(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

const REFLOW_BEAT_MS = 140;
const TIME_TOKEN = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(ms|s)?$/i;

/** Read a CSS time in either spelling: `140ms`, `.14s` or `0.14s`. */
function durationMs(token: string): number {
  const match = TIME_TOKEN.exec(token.trim());
  if (!match) return REFLOW_BEAT_MS;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value)) return REFLOW_BEAT_MS;
  const ms = match[2]?.toLowerCase() === "s" ? value * 1000 : value;
  return Number.isFinite(ms) && ms >= 0 ? ms : REFLOW_BEAT_MS;
}

export function reflowTiming(): ReflowTiming {
  return {
    duration: durationMs(readToken("--sat-motion-reflow", "140ms")),
    easing: readToken("--sat-motion-ease-out", "cubic-bezier(0.2, 0, 0, 1)"),
  };
}

export function reflowDuration(): number {
  return reflowTiming().duration;
}

export function reflowEasing(): string {
  return reflowTiming().easing;
}

function sameKeys(
  previous: readonly string[],
  next: readonly string[],
): boolean {
  return previous.length === next.length && previous.every((key, i) => key === next[i]);
}

function buildFrames(step: ReflowStep): Keyframe[] {
  const from: Keyframe = {};
  const to: Keyframe = {};
  if (step.dx !== undefined || step.dy !== undefined) {
    const dx = step.dx ?? 0;
    const dy = step.dy ?? 0;
    if (step.independentTranslate) {
      from.translate = `${dx}px ${dy}px`;
      to.translate = "0px 0px";
    } else {
      from.transform = dy === 0 ? `translateX(${dx}px)` : `translate(${dx}px, ${dy}px)`;
      to.transform = dy === 0 ? "translateX(0px)" : "translate(0px, 0px)";
    }
  }
  if (step.opacity) {
    from.opacity = step.opacity[0];
    to.opacity = step.opacity[1];
  }
  if (step.scale) {
    from.transform = `scale(${step.scale[0]})`;
    to.transform = `scale(${step.scale[1]})`;
  }
  if (step.width) {
    from.width = step.width[0];
    to.width = step.width[1];
  }
  return [from, to];
}

/**
 * Gating, batched measurement, cancel-and-retarget, keyframes and cleanup for
 * one beat. Callers describe what to move; the player owns how it moves.
 */
export class ReflowPlayer {
  private readonly animations: Animation[] = [];
  private readonly cleanups = new Map<Animation, () => void>();
  private reduced: boolean;

  constructor(reducedMotion = false) {
    this.reduced = reducedMotion;
  }

  get active(): number {
    return this.animations.length;
  }

  keysChanged(previous: readonly string[], next: readonly string[]): boolean {
    return !sameKeys(previous, next);
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
    if (reduced) this.cancel();
  }

  timing(): ReflowTiming {
    return reflowTiming();
  }

  measure(
    container: HTMLElement,
    elements: ReadonlyMap<string, HTMLElement>,
    order: readonly string[],
  ): ReflowMeasurement {
    const containerRect = container.getBoundingClientRect();
    const originX = containerRect.left + container.scrollLeft;
    const originY = containerRect.top + container.scrollTop;
    const rects = new Map<string, ReflowRect>();
    for (const id of order) {
      const element = elements.get(id);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      rects.set(id, {
        id,
        x: rect.left - originX,
        y: rect.top - originY,
        width: rect.width,
        height: rect.height,
      });
    }
    return { rects, edgeX: containerRect.width };
  }

  retarget(
    container: HTMLElement,
    elements: ReadonlyMap<string, HTMLElement>,
    order: readonly string[],
  ): ReflowMeasurement {
    const source = this.measure(container, elements, order);
    for (let i = this.animations.length - 1; i >= 0; i -= 1) {
      const animation = this.animations[i];
      this.animations.splice(i, 1);
      const cleanup = this.cleanups.get(animation);
      this.cleanups.delete(animation);
      animation.cancel();
      if (cleanup) void Promise.resolve().then(cleanup);
    }
    return source;
  }

  play(
    steps: readonly ReflowStep[],
    options: { cancel?: boolean } = {},
  ): void {
    if (options.cancel !== false) this.cancel();
    if (this.reduced || steps.length === 0 || typeof Element === "undefined") return;

    const { duration, easing } = reflowTiming();
    for (const step of steps) {
      if (typeof step.element.animate !== "function") continue;
      const animation = step.element.animate(buildFrames(step), {
        duration,
        easing,
        fill: "forwards",
      });
      this.animations.push(animation);
      if (step.cleanup) this.cleanups.set(animation, step.cleanup);
      void animation.finished
        .catch(() => {})
        .then(() => this.finish(animation));
    }
  }

  cancel(): void {
    for (let i = this.animations.length - 1; i >= 0; i -= 1) {
      this.finish(this.animations[i]);
    }
  }

  dispose(): void {
    this.cancel();
  }

  private finish(animation: Animation): void {
    const index = this.animations.indexOf(animation);
    if (index < 0) return;
    this.animations.splice(index, 1);
    const cleanup = this.cleanups.get(animation);
    this.cleanups.delete(animation);
    cleanup?.();
    animation.cancel();
  }
}
