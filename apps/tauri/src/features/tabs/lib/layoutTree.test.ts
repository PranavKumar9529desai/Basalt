import { describe, it, expect } from "vitest";
import {
  createLeaf,
  createSplit,
  healLayoutTree,
  normalizeSplitSizes,
  MIN_PANE_FRACTION,
} from "./layoutTree";
import type { TabId } from "../types";

describe("layoutTree: normalizeSplitSizes", () => {
  it("normalizes a single item to [1.0]", () => {
    expect(normalizeSplitSizes([0.5])).toEqual([1.0]);
    expect(normalizeSplitSizes([undefined])).toEqual([1.0]);
  });

  it("normalizes equal shares", () => {
    const two = normalizeSplitSizes([0.5, 0.5]);
    expect(two[0]).toBeCloseTo(0.5);
    expect(two[1]).toBeCloseTo(0.5);
    expect(two[0] + two[1]).toBeCloseTo(1.0);
  });

  it("clamps below minimum fraction and normalizes sum to 1.0", () => {
    const sizes = normalizeSplitSizes([0.02, 0.98]);
    expect(sizes[0]).toBeGreaterThanOrEqual(MIN_PANE_FRACTION);
    expect(sizes[0] + sizes[1]).toBeCloseTo(1.0);
  });

  it("handles non-finite or negative garbage values safely", () => {
    const sizes = normalizeSplitSizes([NaN as number, -5, 0]);
    expect(sizes).toHaveLength(3);
    expect(sizes.reduce((sum, n) => sum + n, 0)).toBeCloseTo(1.0);
    for (const size of sizes) {
      expect(size).toBeGreaterThanOrEqual(MIN_PANE_FRACTION);
    }
  });
});

describe("layoutTree: healLayoutTree", () => {
  it("returns an empty root leaf if passed null or undefined", () => {
    const healed = healLayoutTree(null);
    expect(healed.type).toBe("leaf");
    if (healed.type === "leaf") {
      expect(healed.tabGroup.tabIds).toEqual([]);
    }
  });

  it("leaves a non-empty leaf untouched", () => {
    const leaf = createLeaf(["tab-1" as TabId]);
    const healed = healLayoutTree(leaf);
    expect(healed).toBe(leaf);
  });

  it("unwraps a split with only one non-empty child", () => {
    const leafA = createLeaf(["tab-1" as TabId]);
    const leafB = createLeaf([]); // empty
    const split = createSplit("horizontal", leafA, leafB);

    const healed = healLayoutTree(split);
    expect(healed.type).toBe("leaf");
    if (healed.type === "leaf") {
      expect(healed.id).toBe(leafA.id);
      expect(healed.tabGroup.tabIds).toEqual(["tab-1"]);
      expect(healed.size).toBe(1.0);
    }
  });
  it("re-normalizes sizes when a split branch collapses", () => {
    const leaf1 = createLeaf(["tab-1" as TabId]);
    const leaf2 = createLeaf(["tab-2" as TabId]);
    const leaf3 = createLeaf([]); // empty
    const split = createSplit("horizontal", leaf1, leaf2);
    split.children.push({ ...leaf3, size: 0.33 });
    split.children[0].size = 0.33;
    split.children[1].size = 0.33;

    const healed = healLayoutTree(split);
    expect(healed.type).toBe("split");
    if (healed.type === "split") {
      expect(healed.children).toHaveLength(2);
      expect(healed.children[0].size).toBeCloseTo(0.5);
      expect(healed.children[1].size).toBeCloseTo(0.5);
    }
  });

  it("recursively unwraps nested splits to the single remaining leaf", () => {
    const leaf1 = createLeaf(["tab-1" as TabId]);
    const leaf2 = createLeaf([]);
    const leaf3 = createLeaf([]);
    const innerSplit = createSplit("vertical", leaf2, leaf3);
    const outerSplit = createSplit("horizontal", leaf1, innerSplit);

    const healed = healLayoutTree(outerSplit);
    expect(healed.type).toBe("leaf");
    expect(healed.id).toBe(leaf1.id);
  });

  it("preserves Root Empty Leaf when all leaves are empty", () => {
    const leaf1 = createLeaf([]);
    const leaf2 = createLeaf([]);
    const split = createSplit("horizontal", leaf1, leaf2);

    const healed = healLayoutTree(split);
    expect(healed.type).toBe("leaf");
    if (healed.type === "leaf") {
      expect(healed.tabGroup.tabIds).toEqual([]);
    }
  });
});
