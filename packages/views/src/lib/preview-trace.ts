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
const cacheResets = new Set<() => void>();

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

/**
 * Registers a cache-reset callback invoked by `resetAllPreviewCaches()`
 * before cold benchmark iterations.
 */
export function registerPreviewCacheReset(reset: () => void): () => void {
  cacheResets.add(reset);
  return () => {
    cacheResets.delete(reset);
  };
}

/**
 * Clears all registered preview caches (content, parsed models, SVGs, editor states).
 */
export function resetAllPreviewCaches(): void {
  for (const reset of cacheResets) {
    reset();
  }
}
