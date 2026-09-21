/**
 * Graph bench seam — a small feature-internal latch (mirrors the editor's
 * `editorBenchmarkState`): the engine registers its live handle while
 * mounted; the frame stream is forwarded to one-shot listeners. Benchmark
 * code (lib/benchmark.ts) consumes both; prod runtime cost is one Set
 * iteration per frame with zero listeners.
 */
import type { GraphFrame, ViewTransform } from "../types";
import type { GraphRenderStats } from "@workspace/graph";

export interface GraphBenchHandle {
  canvas: HTMLCanvasElement;
  view(): ViewTransform;
  frame(): GraphFrame | null;
  renderStats?(): GraphRenderStats | null;
  pickNode?(sx: number, sy: number): number;
}

let handle: GraphBenchHandle | null = null;

export function registerGraphBenchHandle(h: GraphBenchHandle | null): void {
  handle = h;
}

export function graphBenchHandle(): GraphBenchHandle | null {
  return handle;
}

type FrameListener = (f: GraphFrame) => void;
const listeners = new Set<FrameListener>();

type ErrorListener = (msg: string) => void;
const errorListeners = new Set<ErrorListener>();

/** The latest engine error (worker error post or snapshot load failure),
 *  latched so listeners that subscribe AFTER the failure still reject
 *  instead of hanging the 30s frame timeout. */
let lastError: string | null = null;

/** Called by the engine's worker onmessage for every sim frame post. */
export function emitGraphFrame(f: GraphFrame): void {
  lastError = null; // a live frame means the engine recovered
  for (const l of listeners) l(f);
}

/** Called when the engine fails (worker error action or snapshot load). */
export function emitGraphError(msg: string): void {
  lastError = msg;
  for (const l of errorListeners) l(msg);
}

/** Resolve with the NEXT posted sim frame (worker boot, pin, reheat), or
 *  reject immediately with the engine's error message if one latched. */
export function nextGraphFrame(timeoutMs = 30_000): Promise<GraphFrame> {
  const { promise, resolve, reject } = Promise.withResolvers<GraphFrame>();
  if (lastError !== null) {
    reject(new Error(lastError));
    return promise;
  }
  let timer = 0;
  const onFrame: FrameListener = (f) => {
    clearTimeout(timer);
    listeners.delete(onFrame);
    errorListeners.delete(onError);
    resolve(f);
  };
  const onError: ErrorListener = (msg) => {
    clearTimeout(timer);
    listeners.delete(onFrame);
    errorListeners.delete(onError);
    reject(new Error(msg));
  };
  listeners.add(onFrame);
  errorListeners.add(onError);
  timer = window.setTimeout(() => {
    listeners.delete(onFrame);
    errorListeners.delete(onError);
    reject(new Error(`graph frame timeout after ${timeoutMs}ms`));
  }, timeoutMs);
  return promise;
}
