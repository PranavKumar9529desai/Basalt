import type { PreviewVariant } from "../types/preview";

export type PreviewTraceStage =
  | "load"
  | "parse"
  | "mount"
  | "frame-resize"
  | "settled";

export interface PreviewTraceEvent {
  stage: PreviewTraceStage;
  path: string;
  viewType: string;
  variant: PreviewVariant;
  cached?: boolean;
  durationMs?: number;
  bytes?: number;
  reason?: string;
}

export type PreviewObserver = (event: PreviewTraceEvent) => void;

let activeObserver: PreviewObserver | null = null;

/**
 * Installs a zero-overhead preview lifecycle observer (default `null` in prod).
 * Returns a disposer that clears the observer if it is still active.
 */
export function setPreviewObserver(observer: PreviewObserver | null): () => void {
  activeObserver = observer;
  return () => {
    if (activeObserver === observer) {
      activeObserver = null;
    }
  };
}

/**
 * Emits a preview lifecycle event when an observer is installed.
 */
export function emitPreviewEvent(event: PreviewTraceEvent): void {
  if (activeObserver !== null) {
    activeObserver(event);
  }
}
