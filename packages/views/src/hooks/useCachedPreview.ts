import { useEffect, useRef, useState } from "react";

const CACHE_MAX = 50;

export interface CachedPreviewOptions<T> {
  cache: Map<string, T>;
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
  const [value, setValue] = useState<T | null>(() => cache.get(key) ?? null);
  const [loading, setLoading] = useState<boolean>(() => !cache.has(key));
  const [error, setError] = useState<string | null>(null);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const cached = cache.get(key);
    if (cached !== undefined) {
      setValue(cached);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await loadRef.current();
        if (cancelled) return;
        if (result === null) {
          setValue(null);
          setError(emptyMessage ?? null);
        } else {
          if (cache.size >= CACHE_MAX) {
            const first = cache.keys().next().value;
            if (first !== undefined) cache.delete(first);
          }
          cache.set(key, result);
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
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, cache, debounceMs, label, errorMessage, emptyMessage]);

  return { value, loading, error };
}
