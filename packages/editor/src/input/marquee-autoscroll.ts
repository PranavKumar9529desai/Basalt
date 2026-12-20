/**
 * Edge auto-scroll for marquee selection (ADR-0142).
 *
 * While a marquee drag is active, holding the pointer within ~40 px of the
 * top or bottom edge of `.cm-scroller` scrolls continuously, with speed scaled
 * smoothly from 0 at the edge-zone boundary to a maximum at the scroller edge.
 * The loop is driven by `requestAnimationFrame` (falling back to a timeout
 * when rAF is unavailable) and stops synchronously on pointer release, cancel,
 * blur, Escape, leaving the edge zone, or plugin destruction so no frame loop
 * is leaked.
 */
import type { EditorView } from "@codemirror/view";

/** Distance from the top/bottom scroller edge that arms auto-scroll. */
export const MARQUEE_AUTOSCROLL_EDGE = 40;
/** Maximum scroll travel in CSS pixels per animation frame. */
export const MARQUEE_AUTOSCROLL_MAX_SPEED = 18;
const FALLBACK_FRAME_MS = 16;

export interface MarqueeAutoScrollerOptions {
  edge?: number;
  maxSpeed?: number;
  onScroll?: (delta: number) => void;
}

/**
 * Signed per-frame scroll velocity for `pointerY` inside a scroller spanning
 * `top..bottom`. Negative scrolls up, positive scrolls down. Returns 0 outside
 * the edge zone (including exactly at the zone boundary).
 */
export function marqueeAutoScrollVelocity(
  pointerY: number,
  top: number,
  bottom: number,
  edge = MARQUEE_AUTOSCROLL_EDGE,
  maxSpeed = MARQUEE_AUTOSCROLL_MAX_SPEED,
): number {
  if (
    !Number.isFinite(pointerY) ||
    !Number.isFinite(top) ||
    !Number.isFinite(bottom) ||
    !(bottom > top) ||
    !(edge > 0) ||
    !(maxSpeed > 0)
  ) {
    return 0;
  }
  const topDistance = pointerY - top;
  const bottomDistance = bottom - pointerY;
  const topActive = topDistance <= edge;
  const bottomActive = bottomDistance <= edge;
  if (!topActive && !bottomActive) return 0;

  const topProximity = topActive
    ? Math.min(1, Math.max(0, 1 - topDistance / edge))
    : -1;
  const bottomProximity = bottomActive
    ? Math.min(1, Math.max(0, 1 - bottomDistance / edge))
    : -1;
  const proximity = Math.max(topProximity, bottomProximity);
  if (proximity <= 0) return 0;

  // Quadratic falloff gives fine control near the zone boundary and a
  // predictable, capped speed at and beyond the scroller edge.
  const magnitude = maxSpeed * proximity * proximity;
  return topProximity >= bottomProximity ? -magnitude : magnitude;
}

type FrameKind = "raf" | "timeout";

export class MarqueeAutoScroller {
  private readonly win: Window;
  private readonly edge: number;
  private readonly maxSpeed: number;
  private readonly onScroll: ((delta: number) => void) | undefined;
  private velocity = 0;
  private pending = 0;
  private frameId: number | null = null;
  private frameKind: FrameKind | null = null;
  private frameToken: number | null = null;
  private frameSeq = 0;
  private destroyed = false;

  constructor(
    readonly view: EditorView,
    onScroll?: (delta: number) => void,
    options: MarqueeAutoScrollerOptions = {},
  ) {
    this.win = view.dom.ownerDocument.defaultView ?? window;
    this.edge = options.edge ?? MARQUEE_AUTOSCROLL_EDGE;
    this.maxSpeed = options.maxSpeed ?? MARQUEE_AUTOSCROLL_MAX_SPEED;
    this.onScroll = onScroll ?? options.onScroll;
  }

  /** True while a frame loop is scheduled or a scroll is pending. */
  get active(): boolean {
    return this.frameId !== null || this.velocity !== 0;
  }

  /**
   * Record the latest pointer position and re-evaluate the auto-scroll loop.
   * Leaving the edge zone stops the loop immediately.
   */
  updatePointer(clientY: number): void {
    if (this.destroyed) return;
    if (!Number.isFinite(clientY)) {
      this.stop();
      return;
    }
    const scroll = this.view.scrollDOM;
    let rect: { top: number; bottom: number } | null = null;
    try {
      const measured = scroll.getBoundingClientRect();
      if (
        Number.isFinite(measured.top) &&
        Number.isFinite(measured.bottom) &&
        measured.bottom > measured.top
      ) {
        rect = measured;
      }
    } catch {
      rect = null;
    }
    if (!rect) {
      this.stop();
      return;
    }
    const velocity = marqueeAutoScrollVelocity(
      clientY,
      rect.top,
      rect.bottom,
      this.edge,
      this.maxSpeed,
    );
    this.velocity = velocity;
    if (velocity === 0) {
      this.stop();
      return;
    }
    this.schedule();
  }

  /** Stop the loop and clear all pending state immediately. */
  stop(): void {
    this.cancelFrame();
    this.velocity = 0;
    this.pending = 0;
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
  }

  private schedule(): void {
    if (this.destroyed || this.frameId !== null || this.velocity === 0) return;
    const token = ++this.frameSeq;
    this.frameToken = token;
    const callback = () => {
      if (this.frameToken !== token) return;
      this.frameToken = null;
      this.onFrame();
    };
    const win = this.win as Window & typeof globalThis;
    if (typeof win.requestAnimationFrame === "function") {
      this.frameKind = "raf";
      this.frameId = win.requestAnimationFrame(callback);
      return;
    }
    if (typeof globalThis.requestAnimationFrame === "function") {
      this.frameKind = "raf";
      this.frameId = globalThis.requestAnimationFrame(callback);
      return;
    }
    this.frameKind = "timeout";
    const setTimer =
      typeof win.setTimeout === "function"
        ? win.setTimeout.bind(win)
        : globalThis.setTimeout.bind(globalThis);
    this.frameId = setTimer(callback, FALLBACK_FRAME_MS) as unknown as number;
  }

  private cancelFrame(): void {
    this.frameToken = null;
    if (this.frameId === null) return;
    const id = this.frameId;
    const kind = this.frameKind;
    this.frameId = null;
    this.frameKind = null;
    if (kind === "raf") {
      const win = this.win as Window & typeof globalThis;
      const cancel =
        typeof win.cancelAnimationFrame === "function"
          ? win.cancelAnimationFrame.bind(win)
          : typeof globalThis.cancelAnimationFrame === "function"
            ? globalThis.cancelAnimationFrame.bind(globalThis)
            : null;
      cancel?.(id);
      return;
    }
    const clear =
      typeof this.win.clearTimeout === "function"
        ? this.win.clearTimeout.bind(this.win)
        : globalThis.clearTimeout.bind(globalThis);
    clear(id);
  }

  private onFrame(): void {
    this.frameId = null;
    this.frameKind = null;
    if (this.destroyed || this.velocity === 0) return;

    const scroll = this.view.scrollDOM;
    const before = scroll.scrollTop || 0;
    const maxTop =
      scroll.scrollHeight > 0 && scroll.clientHeight > 0
        ? Math.max(0, scroll.scrollHeight - scroll.clientHeight)
        : Number.POSITIVE_INFINITY;
    this.pending += this.velocity;
    const target = Math.max(0, Math.min(maxTop, before + this.pending));
    scroll.scrollTop = target;
    const after = scroll.scrollTop || 0;
    const applied = after - before;
    this.pending -= applied;

    if (applied === 0) {
      const atUpperBound = this.pending < 0 && before <= 0;
      const atLowerBound =
        this.pending > 0 &&
        Number.isFinite(maxTop) &&
        before >= maxTop;
      if (atUpperBound || atLowerBound) {
        this.stop();
        return;
      }
    } else {
      this.onScroll?.(applied);
    }

    if (!this.destroyed && this.velocity !== 0) this.schedule();
  }
}
