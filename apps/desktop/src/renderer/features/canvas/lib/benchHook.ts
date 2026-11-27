/**
 * Zero-dependency benchmark hooks for canvas.
 *
 * Keeps `useCanvasScene.ts` decoupled from `@workspace/benchmarks` and
 * `benchmark.ts` while eliminating `sleep(50)` polling during `open-cold`.
 */

type ReadyListener = (path: string, nodeCount: number) => void;
type SpanRunner = <T>(label: string, fn: () => T) => T;
type StageMarker = (label: string) => void;

const listeners = new Set<ReadyListener>();
let spanRunner: SpanRunner | null = null;
let stageMarker: StageMarker | null = null;

export function setCanvasSpanRecorder(runner: SpanRunner | null): void {
  spanRunner = runner;
}

export function runCanvasSpan<T>(label: string, fn: () => T): T {
  return spanRunner ? spanRunner(label, fn) : fn();
}

export function setCanvasStageMarker(marker: StageMarker | null): void {
  stageMarker = marker;
}

export function markCanvasStage(label: string): void {
  stageMarker?.(label);
}

/**
 * Yield long enough for React to commit an emptied scene and destroy its card
 * editors before the kernel closes the fixture tab. A macrotask lets the
 * scheduler flush the state update; two frames cover the release pass.
 */
export function drainCanvasFrames(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }, 0);
  });
}

export function notifyCanvasBenchReady(path: string, nodeCount: number): void {
  for (const listener of listeners) {
    listener(path, nodeCount);
  }
}

export function waitForCanvasReady(
  targetPath: string,
  minNodes: number,
  timeoutMs: number,
): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const cleanup = () => {
    clearTimeout(timer);
    listeners.delete(onReady);
  };
  const timer = setTimeout(() => {
    cleanup();
    reject(new Error(`canvas scene ${targetPath} did not load in time`));
  }, timeoutMs);
  const onReady: ReadyListener = (path, nodeCount) => {
    if (path !== targetPath || nodeCount < minNodes) return;
    cleanup();
    resolve();
  };
  listeners.add(onReady);
  return promise;
}
