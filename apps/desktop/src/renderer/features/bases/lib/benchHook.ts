/**
 * Zero-dependency benchmark hooks for Bases & Folder Base.
 *
 * Keeps `useBaseTable.ts` and `BasesView.tsx` decoupled from
 * `@workspace/benchmarks` while eliminating polling sleeps during bench runs.
 */

export interface BasesReadyEvent {
  seq: number;
  path: string;
  rowCount: number;
  viewType: string;
  viewName: string;
  total: number;
}

type ReadyListener = (event: BasesReadyEvent) => void;
type StageMarker = (label: string) => void;

const listeners = new Set<ReadyListener>();
let stageMarker: StageMarker | null = null;
let renderSeq = 0;

export function setBasesStageMarker(marker: StageMarker | null): void {
  stageMarker = marker;
}

export function markBasesStage(label: string): void {
  stageMarker?.(label);
}

export function getBasesRenderSeq(): number {
  return renderSeq;
}

export function drainBasesFrames(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }, 0);
  });
}

export function notifyBasesBenchReady(
  payload: Omit<BasesReadyEvent, "seq">,
): void {
  const event: BasesReadyEvent = { ...payload, seq: ++renderSeq };
  for (const listener of listeners) {
    listener(event);
  }
}

export interface WaitForBasesOptions {
  minRows?: number;
  maxRows?: number;
  viewType?: string;
  viewName?: string;
  afterSeq?: number;
}

export function waitForBasesReady(
  targetPath: string,
  timeoutMs: number,
  options: WaitForBasesOptions = {},
): Promise<BasesReadyEvent> {
  const { promise, resolve, reject } = Promise.withResolvers<BasesReadyEvent>();
  const {
    minRows = 0,
    maxRows = Number.POSITIVE_INFINITY,
    viewType,
    viewName,
    afterSeq = 0,
  } = options;

  const cleanup = () => {
    clearTimeout(timer);
    listeners.delete(onReady);
  };

  const timer = setTimeout(() => {
    cleanup();
    reject(new Error(`bases view ${targetPath} did not settle in time`));
  }, timeoutMs);

  const onReady: ReadyListener = (event) => {
    if (event.seq <= afterSeq) return;
    if (event.path !== targetPath) return;
    if (event.rowCount < minRows || event.rowCount > maxRows) return;
    if (viewType && event.viewType !== viewType) return;
    if (viewName && event.viewName !== viewName) return;
    cleanup();
    resolve(event);
  };

  listeners.add(onReady);
  return promise;
}
