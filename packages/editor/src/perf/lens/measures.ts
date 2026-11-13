/**
 * Measure-site counters — `requestMeasure` is not one behaviour.
 *
 * A measure request from a block widget controller, an image decode, or a CM
 * capability read means different things and has different fixes. The existing
 * probe counts them as one global number; this splits the four call sites that
 * exist in `packages/editor` so a storm is attributable.
 */
import type { MeasureSite } from "./types";

/** Off unless a lens session is attached: the production editor calls these
 *  sites on real keystrokes and must not pay for a counter nobody reads. */
let enabled = false;

export function setMeasuresEnabled(on: boolean): void {
  enabled = on;
}

const counts: Record<MeasureSite, number> = {
  "block-controller": 0,
  "embed-media": 0,
  capabilities: 0,
};

export function noteMeasure(site: MeasureSite): void {
  if (enabled) counts[site] += 1;
}

export function resetMeasureSites(): void {
  counts["block-controller"] = 0;
  counts["embed-media"] = 0;
  counts.capabilities = 0;
}

export function measureSites(): Record<MeasureSite, number> {
  return { ...counts };
}
