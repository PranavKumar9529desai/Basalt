/**
 * Outgoing-link cache shared by the dock panel and any surface that needs a
 * note's outgoing links. Keyed by source path because the host resolves them
 * per note; the cache is bounded so opening thousands of notes stays a small
 * map. Mirrors the backlinks store's eviction and invalidation contract.
 */
import { expectSuccess, queries } from "@workspace/platform";
import { SingleFlight } from "@workspace/utils";
import { create } from "zustand";
import type { OutgoingLinkEntry } from "../vault/types";

/** Oldest path is dropped once the cache would exceed this many notes. */
const MAX_CACHED_PATHS = 64;

/**
 * The batch fields this store reads. Structurally compatible with the shared
 * `VaultChangeBatchView`; declared here because features may not import
 * `shared/` (basalt/no-upward-layer-imports).
 */
export interface OutgoingLinksChangeBatch {
  generation: number;
  truncated: boolean;
  needsLinkRefresh: boolean;
}

interface OutgoingLinksState {
  byPath: Record<string, OutgoingLinkEntry[]>;
  /** Paths with an in-flight ensure, and paths whose last read failed. */
  pending: Record<string, boolean>;
  failed: Record<string, boolean>;
  /** Bumped on every vault batch so the unlinked-mention scan can re-run. */
  revision: number;
  /** Load the outgoing links for `path` unless they are already cached. */
  ensure: (path: string) => Promise<void>;
  /** Drop every cached note; the next `ensure` re-derives it. */
  invalidateAll: () => void;
  apply: (batch: OutgoingLinksChangeBatch) => void;
  reset: () => void;
}

const flight = new SingleFlight<OutgoingLinkEntry[]>();

/** Publication order, oldest first. Kept next to the record so the cap is O(1). */
let order: string[] = [];
/** Bumped on invalidate/reset: a stale response cannot repopulate the cache. */
let epoch = 0;
let lastGeneration: number | null = null;

function publish(path: string, entries: OutgoingLinkEntry[]): void {
  order = order.filter((cached) => cached !== path);
  order.push(path);

  const evicted: string[] = [];
  while (order.length > MAX_CACHED_PATHS) {
    const oldest = order.shift();
    if (oldest !== undefined) evicted.push(oldest);
  }

  useOutgoingLinksStore.setState((state) => {
    const byPath: Record<string, OutgoingLinkEntry[]> = {
      ...state.byPath,
      [path]: entries,
    };
    const pending = { ...state.pending, [path]: false };
    const failed = { ...state.failed, [path]: false };
    for (const cached of evicted) {
      delete byPath[cached];
      delete pending[cached];
      delete failed[cached];
    }
    return { byPath, pending, failed };
  });
}

export const useOutgoingLinksStore = create<OutgoingLinksState>()((set) => ({
  byPath: {},
  pending: {},
  failed: {},
  revision: 0,

  ensure: (path) => {
    if (!path) return Promise.resolve();
    if (useOutgoingLinksStore.getState().byPath[path]) return Promise.resolve();

    const requestEpoch = epoch;
    set((state) => ({
      pending: { ...state.pending, [path]: true },
      failed: { ...state.failed, [path]: false },
    }));
    return flight
      .do(path, () => queries.get_outgoing_links({ path }).then(expectSuccess))
      .then((entries) => {
        if (requestEpoch !== epoch) return;
        publish(path, entries);
      })
      .catch((error: unknown) => {
        // Leave the path uncached: the next `ensure` retries instead of
        // showing an empty result that looks like "no outgoing links".
        console.error(
          `[outgoing-links] get_outgoing_links failed for ${path}:`,
          error,
        );
        if (requestEpoch === epoch) {
          set((state) => ({
            pending: { ...state.pending, [path]: false },
            failed: { ...state.failed, [path]: true },
          }));
        }
      });
  },

  invalidateAll: () => {
    epoch += 1;
    order = [];
    flight.clear();
    set({ byPath: {}, pending: {}, failed: {} });
  },

  apply: (batch) => {
    useOutgoingLinksStore.setState((state) => ({
      revision: state.revision + 1,
    }));
    const generationChanged =
      lastGeneration !== null && batch.generation !== lastGeneration;
    lastGeneration = batch.generation;

    if (generationChanged) {
      useOutgoingLinksStore.getState().reset();
      return;
    }
    if (batch.truncated || batch.needsLinkRefresh) {
      useOutgoingLinksStore.getState().invalidateAll();
    }
  },

  reset: () => {
    epoch += 1;
    order = [];
    flight.clear();
    lastGeneration = null;
    set({ byPath: {}, pending: {}, failed: {} });
  },
}));
