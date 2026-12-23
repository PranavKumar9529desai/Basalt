import { describe, expect, it } from "vitest";

import {
  computeEdgeDrawCount,
  computeEdgeRestAlpha,
  computeOverviewDensity,
  computeTransitingEdgeAlpha,
} from "../src/renderer/render";

describe("computeEdgeRestAlpha", () => {
  it("returns exact 1.0 for graphs up to 8,000 edges at any zoom", () => {
    for (const edges of [0, 500, 5_000, 8_000]) {
      for (const scale of [0.01, 0.1, 0.25, 0.55, 2.0]) {
        expect(computeEdgeRestAlpha(edges, scale)).toBe(1.0);
      }
    }
  });

  it("attenuates dense graphs at overview zoom down to the density floor (min 0.035)", () => {
    const a20k = computeEdgeRestAlpha(20_000, 0.05);
    expect(a20k).toBeCloseTo(4_500 / 20_000, 5);
    expect(a20k).toBeGreaterThan(0.15);
    expect(a20k).toBeLessThan(0.3);

    const a125k = computeEdgeRestAlpha(125_000, 0.05);
    expect(a125k).toBeCloseTo(4_500 / 125_000, 5);
    expect(a125k).toBeGreaterThanOrEqual(0.035);
    expect(a125k).toBeLessThan(a20k);

    // 180k–300k+ dense graphs clamp cleanly at the 0.035 floor at overview zoom.
    expect(computeEdgeRestAlpha(180_000, 0.05)).toBe(0.035);
    expect(computeEdgeRestAlpha(300_000, 0.05)).toBe(0.035);
  });

  it("ramps monotonically to 1.0 as camera zooms from 0.12 to 0.77", () => {
    const scales = [0.05, 0.12, 0.25, 0.45, 0.65, 0.77, 1.0];
    const alphas = scales.map((s) => computeEdgeRestAlpha(180_000, s));
    for (let i = 1; i < alphas.length; i++) {
      expect(alphas[i]).toBeGreaterThanOrEqual(alphas[i - 1]);
    }
    expect(alphas[alphas.length - 2]).toBe(1.0);
    expect(alphas[alphas.length - 1]).toBe(1.0);
  });
});

describe("computeEdgeDrawCount", () => {
  it("returns exact edgeCount for graphs up to 12,000 edges at any zoom or interaction state", () => {
    for (const edges of [0, 1_000, 8_000, 12_000]) {
      for (const scale of [0.05, 0.25, 0.5, 0.7, 1.5]) {
        expect(computeEdgeDrawCount(edges, scale, false)).toBe(edges);
        expect(computeEdgeDrawCount(edges, scale, true)).toBe(edges);
      }
    }
  });

  it("caps draw count aggressively while interacting on dense graphs", () => {
    const edges = 180_000;
    expect(computeEdgeDrawCount(edges, 0.1, true)).toBe(6_000);
    expect(computeEdgeDrawCount(edges, 0.34, true)).toBe(6_000);
    expect(computeEdgeDrawCount(edges, 0.35, true)).toBe(18_000);
    expect(computeEdgeDrawCount(edges, 0.64, true)).toBe(18_000);
    expect(computeEdgeDrawCount(edges, 0.65, true)).toBe(edges);
    expect(computeEdgeDrawCount(edges, 1.2, true)).toBe(edges);
    // Clamps to edgeCount when edgeCount is between 12k and 18k.
    expect(computeEdgeDrawCount(15_000, 0.5, true)).toBe(15_000);
  });

  it("smoothsteps resting draw count from 18,000 to full edgeCount between 0.30 and 0.75", () => {
    const edges = 180_000;
    expect(computeEdgeDrawCount(edges, 0.05, false)).toBe(18_000);
    expect(computeEdgeDrawCount(edges, 0.3, false)).toBe(18_000);
    expect(computeEdgeDrawCount(edges, 0.75, false)).toBe(edges);
    expect(computeEdgeDrawCount(edges, 1.0, false)).toBe(edges);

    const scales = [0.3, 0.4, 0.525, 0.65, 0.75];
    const counts = scales.map((s) => computeEdgeDrawCount(edges, s, false));
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1]);
    }
    // Midpoint of symmetric smoothstep is exact average.
    expect(counts[2]).toBe(Math.round((18_000 + edges) / 2));
  });
});

describe("computeOverviewDensity", () => {
  it("returns exact 0.0 for graphs up to 4,000 nodes at any zoom", () => {
    for (const nodes of [0, 500, 2_500, 4_000]) {
      for (const scale of [0.01, 0.08, 0.18, 0.28, 1.0]) {
        expect(computeOverviewDensity(nodes, scale)).toBe(0.0);
      }
    }
  });

  it("returns 0.0 at scale >= 0.28 and ramps to 1.0 at >= 18k nodes and scale <= 0.08", () => {
    expect(computeOverviewDensity(25_000, 0.28)).toBe(0.0);
    expect(computeOverviewDensity(25_000, 0.5)).toBe(0.0);
    expect(computeOverviewDensity(25_000, 0.08)).toBe(1.0);
    expect(computeOverviewDensity(25_000, 0.03)).toBe(1.0);
    expect(computeOverviewDensity(11_000, 0.08)).toBeCloseTo(0.5, 5);
    expect(computeOverviewDensity(18_000, 0.18)).toBeCloseTo(0.5, 5);
  });
});

describe("computeTransitingEdgeAlpha", () => {
  it("returns exact 1.0 for graphs up to 12,000 edges at any zoom", () => {
    for (const edges of [0, 1_000, 8_000, 12_000]) {
      for (const scale of [0.01, 0.12, 0.22, 0.32, 1.8]) {
        expect(computeTransitingEdgeAlpha(edges, scale)).toBe(1.0);
      }
    }
  });

  it("smoothsteps from 1.0 at scale <= 0.12 to 0.0 at scale >= 0.32 on dense graphs", () => {
    expect(computeTransitingEdgeAlpha(126_000, 0.02)).toBe(1.0);
    expect(computeTransitingEdgeAlpha(126_000, 0.12)).toBe(1.0);
    expect(computeTransitingEdgeAlpha(126_000, 0.22)).toBeCloseTo(0.5, 5);
    expect(computeTransitingEdgeAlpha(126_000, 0.32)).toBe(0.0);
    expect(computeTransitingEdgeAlpha(126_000, 1.8)).toBe(0.0);
  });
});
