/**
 * Shared toggle for the typing-latency benchmark (ADR-010/053).
 *
 * Lives OUTSIDE perf/benchmark.ts so the production preview pipeline (walk,
 * live-preview, scheduler) can read the flag without dragging the whole
 * benchmark runner into the boot entry graph.
 */
export const editorBenchmarkState = {
  active: false,
  debug: false,
  suppressedRebuilds: 0,
  onTraceMark: null as ((label: string) => void) | null,
};
