import { describe, expect, it } from "vitest";
import {
  FIXTURE_HEIGHT,
  FIXTURE_WIDTH,
  PARITY_EDGES,
  PARITY_NODES,
  nodeSize,
  parityFrame,
  parityView,
} from "./fixture";

describe("graph parity fixture", () => {
  it("builds identical arrays on every call", () => {
    const a = parityFrame();
    const b = parityFrame();
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.sizes)).toEqual(Array.from(b.sizes));
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.alphas)).toEqual(Array.from(b.alphas));
    expect(Array.from(a.edges)).toEqual(Array.from(b.edges));
    expect(Array.from(a.edgeFolders)).toEqual(Array.from(b.edgeFolders));
    expect(a.paths).toEqual(b.paths);
  });

  it("has one position/size/color per node and valid edge indices", () => {
    const frame = parityFrame();
    const count = PARITY_NODES.length;
    expect(frame.positions).toHaveLength(count * 2);
    expect(frame.sizes).toHaveLength(count);
    expect(frame.colors).toHaveLength(count * 3);
    expect(frame.alphas).toHaveLength(count);
    expect(frame.edges).toHaveLength(PARITY_EDGES.length * 2);
    expect(frame.edgeCount).toBe(PARITY_EDGES.length);
    for (const value of frame.edges) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(count);
    }
    for (const value of frame.colors) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it("clamps node radii to Obsidian's 8..30 range", () => {
    expect(nodeSize(0)).toBe(8);
    expect(nodeSize(99)).toBe(30);
    expect(nodeSize(8)).toBeCloseTo(9, 6);
  });

  it("keeps every node inside the frozen camera", () => {
    const view = parityView();
    for (const node of PARITY_NODES) {
      const x = node.x * view.scale + view.ox;
      const y = node.y * view.scale + view.oy;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(FIXTURE_WIDTH);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(FIXTURE_HEIGHT);
    }
  });

  it("exposes the unresolved alpha and the tag label flag", () => {
    const frame = parityFrame();
    for (let i = 0; i < PARITY_NODES.length; i++) {
      const node = PARITY_NODES[i];
      expect(frame.isTag[i]).toBe(node.kind === "tag");
      expect(frame.alphas[i]).toBe(node.kind === "unresolved" ? 0.5 : 1);
    }
  });
});
