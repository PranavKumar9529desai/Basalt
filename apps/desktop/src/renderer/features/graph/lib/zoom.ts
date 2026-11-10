//! Wheel → camera intent. Mirrors Obsidian's `GraphRenderer.onWheel`
//! (`recovered/modules/entry.js:147947`): one 120-unit notch multiplies the
//! *target* scale by 1.5, and line/page wheel modes are rescaled to pixels
//! before that exponent is applied.

import { MAX_SCALE, MIN_SCALE } from "./geometry";

/** Scale factor per wheel notch (Obsidian's `1.5 ** (-deltaY / 120)`). */
const WHEEL_ZOOM_BASE = 1.5;
/** Pixel delta that counts as one notch. */
const WHEEL_NOTCH_PX = 120;
/** `WheelEvent.deltaMode` LINE: browsers report ~3 units per notch. */
const LINE_MODE_PX = 40;
/** `WheelEvent.deltaMode` PAGE. */
const PAGE_MODE_PX = 800;

/** Normalize a wheel delta to pixels (DOM_DELTA_LINE / DOM_DELTA_PAGE → px). */
export function wheelPixels(deltaMode: number, delta: number): number {
  if (deltaMode === 1) return delta * LINE_MODE_PX;
  if (deltaMode === 2) return delta * PAGE_MODE_PX;
  return delta;
}

/** Target scale after a wheel delta, clamped to the camera range. */
export function nextZoomScale(targetScale: number, deltaY: number): number {
  const factor = Math.pow(WHEEL_ZOOM_BASE, -deltaY / WHEEL_NOTCH_PX);
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale * factor));
}
