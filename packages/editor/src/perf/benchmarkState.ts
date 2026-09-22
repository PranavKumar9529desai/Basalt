/**
 * Shared toggle for the typing-latency benchmark (ADR-017/053).
 *
 * Lives OUTSIDE perf/benchmark.ts so the production preview pipeline (walk,
 * live-preview, scheduler) can read the flag without dragging the whole
 * benchmark runner into the boot entry graph.
 */
export const editorBenchmarkState = { active: false, debug: false };
