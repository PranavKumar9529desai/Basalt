/**
 * Minimal vanilla observable store replacing Zustand in first-party code.
 * Supports `getState`, functional/partial `setState`, and `subscribe` with
 * an optional selector (two-arg overload); no React dependency.
 */
export type StoreListener<T> = (state: T, previous: T) => void;

export interface VanillaStore<T extends object> {
  getState(): T;
  setState(
    partial: Partial<T> | ((state: T) => Partial<T> | null | undefined),
  ): void;
  subscribe(listener: StoreListener<T>): () => void;
  subscribe<S>(
    selector: (state: T) => S,
    listener: (selected: S, previous: S) => void,
  ): () => void;
}

export function createVanillaStore<T extends object>(
  initializer: (
    set: (partial: Partial<T> | ((state: T) => Partial<T>)) => void,
    get: () => T,
  ) => T,
): VanillaStore<T> {
  const listeners = new Set<StoreListener<T>>();
  let state: T;

  const get = (): T => state;
  const set = (
    partial: Partial<T> | ((current: T) => Partial<T>),
  ): void => {
    const previous = state;
    const patch = typeof partial === "function" ? partial(previous) : partial;
    if (!patch) return;
    state = { ...state, ...patch };
    for (const listener of Array.from(listeners)) listener(state, previous);
  };

  state = initializer(set, get);

  return {
    getState: get,
    setState: set,
    subscribe(
      listenerOrSelector: StoreListener<T> | ((state: T) => unknown),
      selectorListener?: (selected: unknown, previous: unknown) => void,
    ) {
      if (typeof selectorListener === "function") {
        const selector = listenerOrSelector as (state: T) => unknown;
        let selected = selector(state);
        const listener: StoreListener<T> = (next) => {
          const nextSelected = selector(next);
          if (Object.is(nextSelected, selected)) return;
          const prevSelected = selected;
          selected = nextSelected;
          selectorListener(nextSelected, prevSelected);
        };
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }
      const listener = listenerOrSelector as StoreListener<T>;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
