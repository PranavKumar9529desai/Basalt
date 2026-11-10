import { describe, expect, it } from "vitest";

import { gestureEdgeKeep } from "../src/renderer/render";

// The resting frame always draws every link (Obsidian's look). Only a live
// camera gesture subsamples them, because at fit zoom a 25k vault puts ~180k
// alpha-blended quads on screen — more fill than the whole sim step. A silent
// change here is either a silent frame-time regression or a visible cull at
// rest.
describe("gesture edge cull", () => {
  it("draws every edge at or above the full-detail scale", () => {
    expect(gestureEdgeKeep(0.2)).toBe(1);
    expect(gestureEdgeKeep(0.5)).toBe(1);
    expect(gestureEdgeKeep(2)).toBe(1);
  });

  it("keeps a stable share of them while zooming out", () => {
    expect(gestureEdgeKeep(0.1)).toBeCloseTo(0.5, 5);
    expect(gestureEdgeKeep(0.05)).toBeCloseTo(0.35, 5);
  });

  it("never collapses to nothing", () => {
    expect(gestureEdgeKeep(0)).toBeGreaterThan(0);
    expect(gestureEdgeKeep(0.001)).toBeGreaterThan(0);
  });

  it("is monotonic, so a gesture never adds and removes edges at random", () => {
    const keep = [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3].map(gestureEdgeKeep);
    for (let i = 1; i < keep.length; i++) {
      expect(keep[i]).toBeGreaterThanOrEqual(keep[i - 1]);
    }
  });
});
