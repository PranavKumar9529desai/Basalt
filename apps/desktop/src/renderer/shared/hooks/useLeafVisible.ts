import { useCallback, useSyncExternalStore } from "react";

/**
 * Structural slice of a workspace leaf the visibility subscription reads.
 * `onDidChangeVisibility` follows the `@workspace/utils` `Event<void>` shape
 * (returns a disposable) or a plain unsubscribe function.
 */
export interface LeafVisibilityLike {
  isVisible(): boolean;
  onDidChangeVisibility?: (listener: () => void) => unknown;
}

function toUnsubscribe(result: unknown): () => void {
  if (typeof result === "function") return result as () => void;
  if (
    result !== null &&
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose: () => void }).dispose();
  }
  return () => {};
}

/** Subscribe to the leaf's own visibility transition emitter. */
export function subscribeLeafVisibility(
  leaf: LeafVisibilityLike | null | undefined,
  listener: () => void,
): () => void {
  if (!leaf?.onDidChangeVisibility) return () => {};
  return toUnsubscribe(leaf.onDidChangeVisibility(listener));
}

/** Reactive `leaf.isVisible()`: re-reads on the leaf's visibility event. */
export function useLeafVisible(
  leaf: LeafVisibilityLike | null | undefined,
): boolean {
  const subscribe = useCallback(
    (listener: () => void) => subscribeLeafVisibility(leaf, listener),
    [leaf],
  );
  return useSyncExternalStore(
    subscribe,
    () => (leaf ? leaf.isVisible() : true),
    () => true,
  );
}
