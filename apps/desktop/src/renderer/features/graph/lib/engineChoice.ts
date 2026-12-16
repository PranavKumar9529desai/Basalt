//! Measured graph-engine choice (ADR-0140 decision 30, ticket #496).
//!
//! GPU-first, WASM-worker fallback — but the choice is no longer an arbitrary
//! node-count cutoff. It is a measured step-ms budget:
//!
//! - Reference figure [derived]: the GPU sim step costs ≈140 ms at 25k nodes
//!   on an integrated GPU (recorded in `hooks/use-graph-engine/draw.ts` from
//!   the #496 local timing run — single machine, no paired scorecard), i.e.
//!   ≈0.0056 ms per node. `predictedGpuStepMs` extrapolates that figure; the
//!   runtime probe below replaces the estimate near the budget.
//! - In the uncertainty zone (prediction within 4× of the frame budget) the
//!   loader runs one timed probe step on the user's own GPU and decides from
//!   the measured milliseconds, so a discrete GPU that steps 25k in a few ms
//!   keeps the GPU path while an iGPU that needs 50 ms falls back.
//! - The WASM path is budgeted by construction: the worker drives
//!   `graph_step_budgeted` (ADR-0140 decision 30, #491) in time-compensated
//!   slices, so its cost stays off the main thread.
//!
//! The user's explicit `basalt_graph_engine` override still wins both ways.

/** One 60 Hz frame. A main-thread step longer than this cannot stay interactive. */
export const FRAME_STEP_BUDGET_MS = 16.7;

/** GPU step cost per node [derived] from the ~140 ms @25k iGPU reference figure in draw.ts. */
export const GPU_MS_PER_NODE = 0.0056;

/**
 * Predictions up to this multiple of the frame budget are still probed on the
 * user's GPU; beyond it the measured reference cost is decisive enough that
 * the probe (a full GPU build + step at that scale) is not worth paying.
 */
export const PROBE_ZONE_MULTIPLE = 4;

export type GraphEngineKind = "gpu" | "wasm";

export interface EngineChoice {
  engine: GraphEngineKind;
  /** Extrapolated GPU step cost for this graph size, in milliseconds. */
  predictedGpuStepMs: number;
  /** Run one timed probe step after the GPU build and fall back if it busts the budget. */
  probe: boolean;
  reason: string;
}

export interface EngineChoiceInput {
  nodeCount: number;
  edgeCount: number;
  gpuSupported: boolean;
  /** Explicit user override (`"gpu"` / `"wasm"`), or null for auto. */
  userOverride: string | null;
}

/** Predicted GPU step milliseconds for a graph of `nodeCount` nodes. */
export function predictedGpuStepMs(nodeCount: number): number {
  return Math.max(0, nodeCount) * GPU_MS_PER_NODE;
}

/**
 * Decide the engine for a graph of this size. `edgeCount` currently does not
 * change the prediction (the GPU link pass is throughput-bound on nodes in
 * the reference measurement); it is accepted so callers pass the full size
 * picture and the model can grow an edge term without a signature change.
 */
export function chooseEngine(input: EngineChoiceInput): EngineChoice {
  const predicted = predictedGpuStepMs(input.nodeCount);
  if (input.userOverride === "wasm") {
    return { engine: "wasm", predictedGpuStepMs: predicted, probe: false, reason: "user override (wasm)" };
  }
  if (!input.gpuSupported) {
    return { engine: "wasm", predictedGpuStepMs: predicted, probe: false, reason: "GPU sim unsupported on this device" };
  }
  if (input.userOverride === "gpu") {
    return { engine: "gpu", predictedGpuStepMs: predicted, probe: false, reason: "user override (gpu)" };
  }
  if (predicted <= FRAME_STEP_BUDGET_MS) {
    return {
      engine: "gpu",
      predictedGpuStepMs: predicted,
      probe: true,
      reason: `predicted GPU step ${predicted.toFixed(1)}ms within the ${FRAME_STEP_BUDGET_MS}ms frame budget (probing to confirm)`,
    };
  }
  if (predicted <= FRAME_STEP_BUDGET_MS * PROBE_ZONE_MULTIPLE) {
    return {
      engine: "gpu",
      predictedGpuStepMs: predicted,
      probe: true,
      reason: `predicted GPU step ${predicted.toFixed(1)}ms near the frame budget (probing on this GPU)`,
    };
  }
  return {
    engine: "wasm",
    predictedGpuStepMs: predicted,
    probe: false,
    reason: `predicted GPU step ${predicted.toFixed(1)}ms over the ${FRAME_STEP_BUDGET_MS}ms frame budget at ${input.nodeCount} nodes (measured reference: ~140ms @25k)`,
  };
}

/** True when a measured GPU step busts the interactive frame budget. */
export function measuredStepOverBudget(measuredMs: number): boolean {
  return Number.isFinite(measuredMs) && measuredMs > FRAME_STEP_BUDGET_MS;
}

/**
 * Time one real GPU step including a sync readback — the honest wall-clock
 * cost the main thread pays for that step. Returns null when the sim cannot
 * be probed (probe failure cannot break loading; the predicted choice
 * stands).
 */
export function probeGpuStepMs(sim: {
  step: () => unknown;
  readPositions: () => unknown;
}): number | null {
  try {
    const started = performance.now();
    sim.step();
    sim.readPositions();
    return performance.now() - started;
  } catch {
    return null;
  }
}

/** The user's explicit engine override, or null. Mirrors the scene.ts read. */
export function readEngineOverride(): string | null {
  try {
    return typeof localStorage !== "undefined"
      ? localStorage.getItem("basalt_graph_engine")
      : null;
  } catch {
    return null;
  }
}
