/** Side-dock width bounds, matching the recovered Obsidian contract. */
export const DOCK_COLLAPSE_THRESHOLD_PX = 50;
export const DOCK_MIN_WIDTH_PX = 200;

/** Obsidian caps a side dock at 80% of the workspace width. */
const FRAME_MAX_RATIO = 0.8;

export function maxDockWidth(
  frameWidth: number,
  minWidth = DOCK_MIN_WIDTH_PX,
): number {
  return Math.max(minWidth, Math.round(frameWidth * FRAME_MAX_RATIO));
}

export function clampDockWidth(
  width: number,
  frameWidth: number,
  minWidth = DOCK_MIN_WIDTH_PX,
): number {
  const max = maxDockWidth(frameWidth, minWidth);
  return Math.min(Math.max(Math.round(width), minWidth), max);
}

/** The viewport is the frame: no ancestor establishes a narrower workspace box. */
export function currentFrameWidth(): number {
  if (typeof document === "undefined") return DOCK_MIN_WIDTH_PX;
  return document.documentElement.clientWidth || DOCK_MIN_WIDTH_PX;
}
