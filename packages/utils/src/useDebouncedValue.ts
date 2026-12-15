import { useEffect, useState } from "react";
import { createDebouncer } from "./scheduler";

/** Trailing-edge debounced mirror of `value` (search-input pattern). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const debouncer = createDebouncer(() => setDebounced(value), delayMs);
    debouncer.schedule();
    return () => debouncer.dispose();
  }, [value, delayMs]);
  return debounced;
}
