/**
 * Graph bench seam — a small feature-internal latch (mirrors the editor's
 * `editorBenchmarkState`): the engine registers its live handle while
 * mounted; the frame stream is forwarded to one-shot listeners. Benchmark
 * code (lib/benchmark.ts) consumes both; prod runtime cost is one Set
 * iteration per frame with zero listeners.
 */
import type { GraphFrame, ViewTransform } from "../types";

export interface GraphBenchHandle {
  canvas: HTMLCanvasElement;
  view(): ViewTransform;
  frame(): GraphFrame | null;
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

/** Called by the engine's worker onmessage for every sim frame post. */
export function emitGraphFrame(f: GraphFrame): void {
  for (const l of listeners) l(f);
}

/** Resolve with the NEXT posted sim frame (worker boot, pin, reheat). */
export function nextGraphFrame(timeoutMs = 30_000): Promise<GraphFrame> {
  const { promise, resolve, reject } = Promise.withResolvers<GraphFrame>();
  let timer = 0;
  const onFrame: FrameListener = (f) => {
    clearTimeout(timer);
    listeners.delete(onFrame);
    resolve(f);
  };
  listeners.add(onFrame);
  timer = window.setTimeout(() => {
    listeners.delete(onFrame);
    reject(new Error(`graph frame timeout after ${timeoutMs}ms`));
  }, timeoutMs);
  return promise;
}