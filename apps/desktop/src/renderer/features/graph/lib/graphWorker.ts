/// <reference lib="webworker" />
// The C-ABI WebAssembly force-graph worker (ADR-043 §3 graph split, moved
// from components/GraphWorker.ts). Loads the Rust->wasm force graph in a web
// worker, ticks it off the main thread, and posts position buffers back for
// the canvas to draw.
//
// Obsidian-style cooling: the graph decays `alpha` each step; once it settles
// (alpha < ~0.03) this worker STOPS ticking so the graph doesn't bounce
// forever. Interactions (node drag / reheat) restart the loop via
// `graph_reheat` / `graph_set_position`.
//
// This module is loaded ONLY as a worker entry (`new Worker(new URL(...))` in
// hooks/use-graph-engine.ts) — main-thread code imports its message types with
// `import type`, which the compiler erases.
import init from "../components/graph_sim.wasm?init";
import type { GraphFrame } from "../types";
import { centerGravity, linkStrength, repelForce } from "./forces";

type GraphExports = {
  graph_alloc_edges(capacity: number): number;
  /** Returns an ABI error code (#491, ADR-0140 §33); 0 = OK. Older artifacts returned void. */
  graph_build(
    node_count: number,
    edges_offset: number,
    edge_count: number,
  ): number | void;
  graph_seed(n: number, degree: number, seed: number): void;
  graph_step(): void;
  /** Phase-split budgeted step (#491): 1 when the step completed, 0 when more ticks are needed. */
  graph_step_budgeted?(budget: number): number;
  graph_node_count(): number;
  graph_positions_ptr(): number;
  graph_alpha(): number;
  graph_reheat(): void;
  /** ABI error code (#491 §33); 0 = OK, non-zero leaves sim state untouched. */
  graph_set_position(index: number, x: number, y: number): number | void;
  graph_unpin(): void;
  graph_set_params(
    repulsion: number,
    spring_length: number,
    spring_strength: number,
    gravity: number,
  ): number | void;
  memory: WebAssembly.Memory;
};

// Worker protocol types (imported by the engine with `import type`).

export type GraphWorkerMessage =
  | GraphFrame
  | { action: "error"; message: string };

// Worker implementation.

let instance: WebAssembly.Instance | null = null;
let ex: GraphExports | null = null;
let ready: Promise<void> | null = null;
let activeNodeCount = 0;
let running = false;
let failed = false;
/** Leaf hidden (ticket #496): ticks stop entirely until `resume`. */
let paused = false;
let tickTimer: ReturnType<typeof setTimeout> | null = null;
/** A budgeted step is mid-flight; its remaining slices resume on `resume`. */
let stepInFlight = false;

/**
 * Time-compensated budgeted ticking (#491 protocol, ADR-0140 decision 30):
 * each scheduler tick spends at most ~8 ms of worker time on
 * `graph_step_budgeted` slices, adapting the work-item budget from measured
 * slice times (grow when slices are cheap, halve when they overrun). Frames
 * post only when a step completes — alpha decays once per completed step, so
 * ticked physics is bit-identical to whole-step physics. Between slices the
 * worker stays responsive to pause/pin messages even at 25k nodes.
 */
const TICK_BUDGET_MS = 8;
const SLICE_TARGET_MS = 4;
const MIN_WORK_BUDGET = 250;
const MAX_WORK_BUDGET = 200_000;
let workBudget = 2000;

const recycledBuffers: ArrayBuffer[] = [];

function ensureInit(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      // vite-plugin-wasm's `?init` resolves to the WebAssembly.Instance; the
      // C-ABI functions (and `memory`) live on `instance.exports`.
      instance = (await init()) as unknown as WebAssembly.Instance;
      ex =
        (instance.exports as unknown as GraphExports) ??
        (instance as unknown as GraphExports);
    })();
  }
  return ready;
}

function start() {
  if (running || paused) return;
  running = true;
  const tick = () => {
    tickTimer = null;
    if (!ex || paused) {
      running = false;
      return;
    }
    try {
      const tickStarted = performance.now();
      let done = 1;
      if (typeof ex.graph_step_budgeted === "function") {
        done = 0;
        while (!done) {
          const sliceStarted = performance.now();
          done = ex.graph_step_budgeted(workBudget);
          const sliceMs = performance.now() - sliceStarted;
          if (sliceMs > SLICE_TARGET_MS && workBudget > MIN_WORK_BUDGET) {
            workBudget = Math.max(MIN_WORK_BUDGET, Math.floor(workBudget / 2));
          } else if (sliceMs < 1 && workBudget < MAX_WORK_BUDGET) {
            workBudget = Math.min(
              MAX_WORK_BUDGET,
              Math.floor(workBudget * 1.5) + 1,
            );
          }
          if (performance.now() - tickStarted >= TICK_BUDGET_MS) break;
        }
        stepInFlight = done === 0;
      }
      if (done !== 0) {
        stepInFlight = false;
        // Zero-allocation position transfer using double-buffered pool
        const floatCount = activeNodeCount * 2;
        const requiredBytes = floatCount * 4;
        let transferBuf = recycledBuffers.pop();
        if (!transferBuf || transferBuf.byteLength < requiredBytes) {
          transferBuf = new ArrayBuffer(requiredBytes);
        }

        const wasmPositions = new Float32Array(
          ex.memory.buffer,
          ex.graph_positions_ptr(),
          floatCount,
        );
        const outPositions = new Float32Array(transferBuf, 0, floatCount);
        outPositions.set(wasmPositions);

        self.postMessage(
          {
            positions: outPositions,
            nodeCount: activeNodeCount,
            alpha: ex.graph_alpha(),
          },
          [transferBuf],
        );
      }

      if (paused) {
        running = false;
        return;
      }
      if (stepInFlight || ex.graph_alpha() > 0.002) {
        tickTimer = setTimeout(tick, stepInFlight ? 0 : 1000 / 60);
      } else {
        running = false;
      }
    } catch (err) {
      // Report a wasm trap instead of letting it kill the loop silently: the loader
      // can recreate the worker and rebuild (ADR-0140 §33).
      running = false;
      stepInFlight = false;
      self.postMessage({
        action: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };
  tick();
}

function pause() {
  paused = true;
  if (tickTimer !== null) {
    clearTimeout(tickTimer);
    tickTimer = null;
  }
  running = false;
}

function resume() {
  paused = false;
  if (activeNodeCount > 0 && (stepInFlight || (ex && ex.graph_alpha() > 0.002))) {
    start();
  }
}

self.onmessage = async (
  e: MessageEvent<
    | { action: "build"; nodeCount: number; edges: Uint32Array; seed?: Float32Array; settled?: boolean }
    | { action: "start"; n?: number; degree?: number }
    | { action: "reheat" }
    | { action: "pin"; index: number; x: number; y: number }
    | { action: "unpin" }
    | { action: "pause" }
    | { action: "resume" }
    | {
        action: "setParams";
        repelStrength: number;
        linkDistance: number;
        linkStrength: number;
        centerStrength: number;
        settled?: boolean;
      }
    | { action: "recycle"; buffer: ArrayBuffer }
  >,
) => {
  if (failed) return;
  try {
    await ensureInit();
    const data = e.data;
    if ("action" in data && data.action === "recycle") {
      if (data.buffer && data.buffer.byteLength > 0) {
        recycledBuffers.push(data.buffer);
      }
      return;
    }
    if (data.action === "pause") {
      pause();
    } else if (data.action === "resume") {
      resume();
    } else if (data.action === "build") {
      activeNodeCount = data.nodeCount;
      stepInFlight = false;
      const edgeCount = Math.floor(data.edges.length / 2);
      const ptr = ex!.graph_alloc_edges(edgeCount);
      if (!ptr) throw new Error("graph_alloc_edges failed (capacity overflow)");
      new Uint32Array(ex!.memory.buffer, ptr, data.edges.length).set(data.edges);
      const buildCode = ex!.graph_build(data.nodeCount, ptr, edgeCount);
      if (typeof buildCode === "number" && buildCode !== 0) {
        throw new Error(`graph_build rejected (ABI code ${buildCode})`);
      }
      if (data.seed) {
        for (let i = 0; i < data.nodeCount; i++) {
          ex!.graph_set_position(i, data.seed[i * 2], data.seed[i * 2 + 1]);
        }
        ex!.graph_unpin();
      }
      if (data.settled) {
        const count = activeNodeCount * 2;
        const out = new Float32Array(count);
        out.set(
          new Float32Array(ex!.memory.buffer, ex!.graph_positions_ptr(), count),
        );
        self.postMessage(
          { positions: out, nodeCount: activeNodeCount, alpha: 0 },
          [out.buffer],
        );
        running = false;
        return;
      }
      start();
    } else if (data.action === "start") {
      const n = data.n ?? 2000;
      ex!.graph_seed(n, data.degree ?? 3, 1);
      activeNodeCount = ex!.graph_node_count();
      start();
    } else if (data.action === "reheat") {
      ex!.graph_reheat();
      start();
    } else if (data.action === "pin") {
      // §33: a rejected pin (non-finite / out-of-range) leaves the sim
      // untouched and the next ticks recover — warn without killing the worker.
      const code = ex!.graph_set_position(data.index, data.x, data.y);
      if (typeof code === "number" && code !== 0) {
        console.warn(`[graphWorker] set_position rejected (ABI code ${code})`);
      }
      start();
    } else if (data.action === "unpin") {
      ex!.graph_unpin();
      ex!.graph_reheat();
      start();
    } else if (data.action === "setParams") {
      const repel = repelForce(data.repelStrength);
      const dist = Math.max(10, data.linkDistance);
      const strength = linkStrength(data.linkStrength);
      const gravity = centerGravity(data.centerStrength);
      const paramsCode = ex!.graph_set_params(repel, dist, strength, gravity);
      if (typeof paramsCode === "number" && paramsCode !== 0) {
        console.warn(`[graphWorker] set_params rejected (ABI code ${paramsCode})`);
      }
      // The exact cached view stays at rest; update_params reheats alpha,
      // so only an explicit settled=false starts the cooling loop.
      if (!data.settled) start();
    }
  } catch (err) {
    failed = true;
    self.postMessage({
      action: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
