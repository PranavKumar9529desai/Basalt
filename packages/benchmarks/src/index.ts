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
 *    registry.ts — lazy BenchmarkEntry registration (ADR-018 pattern)
 */
export {
  frame,
  settle,
  step,
  collectStats,
  type StatRow,
  type StepResult,
} from "./harness";
export {
  validateSpec,
  runSurface,
  stepAsync,
  BenchTimeoutError,
} from "./kernel";
export {
  formatBenchmarkReport,
  formatBenchmarkSummary,
  type BenchmarkSection,
} from "./format";
export {
  registerBenchmark,
  getBenchmarks,
} from "./registry";
export type {
  SurfaceSpec,
  SurfaceKind,
  TierDef,
  PhaseDef,
  InteractionPhase,
  MountPhase,
  MountHook,
  BenchServices,
  PhaseCtx,
  DirectSpec,
  BenchmarkEntry,
  RunOptions,
  SurfaceRun,
} from "./spec";
export { isMountPhase } from "./spec";