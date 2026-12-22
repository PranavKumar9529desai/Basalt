import { useMemo } from "react";
import { subscribeLeafVisibility } from "./useLeafVisible";
import type { PanelLeafLike } from "./useLinkPanel";

/** Structural leaf slice feature views consume (no `shared/` import). */
export interface ShellLeafVisibilityLike {
  isVisible(): boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
}

/** Adapt a workspace leaf for a feature view's visibility subscription. */
export function useShellLeafVisibility(
  leaf: PanelLeafLike | null | undefined,
): ShellLeafVisibilityLike | null {
  return useMemo(() => {
    if (!leaf) return null;
    return {
      isVisible: () => leaf.isVisible(),
      onVisibilityChange: (listener) => subscribeLeafVisibility(leaf, listener),
    };
  }, [leaf]);
}
