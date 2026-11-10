//! Dev/bench frame accounting for the graph leaf.
//!
//! The per-pass GPU timer (`gpuTimings()`) answers "which pass is expensive".
//! It cannot answer the question that actually decides where to optimise next:
//! **how much of the frame is not in any of our passes at all**. During a 25k
//! cold layout the passes account for ~29 ms while the frame takes ~110 ms, and
//! the difference lives in the present/compositor path — invisible to in-GL
//! instrumentation and easy to mistake for engine cost.
//!
//! So this samples both in the same window: rAF deltas (what the frame really
//! cost) next to the summed pass timings (what we think it cost). Gap ≈ passes
//! means we are pass-bound; gap ≫ passes means the cost is outside our passes
//! and shader work is the wrong lever.
//!
//! Never imported by product code; call it from CDP or a bench command.

import { graphBenchHandle } from "./benchState";

export interface PerfWindow {
  /** Milliseconds since the sampler started. */
  t: number;
  frames: number;
  /** Frame-gap percentiles in ms (median, p95, max) — the real frame cost. */
  gapP50: number;
  gapP95: number;
  gapMax: number;
  /** Sum of `gpuTimings()` for this window; rolling averages, not per-frame. */
  passesMs: number;
  /** Frame cost the passes do not explain (gapP50 − passesMs). */
  unaccountedMs: number;
  /** Simulation cooling value at the end of the window. */
  alpha: number;
  /** True when the sim advanced during this window. */
  stepping: boolean;
  scale: number;
  /** Canvas backing-store size in device pixels. */
  canvas: [number, number];
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] * 10) / 10;
}

function sumTimings(timings: Record<string, number> | null): number {
  if (!timings) return 0;
  let total = 0;
  for (const ms of Object.values(timings)) total += ms;
  return Math.round(total * 100) / 100;
}

/**
 * Sample the live graph for `totalMs`, reporting one `PerfWindow` per
 * `windowMs`. Resolves early (with what it has) when no graph is mounted.
 */
export async function sampleGraphPerf(windowMs = 1000, totalMs = 15000): Promise<PerfWindow[]> {
  const windows: PerfWindow[] = [];
  const start = performance.now();
  let gaps: number[] = [];
  let lastFrame = start;
  let frameRequest = 0;
  let running = true;

  const tick = () => {
    const now = performance.now();
    gaps.push(now - lastFrame);
    lastFrame = now;
    if (running) frameRequest = requestAnimationFrame(tick);
  };
  frameRequest = requestAnimationFrame(tick);

  let previousAlpha = Number.NaN;
  while (performance.now() - start < totalMs) {
    await new Promise((resolve) => setTimeout(resolve, windowMs));
    const handle = graphBenchHandle();
    if (!handle) break;
    const sorted = [...gaps].sort((a, b) => a - b);
    const alpha = handle.frame()?.alpha ?? Number.NaN;
    const passesMs = sumTimings(handle.gpuTimings?.() ?? null);
    const gapP50 = percentile(sorted, 0.5);
    windows.push({
      t: Math.round(performance.now() - start),
      frames: sorted.length,
      gapP50,
      gapP95: percentile(sorted, 0.95),
      gapMax: percentile(sorted, 0.999),
      passesMs,
      unaccountedMs: Math.round((gapP50 - passesMs) * 10) / 10,
      alpha: Math.round(alpha * 1000) / 1000,
      stepping: Number.isFinite(previousAlpha) ? alpha < previousAlpha : false,
      scale: Math.round((handle.view?.().scale ?? 0) * 10000) / 10000,
      canvas: [handle.canvas.width, handle.canvas.height],
    });
    previousAlpha = alpha;
    gaps = [];
  }

  running = false;
  cancelAnimationFrame(frameRequest);
  return windows;
}
