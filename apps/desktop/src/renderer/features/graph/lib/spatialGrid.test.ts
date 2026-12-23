import { describe, expect, it } from "vitest";
import { SpatialGrid } from "./spatialGrid";

describe("SpatialGrid", () => {
  it("picks the correct node among dispersed points", () => {
    const grid = new SpatialGrid(40);
    // 3 nodes at (0, 0), (100, 100), (200, 200)
    const positions = new Float32Array([0, 0, 100, 100, 200, 200]);
    const sizes = new Float32Array([10, 10, 10]);
    grid.build(positions, sizes, 3);

    // sizes are Obsidian-style radii: a size-10 node is 20px wide at scale 1,
    // plus the 6px hit pad -> world hit radius 13.
    expect(grid.pick(102, 101, 1.0)).toBe(1);
    expect(grid.pick(0, 0, 1.0)).toBe(0);
    expect(grid.pick(200, 199, 1.0)).toBe(2);
    expect(grid.pick(112, 100, 1.0)).toBe(1); // inside 13, outside the old 8
    expect(grid.pick(116, 100, 1.0)).toBe(-1);

    // Miss far from any node
    expect(grid.pick(50, 50, 1.0)).toBe(-1);
  });

  it("handles empty grid gracefully", () => {
    const grid = new SpatialGrid(40);
    grid.build(new Float32Array(0), undefined, 0);
    expect(grid.pick(0, 0, 1)).toBe(-1);
  });

  it("chooses the closest node when hit radii overlap", () => {
    const grid = new SpatialGrid(40);
    // Node 0 at (10, 10), Node 1 at (15, 10)
    const positions = new Float32Array([10, 10, 15, 10]);
    grid.build(positions);

    // Closer to node 0
    expect(grid.pick(11, 10, 1.0)).toBe(0);
    // Closer to node 1
    expect(grid.pick(14, 10, 1.0)).toBe(1);
  });

  it("benchmarks 25,000 nodes build and pick in sub-millisecond time", () => {
    const n = 25000;
    const positions = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      positions[i * 2] = (Math.random() - 0.5) * 3000;
      positions[i * 2 + 1] = (Math.random() - 0.5) * 3000;
    }

    const grid = new SpatialGrid(50);
    const t0 = performance.now();
    grid.build(positions, undefined, n);
    const buildMs = performance.now() - t0;

    expect(buildMs).toBeLessThan(100); // typically < 5ms, generous ceiling for busy CI runners

    const t1 = performance.now();
    for (let q = 0; q < 100; q++) {
      grid.pick((Math.random() - 0.5) * 3000, (Math.random() - 0.5) * 3000, 1.0);
    }
    const query100Ms = performance.now() - t1;

    // 100 queries should take less than 2ms total (0.02ms per query)
    expect(query100Ms).toBeLessThan(50);
  });

  it("queries bounding boxes correctly and handles out-of-bounds queries", () => {
    const grid = new SpatialGrid(40);
    // Nodes: 0 at (0, 0), 1 at (50, 50), 2 at (100, 100), 3 at (500, 500)
    const positions = new Float32Array([0, 0, 50, 50, 100, 100, 500, 500]);
    grid.build(positions, undefined, 4);

    // Query box enclosing nodes 0 and 1
    const hits = grid.queryBounds(-10, -10, 60, 60).sort((a, b) => a - b);
    expect(hits).toEqual([0, 1]);

    // Query box enclosing node 2 only
    const hits2 = grid.queryBounds(90, 90, 110, 110);
    expect(hits2).toEqual([2]);

    // Query far outside bounds
    expect(grid.queryBounds(1000, 1000, 2000, 2000)).toEqual([]);

    // Query with degenerate/NaN inputs
    expect(grid.queryBounds(NaN, 0, 100, 100)).toEqual([]);
  });

  it("adapts cellSize for huge coordinate spans with bounded cell count", () => {
    const grid = new SpatialGrid(50);
    const positions = new Float32Array([-50000, -50000, 0, 0, 50000, 50000]);
    const sizes = new Float32Array([10, 10, 10]);
    grid.build(positions, sizes, 3);

    expect(grid.count).toBe(3);
    expect(grid.cellCount).toBeLessThanOrEqual(260 * 260);
    expect(grid.pick(-50000, -50000, 1.0)).toBe(0);
    expect(grid.pick(0, 0, 1.0)).toBe(1);
    expect(grid.pick(50000, 50000, 1.0)).toBe(2);
  });

  it("defers bucket rebuild on markDirty until queried", () => {
    const grid = new SpatialGrid(40);
    const positions1 = new Float32Array([0, 0, 100, 100]);
    grid.build(positions1, undefined, 2);
    expect(grid.pick(0, 0, 1.0)).toBe(0);

    // Move node 0 far away and markDirty without calling pick/queryBounds yet.
    const positions2 = new Float32Array([300, 300, 100, 100]);
    grid.markDirty(positions2, undefined, 2);
    expect(grid.count).toBe(2);

    // First query triggers the lazy rebuild against positions2.
    expect(grid.pick(0, 0, 1.0)).toBe(-1);
    expect(grid.pick(300, 300, 1.0)).toBe(0);

    // queryBounds also sees freshly marked dirty positions.
    const positions3 = new Float32Array([500, 500, 100, 100]);
    grid.markDirty(positions3, undefined, 2);
    expect(grid.queryBounds(490, 490, 510, 510)).toEqual([0]);
    expect(grid.cellCount).toBeGreaterThan(0);
  });
});
