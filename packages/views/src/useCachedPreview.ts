/**
 * Debounced, LRU-capped preview load — the seam the search modal's document
 * previews (canvas, kanban, drawing) each hand-rolled ~40 lines of:
 * cache probe → debounce → cancelled guard → typed cache with LRU-50 eviction
 * → loading/error state → cleanup. Three copies meant a policy change (the
 * eviction cap, the debounce window, the stale-response guard) had to land
 * three times.
 *
 * Lives in `packages/views` — the layer all three features may import (they
 * may not import each other, AGENTS.md §3) — and stays Tauri-free there by
 * taking its `load` as an injected seam, exactly like `useDocumentModel`'s
 * `persist`. Each caller supplies its own invoke pair.
 *
 * Each caller keeps its OWN `Map` — a canvas and a drawing sharing a path can
 * hold different values, and the per-component types stay separate.
 */
import { useEffect, useRef, useState } from "react";

/** Preview cache cap. Eviction is insertion-order (Map preserves it). */
const CACHE_MAX = 50;

export interface CachedPreviewOptions<T> {
  /** The caller's typed cache, shared across instances of this preview. */
  cache: Map<string, T>;
  /** Load the document for this preview. Resolves `null` when the document
   *  has nothing to render (an empty drawing). */
  load: () => Promise<T | null>;
  /** Debounce before the fetch starts, ms (canvas/kanban 50, drawing 60). */
  debounceMs?: number;
  /** Label prefix for the failure log line. */
  label: string;
  /** Message shown in the pane when the load fails. */
  errorMessage: string;
  /** Message shown when the document renders nothing. */
  emptyMessage?: string;
}

export interface CachedPreviewResult<T> {
  value: T | null;
  loading: boolean;
  error: string | null;
}

/** Whether this key is already cached (drives the initial loading state). */
function isCached<T>(cache: Map<string, T>, key: string): boolean {
  return cache.has(key);
}

/** Insert into the cache, evicting the oldest entry past `CACHE_MAX`. */
function cachePut<T>(cache: Map<string, T>, key: string, value: T): void {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
}

/**
 * Load a document for the preview pane: serve instantly from the cache,
 * otherwise debounce the fetch and keep the result (LRU-50) for next time.
 *
 * A response that arrives after the key changed (or the component unmounted)
 * is dropped — the classic async-preview flicker.
 */
export function useCachedPreview<T>(
  key: string,
  { cache, load, debounceMs = 50, label, errorMessage, emptyMessage }: CachedPreviewOptions<T>,
): CachedPreviewResult<T> {
  const [value, setValue] = useState<T | null>(() => cache.get(key) ?? null);
  const [loading, setLoading] = useState<boolean>(() => !isCached(cache, key));
  const [error, setError] = useState<string | null>(null);

  // The loader closes over render-time state (drawing's theme mode), so hold
  // the latest in a ref: a new identity must not re-arm the debounce. Same
  // pattern as `useDebouncedDocument`'s injected seams.
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    // The component's render-phase cache check is per-render; the effect
    // re-probes because the key may have changed under a live component.
    const cached = cache.get(key);
    if (cached !== undefined) {
      setValue(cached);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const loaded = await loadRef.current();
          if (cancelled) return;
          if (loaded == null) {
            // Nothing to render (empty drawing): not a cacheable success.
            if (emptyMessage) setError(emptyMessage);
            setLoading(false);
            return;
          }
          cachePut(cache, key, loaded);
          setValue(loaded);
          setLoading(false);
        } catch (err) {
          if (cancelled) return;
          console.error(`${label}:`, err);
          setError(errorMessage);
          setLoading(false);
        }
      })();
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, cache, debounceMs, label, errorMessage, emptyMessage]);

  return { value, loading, error };
}
