import { MIN_PANE_FRACTION, normalizeSplitSizes } from "../../lib/layoutTree";

/** Smallest fraction the store accepts, so an overdragged request still lands. */
const POSITIVE_EPSILON = Number.EPSILON;

const persistable = (fractions: number[]): number[] =>
  fractions.map((fraction) =>
    Number.isFinite(fraction) && fraction > 0 ? fraction : POSITIVE_EPSILON,
  );

/** The unit a resize policy's sizes and bounds are expressed in. */
export type ResizeMode = "relative" | "pixel";

/** Data-only constraints a sash adapter supplies for its surface. */
export interface ResizePolicy {
  mode: ResizeMode;
  minSize: number;
  maxSize?: number;
  collapsible: boolean;
  collapseThreshold?: number;
}

export interface ResizeFractionsInput {
  /** Current partition fractions, summing to one. */
  fractions: number[];
  /** Divider between `fractions[index]` and `fractions[index + 1]`. */
  sashIndex: number;
  /** Pointer movement in pixels along the split axis. */
  delta: number;
  /** Container extent in pixels along the split axis. */
  containerSize: number;
  policy: ResizePolicy;
}

export interface ResizeFractionsResult {
  /** Post-constraint fractions for display; sums to one. */
  display: number[];
  /** Pre-constraint fractions for persistence; the size the user asked for. */
  requested: number[];
}

/**
 * Pure resize rule shared by pane, dock and dock-group sashes. The requested
 * fractions carry the drag intent even when a narrow frame clamps what can be
 * shown; the displayed fractions go through the existing split normalizer, so
 * the only minimum fraction in the layout is `MIN_PANE_FRACTION` (ADR-043).
 */
export function resizeFractions({
  fractions,
  sashIndex,
  delta,
  containerSize,
  policy,
}: ResizeFractionsInput): ResizeFractionsResult {
  const usable =
    fractions.length >= 2 &&
    Number.isInteger(sashIndex) &&
    sashIndex >= 0 &&
    sashIndex < fractions.length - 1 &&
    containerSize > 0 &&
    fractions.every((fraction) => Number.isFinite(fraction) && fraction > 0);
  if (!usable) {
    return {
      display: normalizeSplitSizes(fractions),
      requested: [...fractions],
    };
  }

  const toFraction = (size: number): number =>
    policy.mode === "pixel" ? size / containerSize : size;

  const deltaFraction = delta / containerSize;
  const requested = [...fractions];
  requested[sashIndex] += deltaFraction;
  requested[sashIndex + 1] -= deltaFraction;

  // A non-collapsible surface keeps its minimum fraction even when an
  // overdrag makes the requested fraction negative; only a real threshold
  // can put a surface into the collapsed branch.
  const collapseThreshold = policy.collapsible
    ? policy.collapseThreshold
    : undefined;
  const collapseFraction =
    collapseThreshold !== undefined ? toFraction(collapseThreshold) : 0;
  const firstBelow =
    collapseThreshold !== undefined && requested[sashIndex] < collapseFraction;
  const secondBelow =
    collapseThreshold !== undefined &&
    requested[sashIndex + 1] < collapseFraction;
  if (firstBelow || secondBelow) {
    const collapseIndex =
      firstBelow &&
      (!secondBelow || requested[sashIndex] <= requested[sashIndex + 1])
        ? sashIndex
        : sashIndex + 1;
    const survivorTotal = requested.reduce(
      (sum, fraction, index) =>
        index === collapseIndex ? sum : sum + fraction,
      0,
    );
    return {
      display: requested.map((fraction, index) =>
        index === collapseIndex ? 0 : fraction / survivorTotal,
      ),
      requested: persistable(requested),
    };
  }

  const minFraction = Math.max(MIN_PANE_FRACTION, toFraction(policy.minSize));
  const maxFraction =
    policy.maxSize === undefined ? 1 : Math.min(1, toFraction(policy.maxSize));
  const first = fractions[sashIndex];
  const second = fractions[sashIndex + 1];
  const roomToGrow = Math.max(
    0,
    Math.min(maxFraction - first, second - minFraction),
  );
  const roomToShrink = Math.max(
    0,
    Math.min(maxFraction - second, first - minFraction),
  );
  const boundedDelta = Math.max(
    -roomToShrink,
    Math.min(roomToGrow, deltaFraction),
  );
  const bounded = [...fractions];
  bounded[sashIndex] += boundedDelta;
  bounded[sashIndex + 1] -= boundedDelta;

  return {
    display: normalizeSplitSizes(bounded),
    requested: persistable(requested),
  };
}
