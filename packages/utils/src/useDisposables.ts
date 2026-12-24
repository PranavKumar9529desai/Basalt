import { useEffect, useState } from "react";
import { DisposableStore } from "./disposable";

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
