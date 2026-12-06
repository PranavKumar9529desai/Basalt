import { useEffect, useRef, useState } from "react";
import type { PreviewLruCache } from "../lib/preview-cache";

export interface CachedPreviewOptions<T> {
  cache: PreviewLruCache<T | null>;
  load: () => Promise<T | null>;
  debounceMs?: number;
  label: string;
  errorMessage: string;
  emptyMessage?: string;
}

export interface CachedPreviewResult<T> {
  value: T | null;
  loading: boolean;
  error: string | null;
}

export function useCachedPreview<T>(
  key: string,
  {
    cache,
    load,
    debounceMs = 50,
    label,
    errorMessage,
    emptyMessage,
  }: CachedPreviewOptions<T>,
): CachedPreviewResult<T> {
  const [value, setValue] = useState<T | null>(() =>
    cache.has(key) ? (cache.get(key) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(() => !cache.has(key));
  const [error, setError] = useState<string | null>(() =>
    cache.has(key) && (cache.get(key) ?? null) === null ? (emptyMessage ?? null) : null,
  );

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (cache.has(key)) {
      const cached = cache.get(key) ?? null;
      setValue(cached);
      setLoading(false);
      setError(cached === null ? (emptyMessage ?? null) : null);
      return;
    }

    setLoading(true);
    setError(null);

    let cancelled = false;
    const run = async () => {
      try {
        const result = await loadRef.current();
        if (cancelled) return;
        cache.set(key, result);
        if (result === null) {
          setValue(null);
          setError(emptyMessage ?? null);
        } else {
          setValue(result);
          setError(null);
        }
      } catch (e) {
        if (cancelled) return;
        console.error(`Failed to load ${label} preview for ${key}:`, e);
        setValue(null);
        setError(errorMessage);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    if (debounceMs <= 0) {
      void run();
      return () => {
        cancelled = true;
      };
    }

    const timer = setTimeout(() => {
      void run();
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, cache, debounceMs, label, errorMessage, emptyMessage]);

  return { value, loading, error };
}
