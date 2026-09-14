import { flushSync } from "react-dom";
import type { TierSpec } from "./fixtures";

/** One frame of the browser's paint cadence. */
function frame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Allow React's post-commit passive-effects drain (PreviewPane) plus a paint
 * to complete before the next measured step, without counting that time.
 */
export function settle(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }, 0);
  });
}

interface StepResult {
  commit: number;
  paint: number;
}

/**
 * Run `fn` (a store mutation) and time it two ways: commit = synchronous
 * React render+commit; paint = until a frame paints after passive effects.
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
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

export interface SearchBenchmarkSample {
  tier: string;
  phase: string;
  samples: number;
  commitP50Ms: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface SearchBenchmarkOptions {
  tiers?: TierSpec[];
  warmup?: number;
  reps?: number;
}

export function collectStats(commits: number[], paints: number[]) {
  const sortedP = [...paints].sort((a, b) => a - b);
  const sortedC = [...commits].sort((a, b) => a - b);
  const mean =
    paints.reduce((acc, v) => acc + v, 0) / Math.max(1, paints.length);
  return {
    commitP50Ms: percentile(sortedC, 0.5),
    meanMs: mean,
    p50Ms: percentile(sortedP, 0.5),
    p95Ms: percentile(sortedP, 0.95),
    maxMs: sortedP[sortedP.length - 1],
  };
}

/**
 * Format benchmark rows as a markdown table with run metadata — written to
 * a temp file via `write_dev_report` so prod runs need no devtools open.
 */
export function formatSearchBenchmarkReport(
  rows: SearchBenchmarkSample[],
): string {
  const header = "| tier | phase | n | commitP50 | mean | p50 | p95 | max |";
  const rule = "|---|---|---|---|---|---|---|---|";
  const lines = rows.map(
    (r) =>
      `| ${r.tier} | ${r.phase} | ${r.samples} | ${r.commitP50Ms.toFixed(2)} | ${r.meanMs.toFixed(2)} | ${r.p50Ms.toFixed(2)} | ${r.p95Ms.toFixed(2)} | ${r.maxMs.toFixed(2)} |`,
  );
  return [
    "# Search Modal Benchmark",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    "- frame budget: 16.67ms — p95 (paint) is the number to watch",
    "- paint = state update until next painted frame, incl. PreviewPane CM6 re-parse (useEffect)",
    "- commitP50 = React render+commit only (flushSync), pre-effects",
    "",
    header,
    rule,
    ...lines,
    "",
  ].join("\n");
}
