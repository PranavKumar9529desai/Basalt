import { useCallback, useSyncExternalStore } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";

/**
 * Structural slice of a workspace leaf the visibility subscription reads.
 * `onDidChange` follows the `@workspace/utils` `Event<void>` shape (returns a
 * disposable) or a plain unsubscribe function.
 */
export interface LeafVisibilityLike {
  isVisible(): boolean;
  containerEl?: HTMLElement;
  onDidChange?: (listener: () => void) => unknown;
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

/**
 * Subscribe to every signal that can flip `leaf.isVisible()`: layout changes
 * (tab activation, moves), leaf state changes (pin, view state), and the DOM
 * restyle a dock collapse/expand performs without bumping the workspace
 * version — the sidedock ancestor's `mod-collapsed` class and the leaf's
 * `hidden` flag (stacked-tab windowing).
 */
export function subscribeLeafVisibility(
  leaf: LeafVisibilityLike | null | undefined,
  subscribeLayout: ((listener: () => void) => () => void) | null,
  listener: () => void,
): () => void {
  const offs: Array<() => void> = [];
  if (subscribeLayout) offs.push(subscribeLayout(listener));
  if (leaf?.onDidChange) offs.push(toUnsubscribe(leaf.onDidChange(listener)));
  const containerEl = leaf?.containerEl;
  if (containerEl && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(listener);
    const sidedock = containerEl.closest(".mod-sidedock");
    if (sidedock) {
      observer.observe(sidedock, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }
    observer.observe(containerEl, {
      attributes: true,
      attributeFilter: ["hidden", "class"],
    });
    offs.push(() => observer.disconnect());
  }
  return () => {
    for (const off of offs) off();
  };
}

/**
 * Reactive `leaf.isVisible()`: re-reads on tab switches, dock
 * collapse/expand and leaf moves, so a view pulls exactly when it becomes
 * visible again (ADR-0139 pull-on-visible-view).
 */
export function useLeafVisible(
  leaf: LeafVisibilityLike | null | undefined,
): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const runtime = getAppRuntime();
      return subscribeLeafVisibility(
        leaf,
        runtime ? (cb) => runtime.workspace.subscribe(cb) : null,
        listener,
      );
    },
    [leaf],
  );
  return useSyncExternalStore(
    subscribe,
    () => (leaf ? leaf.isVisible() : true),
    () => true,
  );
}
