import { describe, expect, it } from "vitest";
import { buildLayoutSeed, trustStoredLayout } from "./layoutSeed";
import type { StoredLayout } from "./layoutCache";

const PATHS = ["a.md", "b.md", "c.md", "d.md"];

function stored(
  entries: Record<string, [number, number]>,
  overrides: { key?: string; topology?: string } = {},
): StoredLayout {
  const index = new Map<string, number>();
  const positions: number[] = [];
  for (const [path, [x, y]] of Object.entries(entries)) {
    index.set(path, positions.length / 2);
    positions.push(x, y);
  }
  return {
    key: overrides.key ?? "view",
    topology: overrides.topology ?? "topo",
    vault: "/vault",
    index,
    positions: Float32Array.from(positions),
  };
}

describe("buildLayoutSeed", () => {
  it("returns null without a store", () => {
    expect(buildLayoutSeed([0, 1], PATHS, [[], []], null)).toBeNull();
  });

  it("seeds every node when the whole subset is positioned", () => {
    const seed = buildLayoutSeed(
      [0, 1, 2],
      PATHS,
      [[], [], []],
      stored({ "a.md": [10, 20], "b.md": [-5, 0], "c.md": [0, 7] }),
    );

    expect(seed).not.toBeNull();
    expect(seed!.coverage).toBe(1);
    expect([...seed!.positions]).toEqual([10, 20, -5, 0, 0, 7]);
  });

  it("places a new node at the centroid of its placed neighbours", () => {
    // b and c are positioned; a and the new node d are not. d neighbours
    // a, b, c — the unplaced one must not drag the centroid.
    const adj: number[][] = [[], [3], [3], [0, 1, 2]];
    const seed = buildLayoutSeed(
      [0, 1, 2, 3],
      PATHS,
      adj,
      stored({ "b.md": [4, 6], "c.md": [0, 8] }),
    );

    expect(seed).not.toBeNull();
    expect(seed!.coverage).toBe(0.5);
    // centroid of b (4,6) and c (0,8); a.md is unplaced and contributes nothing
    expect(seed!.positions[6]).toBeCloseTo(2);
    expect(seed!.positions[7]).toBeCloseTo(7);
    // a.md has no placed neighbour of its own, so it parks at the origin
    expect(seed!.positions[0]).toBe(0);
    expect(seed!.positions[1]).toBe(0);
  });

  it("parks an unplaced orphan at the origin", () => {
    const adj: number[][] = [[], [], [], []];
    const seed = buildLayoutSeed(
      [0, 1, 2, 3],
      PATHS,
      adj,
      stored({ "a.md": [1, 2], "b.md": [3, 4], "c.md": [5, 6] }),
    );

    expect(seed!.coverage).toBe(0.75);
    expect(seed!.positions[6]).toBe(0);
    expect(seed!.positions[7]).toBe(0);
  });

  it("refuses to patch a layout that is mostly missing", () => {
    const seed = buildLayoutSeed(
      [0, 1, 2, 3],
      PATHS,
      [[], [], [], []],
      stored({ "a.md": [1, 2] }),
    );
    expect(seed).toBeNull();
  });

  it("ignores stored nodes outside the subset", () => {
    const seed = buildLayoutSeed(
      [1, 2],
      PATHS,
      [[], []],
      stored({ "a.md": [9, 9], "b.md": [1, 2], "c.md": [3, 4] }),
    );
    expect(seed!.coverage).toBe(1);
    expect([...seed!.positions]).toEqual([1, 2, 3, 4]);
  });
});

describe("trustStoredLayout", () => {
  const fullSeed = { positions: new Float32Array(8), coverage: 1 };
  const partialSeed = { positions: new Float32Array(8), coverage: 0.5 };

  it("never seeds from a layout settled under another topology", () => {
    const trust = trustStoredLayout(
      stored({ "a.md": [1, 2], "b.md": [3, 4], "c.md": [5, 6], "d.md": [7, 8] }),
      "other-topology",
      "view",
      fullSeed,
    );
    expect(trust.seed).toBeNull();
    expect(trust.settledAlready).toBe(false);
  });

  it("starts settled only for the exact view, with full coverage", () => {
    const layout = stored({ "a.md": [1, 2], "b.md": [3, 4], "c.md": [5, 6], "d.md": [7, 8] });
    expect(trustStoredLayout(layout, "topo", "view", fullSeed)).toEqual({
      seed: layout,
      settledAlready: true,
    });
    expect(trustStoredLayout(layout, "topo", "other-view", fullSeed).settledAlready).toBe(false);
    expect(trustStoredLayout(layout, "topo", "view", partialSeed).settledAlready).toBe(false);
  });

  it("seeds a topology match for a different view, but still cools", () => {
    const layout = stored({ "a.md": [1, 2], "b.md": [3, 4], "c.md": [5, 6], "d.md": [7, 8] });
    const trust = trustStoredLayout(layout, "topo", "other-view", partialSeed);
    expect(trust.seed).toBe(layout);
    expect(trust.settledAlready).toBe(false);
  });
});
