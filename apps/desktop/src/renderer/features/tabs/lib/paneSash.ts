import {
  createSashInteraction,
  type SashFrameScheduler,
  type SashOrientation,
} from "@workspace/ui/lib/sashInteraction";
import { MIN_PANE_FRACTION } from "./layoutTree";
import {
  resizeFractions,
  type ResizePolicy,
} from "../store/core/resizeGeometry";

/** Pane splits keep relative sizes: the minimum is a fraction, not a pixel width. */
const PANE_RESIZE_POLICY: ResizePolicy = {
  mode: "relative",
  minSize: MIN_PANE_FRACTION,
  collapsible: false,
};

export interface PaneSashOptions {
  handle: HTMLElement;
  container: HTMLElement;
  orientation: SashOrientation;
  sashIndex: number;
  label?: string;
  getFractions: () => number[];
  commit: (fractions: number[]) => void;
  frameScheduler?: SashFrameScheduler;
}

/**
 * Thin adapter between the shared sash interaction and a pane split. Pointer
 * movement only mutates the adjacent flex styles; the fraction snapshot is
 * committed once on release. Escape restores the snapshot without a write.
 */
export function attachPaneSash(options: PaneSashOptions): () => void {
  const {
    handle,
    container,
    orientation,
    sashIndex,
    label,
    getFractions,
    commit,
    frameScheduler,
  } = options;
  let startFractions: number[] | null = null;
  let pending: number[] | null = null;
  // The interaction emits deltas per frame, while the geometry rule measures
  // each drag from its start snapshot; accumulating here keeps a slow drag
  // (several frames) equivalent to one fast drag.
  let travelled = 0;

  const applyFractions = (fractions: number[]) => {
    const total = fractions.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return;
    const children = Array.from(container.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.hasAttribute("data-split-child"),
    );
    children.forEach((child, index) => {
      const share = fractions[index];
      if (typeof share === "number" && Number.isFinite(share)) {
        child.style.flex = `${(share / total) * 100} 1 0%`;
      }
    });
  };

  const containerSize = () => {
    const rect = container.getBoundingClientRect();
    return orientation === "vertical" ? rect.width : rect.height;
  };

  const sash = createSashInteraction(handle, {
    orientation,
    label,
    frameScheduler,
    onStart: () => {
      startFractions = [...getFractions()];
      pending = null;
      travelled = 0;
    },
    onChange: (delta) => {
      travelled += orientation === "vertical" ? delta.dx : delta.dy;
      const result = resizeFractions({
        fractions: startFractions ?? getFractions(),
        sashIndex,
        delta: travelled,
        containerSize: containerSize(),
        policy: PANE_RESIZE_POLICY,
      });
      // Displayed fractions carry the documented constraint (sum one, minimum
      // honored); requested fractions are for surfaces a narrow frame clamps,
      // which does not apply to a pane split.
      pending = result.display;
      applyFractions(result.display);
    },
    onEnd: () => {
      if (pending) commit(pending);
      pending = null;
      startFractions = null;
    },
    onCancel: () => {
      applyFractions(startFractions ?? getFractions());
      pending = null;
      startFractions = null;
    },
    onReset: () => {
      const fractions = [...getFractions()];
      const pair = fractions[sashIndex] + fractions[sashIndex + 1];
      if (!Number.isFinite(pair) || pair <= 0) return;
      fractions[sashIndex] = pair / 2;
      fractions[sashIndex + 1] = pair / 2;
      applyFractions(fractions);
      commit(fractions);
    },
  });

  return () => sash.dispose();
}
