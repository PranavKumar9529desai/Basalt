//! Force-slider curve. Obsidian's force sliders are exponential: the number it
//! persists is a *slider position*, and the sim receives `c0(position, 0.01)`
//! (`recovered/modules/entry.js:166960`). Our defaults were copied from that
//! persisted number but fed to a linear map, so the default centring came out
//! ~5x stronger than Obsidian's.

/** Curve parameter Obsidian passes for the centre and link sliders. */
const SLIDER_CURVE = 0.01;

/**
 * Obsidian `c0(e, t) = (t^(1-e) - t) / (1 - t)`: slider position → force value.
 * 0 → 0, 1 → 1, and 0.518 → 0.1 (Obsidian's default centre force).
 */
export function sliderForce(position: number): number {
  const v = Math.min(1, Math.max(0, position));
  return (Math.pow(SLIDER_CURVE, 1 - v) - SLIDER_CURVE) / (1 - SLIDER_CURVE);
}

/** Centre gravity from the slider position (Obsidian's default 0.518 → 0.1). */
export function centerGravity(position: number): number {
  return sliderForce(position);
}

/** Link strength from the slider position (1.0 at the top, Obsidian's default). */
export function linkStrength(position: number): number {
  return sliderForce(position);
}

/**
 * Repulsion coefficient. Obsidian's worker receives `slider ** 3` for a 0..20
 * slider and this sim's `repulsion` is 1000 at the default 10, so the curve is
 * `1000 * (slider / 10) ** 3` — equal at every position, just rescaled.
 */
export function repelForce(position: number): number {
  return 1000 * Math.pow(Math.max(0, position) / 10, 3);
}
