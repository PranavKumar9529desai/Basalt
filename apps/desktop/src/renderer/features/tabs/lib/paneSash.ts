import {
  createSashInteraction,
  type SashFrameScheduler,
  type SashOrientation,
} from "@workspace/ui/lib/sashInteraction";
import { MIN_PANE_FRACTION, normalizeSplitSizes } from "./layoutTree";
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
    // Painted shares go through the same normalizer as SplitPane, so a saved
    // sub-minimum request shows at its display size rather than as a sliver.
    const display = normalizeSplitSizes(fractions);
    const total = display.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return;
    const children = Array.from(container.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.hasAttribute("data-split-child"),
    );
    children.forEach((child, index) => {
      const share = display[index];
      if (typeof share === "number" && Number.isFinite(share)) {
        child.style.flex = `${(share / total) * 100} 1 0%`;
      }
    });
  };

  const setActive = (active: boolean) => {
    if (active) handle.setAttribute("data-sash-active", "true");
    else handle.removeAttribute("data-sash-active");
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
      setActive(true);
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
      // The frame shows the clamped share, but the saved split keeps the size
      // the user asked for so a narrow window cannot overwrite it.
      pending = result.requested;
      applyFractions(result.display);
    },
    onEnd: () => {
      setActive(false);
      if (pending) commit(pending);
      pending = null;
      startFractions = null;
    },
    onCancel: () => {
      setActive(false);
      applyFractions(startFractions ?? getFractions());
      pending = null;
      startFractions = null;
    },
    onReset: () => {
      setActive(false);
      const fractions = [...getFractions()];
      const pair = fractions[sashIndex] + fractions[sashIndex + 1];
      if (!Number.isFinite(pair) || pair <= 0) return;
      fractions[sashIndex] = pair / 2;
      fractions[sashIndex + 1] = pair / 2;
      applyFractions(fractions);
      commit(fractions);
    },
  });

  return () => {
    sash.dispose();
    setActive(false);
  };
}
