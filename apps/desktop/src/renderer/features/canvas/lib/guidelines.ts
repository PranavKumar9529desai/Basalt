import type { SnapGuideline } from "../engine/snapping";

export interface GuidelinesState {
  vertical: number | null;
  horizontal: number | null;
  verticalLines?: number[];
  horizontalLines?: number[];
}

export const EMPTY_GUIDELINES: GuidelinesState = Object.freeze({
  vertical: null,
  horizontal: null,
  verticalLines: Object.freeze([]) as unknown as number[],
  horizontalLines: Object.freeze([]) as unknown as number[],
});

export function guidelinesFromSnaps(
  guidelines: readonly SnapGuideline[],
): GuidelinesState {
  const verticalLines: number[] = [];
  const horizontalLines: number[] = [];
  for (const guide of guidelines) {
    if (guide.axis === "x") verticalLines.push(guide.from.x);
    else horizontalLines.push(guide.from.y);
  }
  return {
    vertical: verticalLines[0] ?? null,
    horizontal: horizontalLines[0] ?? null,
    verticalLines,
    horizontalLines,
  };
}
