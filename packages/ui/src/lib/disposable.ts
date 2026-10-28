import { useEffect, useRef } from "react";

export type DisposableLike = { dispose(): void } | (() => void);

export interface IDisposable {
  dispose(): void;
}

export function toDisposable(fn: () => void): IDisposable {
  return { dispose: fn };
}

/**
 * VSCode-inspired DisposableStore.
 * Collects cleanup handles (disposables or cleanup functions) and executes
 * them in LIFO (reverse registration) order on `dispose()`.
 */
export class DisposableStore implements IDisposable {
  private _toDispose = new Set<DisposableLike>();
  private _isDisposed = false;

  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Registers a disposable resource or cleanup function.
   * If the store is already disposed, the resource is immediately disposed.
   */
  add<T extends DisposableLike>(item: T): T {
    if (!item) return item;

    if (this._isDisposed) {
      this.disposeItem(item);
      return item;
    }

    this._toDispose.add(item);
    return item;
  }

  /**
   * Disposes all registered items without marking the store permanently disposed.
   */
  clear(): void {
    const items = Array.from(this._toDispose).reverse();
    this._toDispose.clear();
    for (const item of items) {
      this.disposeItem(item);
    }
  }

  /**
   * Disposes all registered items and marks the store permanently disposed.
   */
  dispose(): void {
    if (this._isDisposed) return;
    this._isDisposed = true;
    this.clear();
  }

  private disposeItem(item: DisposableLike): void {
    try {
      if (typeof item === "function") {
        item();
      } else if (typeof item.dispose === "function") {
        item.dispose();
      }
    } catch (err) {
      console.error("Error disposing item:", err);
    }
  }
}

/**
 * React hook that manages a DisposableStore bound to the component's lifecycle.
 * Automatically disposes all registered resources on unmount.
 */
export function useDisposables(): DisposableStore {
  const storeRef = useRef<DisposableStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new DisposableStore();
  }

  useEffect(() => {
    const store = storeRef.current;
    return () => {
      store?.dispose();
    };
  }, []);

  return storeRef.current;
}
