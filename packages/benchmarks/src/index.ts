/**
 * packages/benchmarks — the shared frontend benchmark framework.
 *
 * One dependency-free workspace package, every measurable leaf surface
 * (search modal, graph, canvas, drawing) runs on the same kernel:
 *
 *    spec.ts    — the declarative SurfaceSpec (mount/unmount/tiers/phases)
 *    kernel.ts  — runSurface: iteration, timing, error containment, the
 *                 restoration staircase (unit-tested, headless)
 *    harness.ts — frame/settle/step/collectStats primitives
 *    format.ts  — uniform markdown reports for dev:bench:<id>/dev:bench:all
 *    registry.ts — lazy BenchmarkEntry registration (ADR-011 pattern)
 *    renderMeasure.ts — pure per-region render-cost window recorder, the kth
 *                       consumer-safe bracket any bench can reuse
 */
export { validateSpec, runSurface, stepAsync } from "./kernel";
export {
  frame,
  settle,
  step,
  collectStats,
  type StatRow,
  type StepResult,
} from "./harness";
export {
  formatBenchmarkReport,
  formatBenchmarkSummary,
  type BenchmarkSection,
} from "./format";
export { registerBenchmark, getBenchmarks } from "./registry";
export {
  renderMeasure,
  formatRenderWindow,
  type RenderSample,
  type RegionTotal,
  type RenderWindow,
} from "./renderMeasure";
export {
  BenchTrace,
  benchTrace,
  type PayloadFormat,
  type RustIpcSpan,
  type BrowserIpcTiming,
  type CorrelatedIpcSpan,
  type ProcessMetricSample,
  type ProcessMetricSnapshot,
  type TraceSpanEntry,
  type TraceMarkEntry,
  type TraceWindowOptions,
  type TraceWindowResult,
  type BenchTraceAdapters,
} from "./openTrace";
export type {
  SurfaceSpec,
  TierDef,
  PhaseDef,
  InteractionPhase,
  MountPhase,
  MountHook,
  BenchServices,
  PhaseCtx,
  DirectSpec,
  BenchmarkEntry,
  ProgressUpdate,
  RunOptions,
  SurfaceRun,
} from "./spec";
export { isMountPhase } from "./spec";
