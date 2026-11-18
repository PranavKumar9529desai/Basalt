import { describe, expect, it } from "vitest";

import {
  csrNeighbors,
  nodeDegrees,
  obsidianSeed,
} from "../src/renderer/sim-build";

describe("obsidianSeed", () => {
  it("seeds every cold node on the ring with zero velocity", () => {
    const center: [number, number] = [10, -5];
    const seed = obsidianSeed(4, [], center);

    expect(seed).toHaveLength(16); // 4 nodes x RGBA
    const ring = Math.sqrt((60 * 4 * 60) / Math.PI);
    for (let i = 0; i < 4; i++) {
      const r = Math.hypot(seed[i * 4] - center[0], seed[i * 4 + 1] - center[1]);
      expect(r).toBeLessThanOrEqual(ring + 1e-3);
      expect(seed[i * 4 + 2]).toBe(0);
      expect(seed[i * 4 + 3]).toBe(0);
    }
  });

  it("places a linked node near an already-placed neighbour", () => {
    const seed = obsidianSeed(2, [0, 1], [0, 0]);
    const distance = Math.hypot(seed[0] - seed[4], seed[1] - seed[5]);
    const jitter = Math.sqrt(60 * 2 * 60);
    // Mean of the positioned neighbour plus a square jitter of side `jitter`.
    expect(distance).toBeLessThanOrEqual(jitter * Math.SQRT2 + 1e-3);
  });
});

describe("nodeDegrees", () => {
  it("counts both endpoints of every undirected edge", () => {
    // Edges: 0-1, 0-2, 2-3. Degrees: 0 -> 2, 1 -> 1, 2 -> 2, 3 -> 1.
    expect(Array.from(nodeDegrees([0, 1, 0, 2, 2, 3], 4))).toEqual([2, 1, 2, 1]);
    expect(Array.from(nodeDegrees([0, 1], 2))).toEqual([1, 1]);
    expect(Array.from(nodeDegrees([], 3))).toEqual([0, 0, 0]);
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
    // 12 endpoints -> 24 directed slots: ceil(sqrt(24)) = 5 columns.
    const { nbrW, nbr } = csrNeighbors([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0], 6);
    expect(nbrW).toBe(5);
    expect(nbr.length).toBe(24);
    expect(Math.ceil(nbr.length / nbrW) * nbrW).toBeGreaterThanOrEqual(24);
  });

  it("never under-allocates for an empty edge list", () => {
    const { offsets, nbr, nbrW } = csrNeighbors([], 3);
    expect(Array.from(offsets)).toEqual([0, 0, 0, 0]);
    // Zero directed slots: a degenerate 1-column grid — nothing to sample.
    expect(nbrW).toBe(1);
    expect(nbr.length).toBe(0);
  });
});
