/**
 * Per-keystroke phase spans at the seams Basalt owns: preview build, preview
 * window field update and block-widget DOM. A diagnostic window, not a
 * benchmark sample — no clock is read unless an armed session is recording.
 */
import { frameNow } from "./frame";
import { measureSites } from "./measures";
import type { LensPhase, LensPhaseSpan, MeasureSite } from "./types";

const MAX_SPANS = 256;

interface PhaseBuildEnv {
  DEV?: boolean;
  VITE_BENCH?: string;
}

/** Dev and bench builds only; release builds leave this code out. */
export function spansAllowed(env: PhaseBuildEnv = import.meta.env): boolean {
  return env.DEV === true || env.VITE_BENCH === "1";
}

const LABELS: Record<LensPhase, string> = {
  "preview-build": "preview build (diagnostic)",
  "preview-window": "preview-window field update (diagnostic)",
  "widget-dom": "widget DOM (diagnostic)",
  measure: "measure (diagnostic)",
};

const spans: LensPhaseSpan[] = [];
let enabled = false;

function add(phase: LensPhase, ms: number): void {
  spans.push({
    phase,
    label: LABELS[phase],
    frame: frameNow(),
    ms,
  });
  if (spans.length > MAX_SPANS) spans.shift();
}

export function setSpansEnabled(on: boolean): void {
  enabled = on && spansAllowed();
  if (!enabled) spans.length = 0;
}

/** Null means the recorder is off; the caller then skips the clock read. */
export function startSpan(): number | null {
  return enabled ? performance.now() : null;
}

export function endSpan(phase: LensPhase, startedAt: number | null): void {
  if (startedAt === null || !enabled) return;
  add(phase, performance.now() - startedAt);
}

/** Feed a clock reading already taken at an owned seam (widget kernel DOM). */
export function notePhaseSpan(phase: LensPhase, ms: number): void {
  if (enabled) add(phase, ms);
}

export function phaseSpans(): readonly LensPhaseSpan[] {
  const out = [...spans];
  // The measure phase has no fourth timing seam: its existing per-site counts
  // are the diagnostic, so a slow frame can be attributed without new clocks.
  if (enabled) {
    for (const [site, count] of Object.entries(measureSites())) {
      if (count > 0) {
        out.push({
          phase: "measure",
          label: LABELS.measure,
          frame: frameNow(),
          ms: 0,
          site: site as MeasureSite,
          count,
        });
      }
    }
  }
  return out;
}

export function resetSpans(): void {
  spans.length = 0;
}
