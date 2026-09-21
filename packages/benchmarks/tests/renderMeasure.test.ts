/**
 * renderMeasure contract — window bracketing and per-region aggregation. Pure
 * fakes, no React/DOM — the samples are exactly what the app's <RenderProbe>
 * drains from `<Profiler onRender>`.
 */
import { describe, expect, it } from "vitest";
import { formatRenderWindow, renderMeasure, type RenderSample } from "../src";

function sample(id: string, actualDuration: number): RenderSample {
  return { id, actualDuration };
}

describe("renderMeasure", () => {
  it("is a no-op until a window is open", () => {
    expect(renderMeasure.end()).toBeNull();
    renderMeasure.sample(sample("panes", 5)); // dropped, no window
    expect(renderMeasure.end()).toBeNull();
  });

  it("aggregates samples per region, sorted by total descending", () => {
    renderMeasure.begin();
    renderMeasure.sample(sample("panes", 10));
    renderMeasure.sample(sample("dock-left", 6));
    renderMeasure.sample(sample("panes", 4));
    renderMeasure.sample(sample("chrome", 8));
    const w = renderMeasure.end();
    expect(w?.samples).toBe(4);
    expect(w?.totalMs).toBe(28);
    expect(w?.regions.map((r) => r.id)).toEqual([
      "panes",
      "chrome",
      "dock-left",
    ]);
    expect(w?.regions.find((r) => r.id === "panes")).toEqual({
      id: "panes",
      samples: 2,
      totalMs: 14,
    });
  });

  it("end() closes the window; later samples are dropped", () => {
    renderMeasure.begin();
    renderMeasure.sample(sample("panes", 3));
    const w = renderMeasure.end();
    renderMeasure.sample(sample("panes", 99));
    expect(w?.totalMs).toBe(3);
    expect(renderMeasure.end()).toBeNull();
  });

  it("begin() replaces a previous window that was never ended", () => {
    renderMeasure.begin();
    renderMeasure.sample(sample("panes", 50));
    renderMeasure.begin(); // discards the previous window
    const w = renderMeasure.end();
    expect(w?.totalMs).toBe(0);
  });
});

describe("formatRenderWindow", () => {
  it("renders the per-region attribution line", () => {
    renderMeasure.begin();
    renderMeasure.sample(sample("panes", 10.24));
    renderMeasure.sample(sample("dock-left", 6.3));
    const w = renderMeasure.end();
    expect(w && formatRenderWindow(w)).toContain(
      "react 16.5ms ×2 → panes 10.2, dock-left 6.3",
    );
  });

  it("renders a clear line when no probed sample landed in the window", () => {
    renderMeasure.begin();
    const w = renderMeasure.end();
    expect(w && formatRenderWindow(w)).toBe(
      "react 0.0ms ×0 (no probed samples)",
    );
  });
});
