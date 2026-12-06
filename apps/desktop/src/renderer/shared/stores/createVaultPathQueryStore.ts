import { SingleFlight } from "@workspace/utils";
import { create, type StoreApi, type UseBoundStore } from "zustand";

/** Oldest path is dropped once the JS mirror would exceed this many notes. */
const DEFAULT_MAX_CACHED_PATHS = 64;

export interface VaultPathQueryChangeBatch {
  generation: number;
  truncated: boolean;
  needsLinkRefresh: boolean;
}

export interface VaultPathQueryState<T> {
  byPath: Record<string, T>;
  pending: Record<string, boolean>;
  failed: Record<string, boolean>;
  revision: number;
  ensure: (path: string) => Promise<void>;
  invalidateAll: () => void;
  apply: (batch: VaultPathQueryChangeBatch) => void;
  reset: () => void;
}

export interface CreateVaultPathQueryStoreOptions<T> {
  name: string;
  query: (path: string) => Promise<T>;
  maxCachedPaths?: number;
  bumpRevisionOnApply?: boolean;
}

/**
 * Factory for path-keyed vault query stores backed by Rust Moka caches.
 * Maintains a small bounded reactive projection (`byPath`, `pending`, `failed`),
 * deduplicates concurrent requests with `SingleFlight`, and invalidates on
 * `vault:changed` link refreshes or vault generation changes.
 */
export function createVaultPathQueryStore<T>(
  options: CreateVaultPathQueryStoreOptions<T>,
): UseBoundStore<StoreApi<VaultPathQueryState<T>>> {
  const maxCachedPaths = options.maxCachedPaths ?? DEFAULT_MAX_CACHED_PATHS;
  const flight = new SingleFlight<T>();
  let order: string[] = [];
  let epoch = 0;
  let lastGeneration: number | null = null;

  const store = create<VaultPathQueryState<T>>()((set) => {
    const publish = (path: string, value: T): void => {
      order = order.filter((cached) => cached !== path);
      order.push(path);

      const evicted: string[] = [];
      while (order.length > maxCachedPaths) {
        const oldest = order.shift();
        if (oldest !== undefined) evicted.push(oldest);
      }

      set((state) => {
        const byPath: Record<string, T> = { ...state.byPath, [path]: value };
        const pending = { ...state.pending, [path]: false };
        const failed = { ...state.failed, [path]: false };
        for (const cached of evicted) {
          delete byPath[cached];
          delete pending[cached];
          delete failed[cached];
        }
        return { byPath, pending, failed };
      });
    };

    const invalidateAll = (): void => {
      epoch += 1;
      order = [];
      flight.clear();
      set({ byPath: {}, pending: {}, failed: {} });
    };

    const reset = (): void => {
      epoch += 1;
      order = [];
      flight.clear();
      lastGeneration = null;
      set({ byPath: {}, pending: {}, failed: {} });
    };

    return {
      byPath: {},
      pending: {},
      failed: {},
      revision: 0,

      ensure: (path) => {
        if (!path) return Promise.resolve();
        if (store.getState().byPath[path] !== undefined) return Promise.resolve();

        const requestEpoch = epoch;
        set((state) => ({
          pending: { ...state.pending, [path]: true },
          failed: { ...state.failed, [path]: false },
        }));
        return flight
          .do(path, () => options.query(path))
          .then((value) => {
            if (requestEpoch !== epoch) return;
            publish(path, value);
          })
          .catch((error: unknown) => {
            console.error(`[${options.name}] query failed for ${path}:`, error);
            if (requestEpoch === epoch) {
              set((state) => ({
                pending: { ...state.pending, [path]: false },
                failed: { ...state.failed, [path]: true },
              }));
            }
          });
      },

      invalidateAll,

      apply: (batch) => {
        if (options.bumpRevisionOnApply) {
          set((state) => ({ revision: state.revision + 1 }));
        }
        const generationChanged =
          lastGeneration !== null && batch.generation !== lastGeneration;
        lastGeneration = batch.generation;

        if (generationChanged) {
          reset();
          return;
        }
        if (batch.truncated || batch.needsLinkRefresh) {
          invalidateAll();
        }
      },

      reset,
    };
  });

  return store;
}
