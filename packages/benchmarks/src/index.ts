/**
 * packages/benchmarks — the shared frontend benchmark framework.
 *
 * One dependency-free workspace package, every measurable leaf surface
 * (search modal, graph, canvas, drawing) runs on the same kernel:
 *
 *    spec.ts      — declarative SurfaceSpec / procedural DirectSpec
 *    kernel.ts    — runSurface: iteration, timing, error containment, the
 *                   restoration staircase (unit-tested, headless)
 *    lifecycle.ts — host environment, cadence stabilization gate, watchdog,
 *                   per-entry trace/teardown in finally
 *    session.ts   — BenchmarkSession / runBenchmarkSuite: both spec shapes
 *                   under one suite contract with a summary + JSON snapshot
 *    harness.ts   — frame/settle/step/collectStats primitives
 *    loaf.ts      — Long Animation Frame script/layout/paint attribution
 *    format.ts    — uniform markdown reports for dev:bench:<id>/dev:bench:all
 *    registry.ts  — lazy BenchmarkEntry registration (ADR-011 pattern)
 *    renderMeasure.ts — pure per-region render-cost window recorder
 */
export { validateSpec, runSurface, stepAsync, measureFrameCadence } from "./kernel";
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
  formatTopBottlenecks,
  buildBottlenecks,
  buildSummarySnapshot,
  buildBenchmarkSnapshot,
  formatSummarySnapshot,
  formatBenchmarkSnapshot,
  BENCHMARK_SNAPSHOT_FILE,
  type BenchmarkSection,
  type BenchmarkSummaryOptions,
  type BenchmarkSummaryInput,
  type BenchmarkSummarySnapshot,
  type BottleneckFinding,
  type SnapshotOptions,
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
export {
  waitForHealthyCadence,
  withTimeout,
  UNHEALTHY_FRAME_MS,
  type BenchEnvironment,
  type BenchEntryRef,
  type BenchEntryOutcome,
  type BenchTraceHandle,
  type CadenceProbe,
  type CadenceGateOptions,
  type CadenceGateResult,
  type EntryLifecycleOptions,
} from "./lifecycle";
export {
  aggregateLoaf,
  attachLoafTelemetry,
  formatLoafSummary,
  normalizeLoafEntry,
  normalizeLongTaskEntry,
  summarizeLoafWindows,
  SLOW_FRAME_MS,
  type LoafCulprit,
  type LoafFrame,
  type LoafSourceKind,
  type LoafSummary,
  type LoafWindowLike,
} from "./loaf";
export {
  BenchmarkSession,
  runBenchmarkSuite,
  type BenchmarkSessionOptions,
  type BenchmarkSuiteRun,
} from "./session";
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
