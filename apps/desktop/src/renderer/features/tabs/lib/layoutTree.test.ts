import { describe, it, expect } from "vitest";
import {
  bandEdgePaneIds,
  collectLeaves,
  createLeaf,
  createSplit,
  healLayoutTree,
  normalizeSplitSizes,
  splitLeaf,
  topEdgeLeaves,
  MIN_PANE_FRACTION,
} from "./layoutTree";
import type { LeafNode, PaneId, TabId } from "../types";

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

describe("layoutTree: band edges", () => {
  it("treats a lone leaf as both band edges", () => {
    const leaf = createLeaf(["a" as TabId]);
    expect(topEdgeLeaves(leaf)).toEqual([leaf]);
    expect(bandEdgePaneIds(leaf)).toEqual({ left: leaf.id, right: leaf.id });
  });

  it("puts every child of a side-by-side split on the top edge", () => {
    const left = createLeaf([]);
    const right = createLeaf([]);
    const split = createSplit("horizontal", left, right);

    expect(topEdgeLeaves(split).map((l) => l.id)).toEqual([left.id, right.id]);
    expect(bandEdgePaneIds(split)).toEqual({ left: left.id, right: right.id });
  });

  it("puts only the first row of a stacked split on the top edge", () => {
    const top = createLeaf([]);
    const bottom = createLeaf([]);
    const split = createSplit("vertical", top, bottom);

    expect(topEdgeLeaves(split).map((l) => l.id)).toEqual([top.id]);
    expect(bandEdgePaneIds(split)).toEqual({ left: top.id, right: top.id });
  });

  it("walks nested splits to the real top-left and top-right cells", () => {
    const a = createLeaf([]);
    const b = createLeaf([]);
    const stackedBelow = createLeaf([]);
    const columns = createSplit("horizontal", a, b);
    const rows = createSplit("vertical", columns, stackedBelow);

    expect(topEdgeLeaves(rows).map((l) => l.id)).toEqual([a.id, b.id]);
    expect(bandEdgePaneIds(rows)).toEqual({ left: a.id, right: b.id });
  });

  it("ignores a top row that is itself stacked across a second column", () => {
    const a = createLeaf([]);
    const b = createLeaf([]);
    const c = createLeaf([]);
    const d = createLeaf([]);
    const leftColumn = createSplit("vertical", a, b);
    const rightColumn = createSplit("vertical", c, d);
    const root = createSplit("horizontal", leftColumn, rightColumn);

    expect(topEdgeLeaves(root).map((l) => l.id)).toEqual([a.id, c.id]);
    expect(bandEdgePaneIds(root)).toEqual({ left: a.id, right: c.id });
  });
});

describe("layoutTree: pane ids survive a restored workspace", () => {
  /** A leaf as the snapshot restores it: ids minted by an earlier session. */
  const restoredLeaf = (id: string): LeafNode => ({
    id: id as PaneId,
    type: "leaf",
    tabGroup: {
      id: `group-${id}` as LeafNode["tabGroup"]["id"],
      tabIds: [],
      activeTabId: null,
      previewTabId: null,
    },
  });

  it("never mints an id a restored snapshot can already own", () => {
    for (let index = 0; index < 50; index += 1) {
      expect(createLeaf().id).not.toMatch(/^(pane|group)-\d+$/);
    }
  });

  it("splits a restored pane without reusing any leaf id", () => {
    const root = {
      id: "split-restored" as PaneId,
      type: "split" as const,
      orientation: "horizontal" as const,
      children: [restoredLeaf("pane-1"), restoredLeaf("pane-2")],
    };
    const result = splitLeaf(root, "pane-1" as PaneId, "horizontal", ["t1" as TabId]);
    const ids = collectLeaves(result.root).map((leaf) => leaf.id);

    expect(result.newLeafId).not.toBe("pane-1");
    expect(ids.filter((id) => id === result.newLeafId)).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
