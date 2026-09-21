/**
 * renderMeasure — a window recorder that attributes React render cost to probe
 * regions within a benchmarked interaction.
 *
 * The benchmark kernel times a whole interaction (note open, search open, …)
 * as one paint number. This module splits out the render portion: `begin()`
 * opens a window, `sample()` records each render probe event that lands
 * inside it (aggregated per probe `id`), and `end()` returns a flat summary —
 * so a bench spec can append "react 21.4ms ×4 → panes 10.1, dock-left 6.3" to
 * its trace row without a DevTools extension or an interactive browser.
 *
 * Deliberately pure: no react, no DOM, no clock. What callers feed in is what
 * gets summed — the app layer's <RenderProbe> drains samples from
 * `<Profiler onRender>`. Unit-tested headless against synthetic records;
 * every method is a no-op when no window is open.
 */
export interface RenderSample {
  /** The probe region this sample came from (sibling probes, distinct ids). */
  id: string;
  /** Actual ms spent rendering the probed subtree. */
  actualDuration: number;
}

export interface RegionTotal {
  /** The probe region id — disjoint sibling probes, so sums compose. */
  id: string;
  /** Samples this region contributed inside the window. */
  samples: number;
  /** Sum of actualDuration across the region's samples. */
  totalMs: number;
}

export interface RenderWindow {
  samples: number;
  /** Sum of actualDuration over every sample in the window. */
  totalMs: number;
  regions: RegionTotal[];
}

interface WindowState {
  regions: Map<string, RegionTotal>;
  samples: number;
  totalMs: number;
}

let open: WindowState | null = null;

export const renderMeasure = {
  /** Open a capture window, discarding any previous un-ended() one. */
  begin(): void {
    open = { regions: new Map(), samples: 0, totalMs: 0 };
  },

  /** Record a render-probe sample; dropped unless a window is open. */
  sample(sample: RenderSample): void {
    if (!open) return;
    const w = open;
    w.samples += 1;
    w.totalMs += sample.actualDuration;
    let region = w.regions.get(sample.id);
    if (!region) {
      region = { id: sample.id, samples: 0, totalMs: 0 };
      w.regions.set(sample.id, region);
    }
    region.samples += 1;
    region.totalMs += sample.actualDuration;
  },

  /** Close the window and return its aggregate (null if none was open). */
  end(): RenderWindow | null {
    const w = open;
    open = null;
    if (!w) return null;
    const regions = [...w.regions.values()].sort(
      (a, b) => b.totalMs - a.totalMs,
    );
    return { samples: w.samples, totalMs: w.totalMs, regions };
  },
};

/** One-line attribution for a bench trace row, e.g.
 *  "react 21.4ms ×4 → panes 10.1, dock-left 6.3, chrome 1.8". */
export function formatRenderWindow(w: RenderWindow): string {
  const head = `react ${w.totalMs.toFixed(1)}ms ×${w.samples}`;
  if (w.regions.length === 0) return `${head} (no probed samples)`;
  const parts = w.regions.map((r) => `${r.id} ${r.totalMs.toFixed(1)}`);
  return `${head} → ${parts.join(", ")}`;
}
