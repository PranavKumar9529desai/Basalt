import type { IDisposable } from "./disposable";

/**
 * An Event is a subscription function that accepts a listener callback
 * and returns an IDisposable to cleanly unsubscribe.
 *
 * Plugs directly into DisposableStore and useDisposables():
 * @example
 * disposables.add(myService.onDidChange(data => console.log(data)));
 */
export type Event<T> = (listener: (e: T) => void) => IDisposable;

/**
 * Typed event emitter adapted from VS Code and Obsidian.
 *
 * Guarantees:
 * - Deterministic FIFO delivery.
 * - Mutation isolation: subscribing or unsubscribing inside a listener does not corrupt iteration.
 * - Exception isolation: a throwing listener never aborts remaining listeners.
 * - Auto-disposable: every subscription returns an IDisposable.
 */
export class Emitter<T = void> implements IDisposable {
  private _listeners = new Set<(e: T) => void>();
  private _disposed = false;

  get isDisposed(): boolean {
    return this._disposed;
  }

  get size(): number {
    return this._listeners.size;
  }

  /**
   * The public subscription surface. Expose this as a property or getter on your service.
   */
  readonly event: Event<T> = (listener: (e: T) => void): IDisposable => {
    if (this._disposed) {
      return { dispose: () => {} };
    }

    this._listeners.add(listener);

    return {
      dispose: () => {
        this._listeners.delete(listener);
      },
    };
  };

  /**
   * Fires the event, invoking all registered listeners with `data`.
   */
  fire(data: T): void {
    if (this._disposed || this._listeners.size === 0) return;

    // Snapshot listeners to isolate against mutations during iteration
    const snapshot = Array.from(this._listeners);

    for (const listener of snapshot) {
      // Check if listener was removed by an earlier listener in this same tick
      if (this._listeners.has(listener)) {
        try {
          listener(data);
        } catch (err) {
          console.error("[Emitter] Uncaught listener error:", err);
        }
      }
    }
  }

  /**
   * Cleans up all listeners and seals the emitter.
   */
  dispose(): void {
    this._disposed = true;
    this._listeners.clear();
  }
}
