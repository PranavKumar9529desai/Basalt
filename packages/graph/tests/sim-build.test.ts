import { describe, expect, it } from "vitest";

import {
  csrNeighbors,
  goldenSpiralSeed,
  graphSeed,
  nodeMasses,
} from "../src/renderer/sim-build";

describe("goldenSpiralSeed", () => {
  it("spirals outward from the center with zero velocity", () => {
    const center: [number, number] = [10, -5];
    const seed = goldenSpiralSeed(4, center);

    expect(seed).toHaveLength(16); // 4 nodes x RGBA

    // Node 0 is one step out at golden angle 0: (cx + 20, cy).
    expect(seed[0]).toBeCloseTo(center[0] + 20);
    expect(seed[1]).toBeCloseTo(center[1]);

    // Each subsequent radius grows by the sqrt(i + 1) step.
    const r0 = Math.hypot(seed[0] - center[0], seed[1] - center[1]);
    const r1 = Math.hypot(seed[4] - center[0], seed[5] - center[1]);
    expect(r1 / r0).toBeCloseTo(Math.sqrt(2), 5);

    // Velocity is zero at t=0 for every node.
    for (let i = 0; i < 4; i++) {
      expect(seed[i * 4 + 2]).toBe(0);
      expect(seed[i * 4 + 3]).toBe(0);
    }
  });

  it("keeps every node inside the spiral's radius bound", () => {
    const seed = goldenSpiralSeed(200, [0, 0]);
    for (let i = 0; i < 200; i++) {
      const r = Math.hypot(seed[i * 4], seed[i * 4 + 1]);
      expect(r).toBeLessThanOrEqual(20 * Math.sqrt(200) + 1e-3);
      expect(r).toBeGreaterThanOrEqual(20 - 1e-3);
    }
  });
});

describe("graphSeed", () => {
  it("places connected children close to their parent hub and orphans on perimeter", () => {
    // Hub 0 has 10 children (1..10), node 11 is orphan
    const edges: number[] = [];
    for (let i = 1; i <= 10; i++) edges.push(0, i);
    const seed = graphSeed(12, edges, [0, 0]);

    const hx = seed[0];
    const hy = seed[1];
    // All children should be within 60px of the hub
    for (let i = 1; i <= 10; i++) {
      const dist = Math.hypot(seed[i * 4] - hx, seed[i * 4 + 1] - hy);
      expect(dist).toBeLessThanOrEqual(60);
    }
    // Orphan node 11 should be on the outer ring (> 150px from center)
    const orphanDist = Math.hypot(seed[11 * 4], seed[11 * 4 + 1]);
    expect(orphanDist).toBeGreaterThan(150);
  });
});

describe("nodeMasses", () => {
  it("weights isolated nodes at 1 and hubs at 1 + degree", () => {
    // Edges: 0-1, 0-2, 2-3. Degrees: 0 -> 2, 1 -> 1, 2 -> 2, 3 -> 1.
    const edges = [0, 1, 0, 2, 2, 3];
    expect(Array.from(nodeMasses(edges, 4))).toEqual([3, 2, 3, 2]);
  });

  it("counts both endpoints of every undirected edge", () => {
    expect(Array.from(nodeMasses([0, 1], 2))).toEqual([2, 2]);
    expect(Array.from(nodeMasses([], 3))).toEqual([1, 1, 1]);
  });
});

describe("csrNeighbors", () => {
  it("gives every node the same neighborhood as the edge list", () => {
    // 0-1, 1-2, 2-0  (a triangle) plus a pendant 3-1.
    const edges = [0, 1, 1, 2, 2, 0, 3, 1];
    const { offsets, nbr } = csrNeighbors(edges, 4);

    // Degrees 0->2, 1->3, 2->2, 3->1; CSR offsets are their prefix sums.
    expect(Array.from(offsets)).toEqual([0, 2, 5, 7, 8]);

    const neighborsOf = (i: number) =>
      Array.from(nbr.slice(offsets[i], offsets[i + 1])).sort();
    expect(neighborsOf(0)).toEqual([1, 2]);
    expect(neighborsOf(1)).toEqual([0, 2, 3]);
    expect(neighborsOf(2)).toEqual([0, 1]);
    expect(neighborsOf(3)).toEqual([1]);
  });

  it("tiles the directed slot list into a texture-sized grid", () => {
    // 12 endpoints -> 24 directed slots: ceil(sqrt(24)) = 5, ceil(24/5) = 5.
    const { nbrW, nbrH } = csrNeighbors([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0], 6);
    expect(nbrW).toBe(5);
    expect(nbrH).toBe(5);
    // The grid must hold every directed slot.
    expect(nbrW * nbrH).toBeGreaterThanOrEqual(24);
  });

  it("never under-allocates for an empty edge list", () => {
    const { offsets, nbrW, nbrH } = csrNeighbors([], 3);
    expect(Array.from(offsets)).toEqual([0, 0, 0, 0]);
    // Zero directed slots: a degenerate 1x0 grid — nothing to draw. Pinned
    // so the rounding stays well-formed rather than NaN.
    expect(nbrW).toBe(1);
    expect(nbrH).toBe(0);
  });
});
