/// <reference lib="webworker" />
// The C-ABI WebAssembly force-graph worker (ADR-031 §3 graph split, moved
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
  graph_build(
    node_count: number,
    edges_offset: number,
    edge_count: number,
  ): void;
  graph_seed(n: number, degree: number, seed: number): void;
  graph_step(): void;
  graph_node_count(): number;
  graph_positions_ptr(): number;
  graph_alpha(): number;
  graph_reheat(): void;
  graph_set_position(index: number, x: number, y: number): void;
  graph_unpin(): void;
  graph_set_params(
    repulsion: number,
    spring_length: number,
    spring_strength: number,
    gravity: number,
  ): void;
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
  if (running) return;
  running = true;
  const tick = () => {
    if (!ex) {
      running = false;
      return;
    }
    ex.graph_step();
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

    if (ex.graph_alpha() > 0.002) {
      setTimeout(tick, 1000 / 60);
    } else {
      running = false;
    }
  };
  tick();
}

self.onmessage = async (
  e: MessageEvent<
    | { action: "build"; nodeCount: number; edges: Uint32Array; seed?: Float32Array; settled?: boolean }
    | { action: "start"; n?: number; degree?: number }
    | { action: "reheat" }
    | { action: "pin"; index: number; x: number; y: number }
    | { action: "unpin" }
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
    if (data.action === "build") {
      activeNodeCount = data.nodeCount;
      const edgeCount = Math.floor(data.edges.length / 2);
      const ptr = ex!.graph_alloc_edges(edgeCount);
      new Uint32Array(ex!.memory.buffer, ptr, data.edges.length).set(data.edges);
      ex!.graph_build(data.nodeCount, ptr, edgeCount);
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
      // Warmup: pre-simulate 15 ticks synchronously off-thread so the initial point-cloud shockwave settles before first paint
      for (let w = 0; w < 15; w++) {
        ex!.graph_step();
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
      ex!.graph_set_position(data.index, data.x, data.y);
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
      ex!.graph_set_params(repel, dist, strength, gravity);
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
