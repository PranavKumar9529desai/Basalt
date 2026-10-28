import { useEffect, useState } from "react";

export interface IDisposable {
  dispose(): void;
}

export type DisposableLike = { dispose(): void } | (() => void);

export type DisposableItem =
  | DisposableLike
  | Promise<DisposableLike | void>
  | null
  | undefined;

/**
 * Turns a cleanup function into an IDisposable object.
 */
export function toDisposable(fn: () => void): IDisposable {
  return { dispose: fn };
}

/**
 * Production-grade DisposableStore inspired by VS Code and HeadlessUI.
 *
 * Solves the desktop React / Tauri lifecycle problem:
 * - Synchronous cleanup functions: `() => void`
 * - Disposable objects: `{ dispose(): void }`
 * - Asynchronous unlisteners (e.g. Tauri `listen()` returning `Promise<UnlistenFn>`):
 *   automatically handles the unmount-before-resolve race condition without boilerplate.
 * - DOM event listener helper: `addEventListener(target, type, listener, options)`
 * - Safe error handling: one throwing cleanup never halts remaining cleanups.
 * - LIFO execution order: dependencies clean up before their dependents.
 */
export class DisposableStore implements IDisposable {
  private _items = new Set<() => void>();

  /**
   * The number of currently registered disposable items.
   */
  get size(): number {
    return this._items.size;
  }

  /**
   * Register a cleanup function, an IDisposable object, OR a Promise (such as Tauri's `listen()`).
   * Returns a function that disposes this specific item early if called.
   */
  add(item: DisposableItem): () => void {
    if (!item) return () => {};

    // 1. Handle Tauri Promises: Promise<UnlistenFn> or Promise<IDisposable>
    if (item instanceof Promise) {
      let cancelled = false;
      let resolvedCleanup: (() => void) | null = null;

      const disposeEntry = () => {
        cancelled = true;
        if (resolvedCleanup) {
          resolvedCleanup();
          resolvedCleanup = null;
          this._items.delete(disposeEntry);
        }
      };

      this._items.add(disposeEntry);

      item
        .then((unlisten) => {
          if (!unlisten) return;
          const cleanupFn =
            typeof unlisten === "function"
              ? unlisten
              : () => unlisten.dispose();

          if (cancelled) {
            // Store or entry was disposed while the promise was in-flight:
            // clean up immediately to prevent an orphaned IPC listener leak.
            cleanupFn();
            this._items.delete(disposeEntry);
          } else {
            resolvedCleanup = cleanupFn;
          }
        })
        .catch((err) => {
          console.error("Failed to resolve disposable promise:", err);
          this._items.delete(disposeEntry);
        });

      return disposeEntry;
    }

    // 2. Handle synchronous functions and IDisposable objects
    const disposeFn = typeof item === "function" ? item : () => item.dispose();
    this._items.add(disposeFn);
    return () => {
      if (this._items.delete(disposeFn)) {
        disposeFn();
      }
    };
  }

  /**
   * Helper to attach a DOM event listener and register its removal on disposal.
   */
  addEventListener<T extends EventTarget, E extends Event = Event>(
    target: T,
    type: string,
    listener: (e: E) => void,
    options?: boolean | AddEventListenerOptions,
  ): () => void {
    const callback = listener as EventListener;
    target.addEventListener(type, callback, options);
    const remove = () => target.removeEventListener(type, callback, options);
    this._items.add(remove);
    return () => {
      if (this._items.delete(remove)) {
        remove();
      }
    };
  }

  /**
   * Helper to set a timer and automatically clear it on disposal.
   */
  setTimeout(callback: () => void, ms?: number): () => void {
    const timer = setTimeout(callback, ms);
    const clear = () => clearTimeout(timer);
    this._items.add(clear);
    return () => {
      if (this._items.delete(clear)) {
        clear();
      }
    };
  }

  /**
   * Flushes and executes all registered cleanups in LIFO order.
   * Drains the store so it is cleanly reusable across React StrictMode mount/remount cycles.
   */
  clear(): void {
    if (this._items.size === 0) return;

    const items = Array.from(this._items).reverse();
    this._items.clear();

    const errors: unknown[] = [];
    for (const dispose of items) {
      try {
        dispose();
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length > 0) {
      console.error(
        "Encountered errors while disposing store:",
        errors.length === 1 ? errors[0] : errors,
      );
    }
  }

  /**
   * Disposes of all registered resources.
   */
  dispose(): void {
    this.clear();
  }
}

/**
 * React hook that manages a DisposableStore bound to the component's lifecycle.
 * Flushes all registered listeners and timers on unmount.
 * Fully compatible with React 18+ StrictMode remount cycles.
 */
export function useDisposables(): DisposableStore {
  const [store] = useState(() => new DisposableStore());

  useEffect(() => {
    return () => {
      store.dispose();
    };
  }, [store]);

  return store;
}
