/**
 * packages/benchmarks — shared timing + stats primitives for frontend
 * benchmark harnesses (search modal, graph, canvas, drawing leaves).
 *
 * Pure browser code, no host runtime, no business state: features may import this
 * package freely (the four-layer rule forbids features importing
 * `shared/`, so the shared harness lives here instead).
 *
 * Measurement philosophy (from the search modal benchmark, which this
 * generalizes): every interaction is timed two ways —
 *   - `commit` — React render + commit only (flushSync), pre-effects;
 *   - `paint` — until the next painted frame after passive effects drain.
 * p95 of `paint` is the number to watch against the 16.67ms frame budget.
 * `commit` attributes cost to React itself vs the effects it schedules.
 */
import { flushSync } from "react-dom";
import type { LoafSummary } from "./loaf";

/** One committed measurement row. */
export interface StatRow {
  /** Fixture tier, e.g. "25k" / "100KB". */
  tier?: string;
  /** Interaction phase, e.g. "open-cold", "keystroke", "pan". */
  phase: string;
  /** Samples behind this row. Point telemetry carries exactly one. */
  n: number;
  /** React render+commit only (flushSync, pre-effects) — optional. */
  commitP50Ms?: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /** Median absolute deviation of the paint samples — optional dispersion. */
  madMs?: number;
  /** Optional row annotation (e.g. "alpha settled", "27k nodes"). */
  note?: string;
  /** Row category. "mount"/"interaction" are multi-rep percentiles;
   *  "point" is intentional single-sample telemetry (boot TTI, convergence
   *  settle) and is judged on its own rather than as a low-confidence row. */
  kind?: "mount" | "interaction" | "point";
  /** Structured Long Animation Frame attribution collected while this phase
   *  ran, when the browser exposes it. Raw percentiles stay untouched. */
  loafSummary?: LoafSummary;
  /** Override for the verdict's yardstick, in ms (e.g. a 10-tap storm's ≈10
   *  frames). Defaults to the 16.67ms frame budget for interactions. */
  budgetMs?: number;
  /** The phase errored/timed out: this row carries no measurement and is
   *  surfaced as a failure, never averaged or silently dropped. */
  failed?: boolean;
  /** Frame cadence was unhealthy while this phase ran, so its paint figures
   *  measure the host (Chromium clamps an occluded window to ~1 fps), not the
   *  app. Reported, never used for a verdict. */
  contaminated?: boolean;
}

export interface StepResult {
  commit: number;
  paint: number;
}

/** One frame of the browser's paint cadence. */
export function frame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Allow React's post-commit passive-effects drain plus a paint to complete
 * before the next measured step, without counting that time.
 */
export function settle(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }, 0);
  });
}

/**
 * Run `fn` (a store mutation / interaction dispatch) and time it two ways:
 * commit = synchronous React render+commit; paint = until a frame paints
 * after passive effects.
 */
export async function step(fn: () => void): Promise<StepResult> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await frame();
  const t0 = performance.now();
  flushSync(fn);
  const commit = performance.now() - t0;
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await frame();
  return { commit, paint: performance.now() - t0 };
}

function percentile(sorted: number[], p: number): number {
  // Empty sample set: report 0, never `undefined` — an undefined percentile
  // silently drops the column in the report (see format.ts) and poisons
  // downstream comparisons.
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

/** Aggregate a batch of commit/paint samples into the StatRow stats fields. */
export function collectStats(
  commits: number[],
  paints: number[],
): Pick<
  StatRow,
  "commitP50Ms" | "meanMs" | "p50Ms" | "p95Ms" | "maxMs" | "madMs"
> {
  const sortedP = [...paints].sort((a, b) => a - b);
  const sortedC = [...commits].sort((a, b) => a - b);
  const mean =
    paints.reduce((acc, v) => acc + v, 0) / Math.max(1, paints.length);
  const median = percentile(sortedP, 0.5);
  const deviations = sortedP
    .map((v) => Math.abs(v - median))
    .sort((a, b) => a - b);
  return {
    commitP50Ms: percentile(sortedC, 0.5),
    meanMs: mean,
    p50Ms: percentile(sortedP, 0.5),
    p95Ms: percentile(sortedP, 0.95),
    maxMs: sortedP[sortedP.length - 1],
    madMs: percentile(deviations, 0.5),
  };
}

/** Median frame interval over a few rAF hops — a run's own precondition.
 *
 *  Chromium throttles a backgrounded/occluded window to ~1 frame per second,
 *  and a contended host stretches frames far past 16.7ms. Either way the numbers
 *  that follow measure the environment, so a surface records the fact instead
 *  of publishing fiction as latency. */
export async function measureFrameCadence(samples = 5): Promise<number> {
  const gaps: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const t0 = performance.now();
    await frame();
    gaps.push(performance.now() - t0);
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}
