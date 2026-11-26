/**
 * Zero-dependency benchmark hooks for drawing.
 *
 * Keeps `useDrawingState.ts` and `ExcalidrawWrapper.tsx` decoupled from
 * `@workspace/benchmarks` and `benchmark.ts` while eliminating `sleep(50)`
 * polling during `open-cold`.
 */
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type ReadyListener = (api: ExcalidrawImperativeAPI) => void;
type SpanRunner = <T>(label: string, fn: () => T) => T;

const listeners = new Set<ReadyListener>();
let spanRunner: SpanRunner | null = null;

export function setDrawingSpanRecorder(runner: SpanRunner | null): void {
  spanRunner = runner;
}

export function runDrawingSpan<T>(label: string, fn: () => T): T {
  return spanRunner ? spanRunner(label, fn) : fn();
}

export function notifyDrawingBenchReady(api: ExcalidrawImperativeAPI): void {
  for (const listener of listeners) {
    listener(api);
  }
}

export function waitForDrawingReady(
  minElements: number,
  timeoutMs: number,
): Promise<ExcalidrawImperativeAPI> {
  const { promise, resolve, reject } =
    Promise.withResolvers<ExcalidrawImperativeAPI>();
  const cleanup = () => {
    clearTimeout(timer);
    listeners.delete(onReady);
  };
  const timer = setTimeout(() => {
    cleanup();
    reject(new Error("drawing api did not come up in time"));
  }, timeoutMs);
  const onReady: ReadyListener = (api) => {
    if (api.getSceneElements().length < minElements) return;
    cleanup();
    resolve(api);
  };
  listeners.add(onReady);
  return promise;
}
