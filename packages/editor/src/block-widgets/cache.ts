export interface BoundedCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  clear(): void;
  readonly size: number;
  readonly version: number;
}

const clearers = new Set<() => void>();

/**
 * FIFO-bounded cache for editor-rendered content.
 *
 * ponytail: FIFO rather than LRU; bounded memory is the requirement, and
 * true recency tracking is unnecessary for these render caches.
 */
export function createBoundedCache<T>(
  maxEntries: number,
  onClear?: () => void,
): BoundedCache<T> {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new Error("maxEntries must be a positive integer");
  }

  const values = new Map<string, T>();
  let version = 0;

  const clear = () => {
    values.clear();
    version += 1;
    onClear?.();
  };
  clearers.add(clear);

  return {
    get: (key) => values.get(key),
    set: (key, value) => {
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
