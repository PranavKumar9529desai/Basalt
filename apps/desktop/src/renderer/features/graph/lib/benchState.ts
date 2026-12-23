import { Emitter, DisposableStore } from "@workspace/utils";
/**
 * Graph bench seam — a small feature-internal latch (mirrors the editor's
 * `editorBenchmarkState`): the engine registers its live handle while
 * mounted; the frame stream is forwarded to one-shot listeners. Benchmark
 * code (lib/benchmark.ts) consumes both; prod runtime cost is one Set
 * iteration per frame with zero listeners.
 */
import type { GraphFrame, GraphMapScene, ViewTransform } from "../types";
import type { GpuPassTimings, GraphRenderStats } from "@workspace/graph";

export interface GraphSample {
  path: string;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  alpha: number;
}

export interface GraphProgression {
  mode: "time" | "radial";
  total: number;
  revealed: number;
  p: number;
  /** Radial only: current and final wavefront radius (world units). */
  radius?: number;
  maxRadius?: number;
  /** Radial only: wavefront origin in world coordinates. */
  seed?: [number, number];
  running: boolean;
}

export interface GraphBenchHandle {
  canvas: HTMLCanvasElement;
  view(): ViewTransform;
  frame(): GraphFrame | null;
  /** Sample active nodes by path (when given) or the first `count` active nodes. */
  sample?(paths: readonly string[], count: number, revealedOnly?: boolean): GraphSample[];
  /** Live timelapse counters (null when no timelapse has run). */
  progression?(): GraphProgression | null;
  renderStats?(): GraphRenderStats | null;
  /** Per-pass GPU milliseconds (dev/bench only; see `GraphRenderer.enableGpuTimings`). */
  gpuTimings?(): GpuPassTimings | null;
  pickNode?(sx: number, sy: number): number;
  refit?(): void;
  map?(): GraphMapScene | null;
  isSettled?(target?: number): boolean;
}

let handle: GraphBenchHandle | null = null;

export function registerGraphBenchHandle(h: GraphBenchHandle | null): void {
  handle = h;
}

export function graphBenchHandle(): GraphBenchHandle | null {
  return handle;
}

let frameEmitter = new Emitter<GraphFrame>();
let errorEmitter = new Emitter<string>();

/** The latest engine error (worker error post or snapshot load failure),
 *  latched so listeners that subscribe AFTER the failure still reject
 *  instead of hanging the 30s frame timeout. */
let lastError: string | null = null;
let lastFrame: GraphFrame | null = null;
let frameSeq = 0;

export function getGraphFrameSeq(): number {
  return frameSeq;
}

export function resetGraphBenchState(): void {
  lastError = null;
  frameEmitter.dispose();
  errorEmitter.dispose();
  frameEmitter = new Emitter<GraphFrame>();
  errorEmitter = new Emitter<string>();
}

/** Called by the engine's worker onmessage for every sim frame post. */
export function emitGraphFrame(f: GraphFrame): void {
  lastError = null; // a live frame means the engine recovered
  lastFrame = f;
  frameSeq++;
  frameEmitter.fire(f);
}

/** Called when the engine fails (worker error action or snapshot load). */
export function emitGraphError(msg: string): void {
  lastError = msg;
  errorEmitter.fire(msg);
}

/** Resolve with the NEXT posted sim frame (worker boot, pin, reheat), or
 *  immediately with the latest frame if afterSeq is provided and a frame
 *  already arrived. Rejects immediately if an engine error is latched. */
export function nextGraphFrame(
  timeoutMs = 30_000,
  afterSeq?: number,
): Promise<GraphFrame> {
  const { promise, resolve, reject } = Promise.withResolvers<GraphFrame>();
  if (lastError !== null) {
    reject(new Error(lastError));
    return promise;
  }
  if (afterSeq !== undefined && frameSeq > afterSeq && lastFrame !== null) {
    resolve(lastFrame);
    return promise;
  }
  const disposables = new DisposableStore();
  const cleanup = () => disposables.dispose();

  disposables.add(
    frameEmitter.event((f) => {
      cleanup();
      resolve(f);
    }),
  );
  disposables.add(
    errorEmitter.event((msg) => {
      cleanup();
      reject(new Error(msg));
    }),
  );
  disposables.setTimeout(() => {
    cleanup();
    reject(new Error(`graph frame timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  return promise;
}
