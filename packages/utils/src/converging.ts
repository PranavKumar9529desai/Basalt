import type { IDisposable } from "./disposable";

export interface ConvergingFetchArgs<T> {
  /** Stable identity for diagnostics and in-flight tracing (`tags`, `backlinks:notes/a.md`). */
  key: string;
  /** Read the owning revision; compared before/after each load. */
  revision: () => number;
  /** Pull the current value. Called once, plus once per trailing round. */
  load: () => Promise<T>;
  /** Cancellation predicate, checked before and after every load. */
  isCancelled?: () => boolean;
}

export interface ConvergingResult<T> {
  value: T;
  /** Revision the value corresponds to. */
  revision: number;
}

export interface ConvergingQueriesOptions {
  /** Loads per call, including the initial one. Default 2. */
  maxRounds?: number;
}

/**
 * Lossless "refetch if the data moved while loading" loop.
 *
 * A plain in-flight dedupe (`SingleFlight`) has no epoch: a bump that lands
 * between `load()` starting and resolving would be lost, leaving the view on
 * stale data forever. This runs the load again when the revision changed in
 * that window, bounded by `maxRounds` so a hot writer cannot spin a view.
 *
 * Returns `null` when cancelled before or during a load; the caller then keeps
 * whatever it already rendered.
 */
export class ConvergingQueries implements IDisposable {
  private readonly _maxRounds: number;
  private _disposed = false;

  constructor(options: ConvergingQueriesOptions = {}) {
    this._maxRounds = Math.max(1, Math.floor(options.maxRounds ?? 2));
  }

  get isDisposed(): boolean {
    return this._disposed;
  }

  async fetch<T>(
    args: ConvergingFetchArgs<T>,
  ): Promise<ConvergingResult<T> | null> {
    for (let round = 0; round < this._maxRounds; round += 1) {
      if (this._disposed || args.isCancelled?.()) return null;

      const before = args.revision();
      const value = await args.load();

      if (this._disposed || args.isCancelled?.()) return null;

      const after = args.revision();
      if (after === before) {
        return { value, revision: after };
      }
      // Data moved while loading: one more round, budget permitting. When the
      // budget runs out the last read is returned with the observed revision;
      // the pending change notification refetches.
      if (round === this._maxRounds - 1) {
        return { value, revision: after };
      }
    }
    return null;
  }

  dispose(): void {
    this._disposed = true;
  }
}
