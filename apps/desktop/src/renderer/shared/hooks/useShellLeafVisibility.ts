import { useMemo } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { subscribeLeafVisibility } from "./useLeafVisible";
import type { PanelLeafLike } from "./useBacklinkPanel";

/** Structural leaf slice feature views consume (no `shared/` import). */
export interface ShellLeafVisibilityLike {
  isVisible(): boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
}

/**
 * Adapt a real workspace leaf for a feature view that may not import
 * `shared/`: visibility reads delegate to the leaf, and the change
 * subscription rides the runtime workspace (tab switches, moves) plus the
 * leaf's own change/DOM signals (dock collapse/expand).
 */
export function useShellLeafVisibility(
  leaf: PanelLeafLike | null | undefined,
): ShellLeafVisibilityLike | null {
  return useMemo(() => {
    if (!leaf) return null;
    return {
      isVisible: () => leaf.isVisible(),
      onVisibilityChange: (listener) => {
        const runtime = getAppRuntime();
        return subscribeLeafVisibility(
          leaf,
          runtime ? (cb) => runtime.workspace.subscribe(cb) : null,
          listener,
        );
      },
    };
  }, [leaf]);
}
