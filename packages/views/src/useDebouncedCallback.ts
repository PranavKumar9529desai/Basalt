import { useCallback, useEffect, useRef } from "react";

/**
 * Returns a debounced version of `fn` that delays invocation until `ms` has
 * elapsed since the last call. The pending call is cancelled on unmount.
 *
 * Used for keystroke-driven queries (search, quick switcher) where each
 * keystroke resets the timer — only the final keystroke fires the query.
 */
export function useDebouncedCallback<A extends unknown[]>(
  fn: (...args: A) => void,
  ms: number,
): (...args: A) => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  return useCallback(
    (...args: A) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => fnRef.current(...args), ms);
    },
    [ms],
  );
}
