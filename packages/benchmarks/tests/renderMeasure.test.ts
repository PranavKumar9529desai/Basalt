/**
 * renderMeasure contract — window bracketing and per-region aggregation. Pure
 * fakes, no React/DOM — the samples are exactly what the app's <RenderProbe>
 * drains from `<Profiler onRender>`.
 */
import { describe, expect, it } from "vitest";
import { formatRenderWindow, renderMeasure, type RenderSample } from "../src";

function sample(
  id: string,
  actualDuration: number,
  startTime = 0,
  commitTime = 1,
): RenderSample {
  return { id, actualDuration, startTime, commitTime };
}

describe("renderMeasure", () => {
  it("is a no-op until a window is open", () => {
    expect(renderMeasure.end()).toBeNull();
    renderMeasure.sample(sample("panes", 5)); // dropped, no window
    expect(renderMeasure.end()).toBeNull();
  });

  it("aggregates samples per region, sorted by total descending", () => {
    renderMeasure.begin("open-cold");
    renderMeasure.sample(sample("panes", 10, 0, 4));
    renderMeasure.sample(sample("dock-left", 6, 1, 5));
    renderMeasure.sample(sample("panes", 4, 3, 9));
    renderMeasure.sample(sample("chrome", 8, 2, 8));
    const w = renderMeasure.end();
    expect(w?.label).toBe("open-cold");
    expect(w?.commits).toBe(4);
    expect(w?.totalMs).toBe(28);
    expect(w?.spanMs).toBe(9); // first start 0 → last commit 9
    expect(w?.regions.map((r) => r.id)).toEqual([
      "panes",
      "chrome",
      "dock-left",
    ]);
    expect(w?.regions.find((r) => r.id === "panes")).toEqual({
      id: "panes",
      commits: 2,
      totalMs: 14,
    });
  });

  it("end() closes the window; later samples are dropped", () => {
    renderMeasure.begin("t");
    renderMeasure.sample(sample("panes", 3));
    const w = renderMeasure.end();
    renderMeasure.sample(sample("panes", 99));
    expect(w?.totalMs).toBe(3);
    expect(renderMeasure.end()).toBeNull();
  });

  it("begin() replaces a previous window that was never ended", () => {
    renderMeasure.begin("stale");
    renderMeasure.sample(sample("panes", 50));
    renderMeasure.begin("fresh"); // discards "stale"
    const w = renderMeasure.end();
    expect(w?.label).toBe("fresh");
    expect(w?.totalMs).toBe(0);
  });
});

describe("formatRenderWindow", () => {
  it("renders the per-region attribution line", () => {
    renderMeasure.begin("open-cold");
    renderMeasure.sample(sample("panes", 10.24, 0, 4));
    renderMeasure.sample(sample("dock-left", 6.3, 1, 5));
    const w = renderMeasure.end();
    expect(w && formatRenderWindow(w)).toContain(
      "react 16.5ms ×2 → panes 10.2, dock-left 6.3",
    );
  });

  it("renders a clear line when no probed sample landed in the window", () => {
    renderMeasure.begin("t");
    const w = renderMeasure.end();
    expect(w && formatRenderWindow(w)).toBe(
      "react 0.0ms ×0 (no probed samples)",
    );
  });
});