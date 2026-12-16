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
 * (tab activation, moves, dock expand/collapse — the workspace bumps its
 * change version for all of them), leaf state changes (pin, view state),
 * and the leaf's own `hidden` flag (stacked-tab windowing) on its stable
 * container element. The sidedock ancestor is deliberately not observed:
 * it changes when the leaf is reparented into/between docks, which a
 * one-shot `closest(".mod-sidedock")` observer captured at subscribe time
 * would miss — the workspace subscription covers every reparenting.
 */
export function subscribeLeafVisibility(
  leaf: LeafVisibilityLike | null | undefined,
  subscribeLayout: ((listener: () => void) => () => void) | null,
  listener: () => void,
): () => void {
  const offs: Array<() => void> = [];
  const runtime = getAppRuntime();
  const layoutSub =
    subscribeLayout ??
    (runtime ? (cb: () => void) => runtime.workspace.subscribe(cb) : null);
  if (layoutSub) offs.push(layoutSub(listener));
  if (leaf?.onDidChange) offs.push(toUnsubscribe(leaf.onDidChange(listener)));
  const containerEl = leaf?.containerEl;
  if (containerEl && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(listener);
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
