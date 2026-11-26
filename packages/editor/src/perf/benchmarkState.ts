/**
 * Shared toggle for the typing-latency benchmark (ADR-010/053).
 *
 * Lives OUTSIDE perf/benchmark.ts so the production preview pipeline (walk,
 * live-preview, scheduler) can read the flag without dragging the whole
 * benchmark runner into the boot entry graph.
 *
 * `holdActive` fences the PreviewScheduler during the async delete-hold
 * benchmark: idle rebuilds are suppressed (and counted in
 * `suppressedRebuilds`) so the hold cycle measures dispatch + frame without
 * scheduler rebuilds interleaving. Compare against an unfenced run to
 * attribute cycle cost to the scheduler.
 */
export const editorBenchmarkState = {
  active: false,
  debug: false,
  holdActive: false,
  suppressedRebuilds: 0,
  onTraceMark: null as ((label: string) => void) | null,
};
