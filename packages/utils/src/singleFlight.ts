/**
 * SingleFlight coalesces concurrent identical async requests into a single execution.
 * Adapted from Go's `golang.org/x/sync/singleflight` and VS Code's `TaskSequentializer`.
 *
 * Prevents redundant in-flight reads, queries, and network roundtrips:
 * If 5 components or Markdown query blocks request the same note or Dataview task query
 * simultaneously, only 1 Tauri IPC request is dispatched. All 5 callers await the same Promise.
 */
export class SingleFlight<T> {
  private _map = new Map<string, Promise<T>>();

  /**
   * The number of currently in-flight requests.
   */
  get inFlightCount(): number {
    return this._map.size;
  }

  /**
   * Executes `fn` unless an execution with `key` is already in flight.
   * Concurrent callers share the same Promise.
   * When the Promise settles (resolves or rejects), the key is automatically evicted.
   */
  do(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this._map.get(key);
    if (existing) {
      return existing;
    }

    let promise: Promise<T>;
    try {
      promise = fn();
    } catch (err) {
      return Promise.reject(err);
    }

    const wrapped = promise.finally(() => {
      if (this._map.get(key) === wrapped) {
        this._map.delete(key);
      }
    });

    this._map.set(key, wrapped);
    return wrapped;
  }

  /**
   * True if an execution for `key` is actively in flight.
   */
  isExecuting(key: string): boolean {
    return this._map.has(key);
  }

  /**
   * Forcibly evicts a key from the flight map so future calls initiate a fresh execution.
   */
  forget(key: string): void {
    this._map.delete(key);
  }

  /**
   * Evicts all active flight entries.
   */
  clear(): void {
    this._map.clear();
  }
}
