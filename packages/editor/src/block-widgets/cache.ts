const clearers = new Set<() => void>();

/**
 * FIFO-bounded cache for editor-rendered content.
 *
 * ponytail: FIFO rather than LRU; bounded memory is the requirement, and
 * true recency tracking is unnecessary for these render caches.
 */
export function createBoundedCache<T>(
  maxEntries: number,
  opts?: { onClear?: () => void; contentKeyed?: boolean },
) {
  const values = new Map<string, T>();
  let version = 0;

  const clear = () => {
    values.clear();
    version += 1;
    opts?.onClear?.();
  };
  // contentKeyed (mermaid SVG, KaTeX HTML) keys on the rendered source, so a
  // vault save can never stale it — skipping the clear stops an unrelated file
  // save re-rendering every diagram. Still bounded by the FIFO cap.
  if (!opts?.contentKeyed) clearers.add(clear);

  return {
    get: (key: string): T | undefined => values.get(key),
    set: (key: string, value: T): void => {
      values.delete(key);
      values.set(key, value);
      if (values.size > maxEntries) {
        const oldest = values.keys().next().value;
        if (oldest !== undefined) values.delete(oldest);
      }
    },
    clear,
    get size() {
      return values.size;
    },
    get version() {
      return version;
    },
  };
}

export function clearEditorCaches(): void {
  for (const clear of clearers) clear();
}
