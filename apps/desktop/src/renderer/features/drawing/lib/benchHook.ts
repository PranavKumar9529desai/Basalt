/**
 * Zero-dependency benchmark hooks for drawing.
 *
 * Keeps `useDrawingState.ts` and `ExcalidrawWrapper.tsx` decoupled from
 * `@workspace/benchmarks` and `benchmark.ts` while eliminating `sleep(50)`
 * polling during `open-cold`. A wait is scoped to one benchmark mount, so a
 * stale Excalidraw instance from the previous cold-open rep cannot satisfy it.
 */
export interface DrawingReadyHandle {
  getSceneElements(): readonly unknown[];
}

/** Ordered load stages; the first incomplete one is reported on timeout. */
export type DrawingReadyStage =
  | "ipcRead"
  | "wrapperChunkLoad"
  | "elementHydration"
  | "firstPaint";

export const DRAWING_READY_STAGES: readonly DrawingReadyStage[] = [
  "ipcRead",
  "wrapperChunkLoad",
  "elementHydration",
  "firstPaint",
];

type SpanRunner = <T>(label: string, fn: () => T) => T;
type BenchActiveProbe = () => boolean;

interface ReadyWaiter {
  minElements: number;
  scope: string | null;
  stages: Set<DrawingReadyStage>;
  resolve: (api: DrawingReadyHandle) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

const waiters = new Set<ReadyWaiter>();
let spanRunner: SpanRunner | null = null;
let benchActiveProbe: BenchActiveProbe | null = null;
let mountGeneration = 0;
let activeMountScope: string | null = null;

export function setDrawingSpanRecorder(runner: SpanRunner | null): void {
  spanRunner = runner;
}

export function runDrawingSpan<T>(label: string, fn: () => T): T {
  return spanRunner ? spanRunner(label, fn) : fn();
}

/**
 * The benchmark spec registers a probe backed by its trace window: the trace
 * is enabled for the whole surface run and disabled at run end by the host.
 * `defaultLibraries.ts` reads it to keep idle seeding out of measured phases.
 */
export function setDrawingBenchActiveProbe(probe: BenchActiveProbe | null): void {
  benchActiveProbe = probe;
}

export function isDrawingBenchActive(): boolean {
  return benchActiveProbe?.() === true;
}

/** Open a fresh mount scope. Each cold-open rep gets a distinct generation. */
export function beginDrawingMountScope(fixturePath: string): string {
  mountGeneration += 1;
  activeMountScope = `${fixturePath}#${mountGeneration}`;
  return activeMountScope;
}

export function currentDrawingMountScope(): string | null {
  return activeMountScope;
}

export function endDrawingMountScope(): void {
  activeMountScope = null;
}

export function markDrawingReadyStage(
  stage: DrawingReadyStage,
  scope: string | null = null,
): void {
  for (const waiter of waiters) {
    if (waiter.scope === scope) waiter.stages.add(stage);
  }
}

export function notifyDrawingBenchReady(
  api: DrawingReadyHandle,
  scope: string | null = null,
): void {
  for (const waiter of waiters) {
    if (waiter.scope !== scope) continue;
    if (api.getSceneElements().length < waiter.minElements) continue;
    waiter.stages.add("elementHydration");
    waiter.cleanup();
    waiter.resolve(api);
  }
}

export function waitForDrawingReady(
  minElements: number,
  timeoutMs: number,
  scope: string | null = null,
): Promise<DrawingReadyHandle> {
  const { promise, resolve, reject } =
    Promise.withResolvers<DrawingReadyHandle>();
  const stages = new Set<DrawingReadyStage>();
  const waiter: ReadyWaiter = {
    minElements,
    scope,
    stages,
    resolve,
    reject,
    cleanup: () => {},
  };
  const cleanup = () => {
    clearTimeout(timer);
    waiters.delete(waiter);
  };
  waiter.cleanup = cleanup;
  const timer = setTimeout(() => {
    cleanup();
    const stalled =
      DRAWING_READY_STAGES.find((stage) => !stages.has(stage)) ??
      "elementHydration";
    const completed = DRAWING_READY_STAGES.filter((stage) =>
      stages.has(stage),
    );
    waiter.reject(
      new Error(
        `drawing readiness timed out after ${timeoutMs}ms` +
          ` (fixture scope "${scope ?? "any"}"): stalled at "${stalled}"` +
          `; completed: ${completed.length > 0 ? completed.join(", ") : "none"}`,
      ),
    );
  }, timeoutMs);
  waiters.add(waiter);
  return promise;
}
