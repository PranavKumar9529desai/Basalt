import { useCallback, useSyncExternalStore } from "react";
import type { LeafVisibilityLike } from "../types";

/**
 * Reactive `leaf.isVisible()` for feature views: the shell supplies
 * `onVisibilityChange` (workspace/layout subscription) through props, so the
 * import direction stays features → packages (ADR-0139). Without it the
 * value is read at render time only.
 */
export function useVisibleLeaf(
  leaf: LeafVisibilityLike | null | undefined,
): boolean {
  const subscribe = useCallback(
    (listener: () => void) =>
      leaf?.onVisibilityChange ? leaf.onVisibilityChange(listener) : () => {},
    [leaf],
  );
  return useSyncExternalStore(
    subscribe,
    () => (leaf ? leaf.isVisible() : true),
    () => true,
  );
}
