import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TabId } from "../../types";
import { collectLeaves } from "../../lib/layoutTree";
import { createTestStore, type TestStore } from "./testUtils";

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
  viewStateRegistry: { harvest: () => undefined, register: () => ({ dispose: () => {} }) },
}));

describe("panes slice", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  it("splitActivePane creates two leaves in a split node", () => {
    store.getState().openTab({ path: "a.md" });
    const before = store.getState().root;
    expect(before.type).toBe("leaf");

    store.getState().splitActivePane("vertical");

    const after = store.getState().root;
    expect(after.type).toBe("split");
    if (after.type === "split") {
      expect(after.orientation).toBe("vertical");
      expect(after.children).toHaveLength(2);
      expect(after.children[0].type).toBe("leaf");
      expect(after.children[1].type).toBe("leaf");
    }
  });

  it("splitActivePane activates the new leaf", () => {
    store.getState().openTab({ path: "a.md" });
    const beforeId = store.getState().activePaneId;
    store.getState().splitActivePane("horizontal");
    const afterId = store.getState().activePaneId;
    expect(afterId).not.toBe(beforeId);
  });

  it("splitActivePane duplicates the active tab into the new pane (distinct id)", () => {
    const a = store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");

    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);
    const [left, right] = leaves;

    // Source pane keeps its tab; the new pane shows the SAME note but with a
    // fresh id so each pane has an independent editor controller.
    expect(left.tabGroup.activeTabId).toBe(a);
    const rightTabId = right.tabGroup.activeTabId as TabId;
    expect(rightTabId).not.toBe(a);
    const rightTab = store.getState().tabs[rightTabId];
    expect(rightTab).toMatchObject({
      path: "a.md",
      title: "a",
    });
    // isDirty lives in session runtime (ADR-0126), not the durable model;
    // cloneTabForSplit resets it so the new pane starts with a clean buffer.
    expect(store.getState().tabRuntime[rightTabId]?.isDirty).toBe(false);
  });

  it("splitEmptyPane anchors the new pane with an empty tab and never clones the source tab", () => {
    const userTab = store.getState().openTab({ path: "projects/Notes.md" });
    const sourcePane = store.getState().activePaneId;
    const userTabBefore = store.getState().tabs[userTab];

    const benchPane = store.getState().splitEmptyPane("vertical");

    expect(benchPane).not.toBeNull();
    expect(benchPane).not.toBe(sourcePane);
    expect(store.getState().activePaneId).toBe(benchPane);
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);
    const source = leaves.find((leaf) => leaf.id === sourcePane);
    const bench = leaves.find((leaf) => leaf.id === benchPane);
    expect(source?.tabGroup.tabIds).toEqual([userTab]);
    expect(bench?.tabGroup.tabIds).toHaveLength(1);
    const anchorId = bench?.tabGroup.activeTabId as TabId;
    expect(anchorId).not.toBe(userTab);
    expect(store.getState().tabs[anchorId]).toMatchObject({
      path: "view://empty",
      viewType: "empty",
      isPinned: true,
    });
    expect(store.getState().tabs[userTab]).toEqual(userTabBefore);
    expect(Object.keys(store.getState().tabs)).toHaveLength(2);

    // A fixture open in the new pane adds a sibling instead of repointing the
    // pinned anchor; closing it leaves the pane's identity intact.
    const fixture = store.getState().openTab({ path: "bench.md" });
    expect(fixture).not.toBe(anchorId);
    store.getState().closeTab(fixture);
    const benchAfter = collectLeaves(store.getState().root).find(
      (leaf) => leaf.id === benchPane,
    );
    expect(benchAfter?.tabGroup.tabIds).toEqual([anchorId]);
  });

  it("splitActivePane is a no-op when there is no active tab (Obsidian parity)", () => {
    const before = store.getState().root;
    store.getState().splitActivePane("vertical");
    // Root must remain a single leaf — no empty split created.
    expect(store.getState().root).toBe(before);
  });

  it("tab activation in one pane does not leak into another pane (Bug 1)", () => {
    const a = store.getState().openTab({ path: "a.md" });
    const b = store.getState().openTab({ path: "b.md" });
    store.getState().openTab({ path: "c.md" });
    const leavesBefore = collectLeaves(store.getState().root);
    store.getState().activateTab(leavesBefore[0].tabGroup.tabIds[2] as TabId);
    store.getState().splitActivePane("vertical");

    const leaves = collectLeaves(store.getState().root);
    const [left, right] = leaves;
    const rightActiveId = right.tabGroup.activeTabId;

    // Click around the LEFT pane's tabs — the right pane's active tab must
    // not follow along.
    store.getState().activatePane(left.id);
    store.getState().activateTab(a);
    store.getState().activateTab(b);

    const after = collectLeaves(store.getState().root);
    expect(after.find((l) => l.id === right.id)?.tabGroup.activeTabId).toBe(
      rightActiveId,
    );
  });

  it("closePane removes a leaf and unwraps single-child split", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const root = store.getState().root;
    expect(root.type).toBe("split");

    // Get the second leaf's id
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);
    const secondLeafId = leaves[1].id;

    store.getState().closePane(secondLeafId);

    const after = store.getState().root;
    // Should unwrap back to a single leaf
    expect(after.type).toBe("leaf");
  });

  it("closePane is no-op when only one pane remains", () => {
    const before = store.getState().root;
    const leafId = store.getState().activePaneId;
    store.getState().closePane(leafId);
    const after = store.getState().root;
    expect(after).toBe(before); // same reference = no-op
  });

  it("activatePane changes active pane", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);

    store.getState().activatePane(leaves[0].id);
    expect(store.getState().activePaneId).toBe(leaves[0].id);

    store.getState().activatePane(leaves[1].id);
    expect(store.getState().activePaneId).toBe(leaves[1].id);
  });

  it("activatePane is no-op for same pane", () => {
    const before = store.getState().activePaneId;
    store.getState().activatePane(before);
    expect(store.getState().activePaneId).toBe(before);
  });

  it("deep splits: split twice creates nested tree", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const leaves1 = collectLeaves(store.getState().root);
    expect(leaves1).toHaveLength(2);

    // Split the new (active) leaf again
    store.getState().splitActivePane("horizontal");
    const leaves2 = collectLeaves(store.getState().root);
    expect(leaves2).toHaveLength(3);

    const root = store.getState().root;
    expect(root.type).toBe("split");
    if (root.type === "split") {
      expect(root.orientation).toBe("vertical");
      // First child is still a leaf, second child is a horizontal split
      expect(root.children[0].type).toBe("leaf");
      expect(root.children[1].type).toBe("split");
    }
  });

  it("moveTabToPane moves a tab into another pane and pins it (ADR-043)", () => {
    const a = store.getState().openTab({ path: "a.md" });
    const b = store.getState().openTab({ path: "b.md" });
    store.getState().splitActivePane("horizontal"); // clones b into new pane
    const leaves = collectLeaves(store.getState().root);
    const [left, right] = leaves;
    const cloneId = right.tabGroup.activeTabId as TabId;

    store.getState().moveTabToPane(a, right.id, 0);

    const after = collectLeaves(store.getState().root);
    const afterLeft = after.find((l) => l.id === left.id)!;
    const afterRight = after.find((l) => l.id === right.id)!;
    expect(afterLeft.tabGroup.tabIds).toEqual([b]);
    expect(afterRight.tabGroup.tabIds).toEqual([a, cloneId]);
    expect(afterRight.tabGroup.activeTabId).toBe(a);
    expect(store.getState().activePaneId).toBe(right.id);
    expect(store.getState().tabs[a]).toMatchObject({
      isPinned: false,
    });
  });

  it("moveTabToPane is a no-op within the same pane", () => {
    const a = store.getState().openTab({ path: "a.md" });
    store.getState().openTab({ path: "b.md" });
    const before = store.getState().root;
    const paneId = store.getState().activePaneId;
    store.getState().moveTabToPane(a, paneId, 1);
    expect(store.getState().root).toBe(before); // same reference = no-op
  });

  it("moveTabToNewPane splits a new pane and moves the tab into it", () => {
    const a = store.getState().openTab({ path: "a.md" });
    const b = store.getState().openTab({ path: "b.md" });

    store
      .getState()
      .moveTabToNewPane(a, store.getState().activePaneId, "vertical");

    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);
    const newLeaf = leaves.find((l) => l.tabGroup.tabIds.includes(a))!;
    expect(newLeaf.tabGroup.activeTabId).toBe(a);
    const oldLeaf = leaves.find((l) => l.id !== newLeaf.id)!;
    expect(oldLeaf.tabGroup.tabIds).toEqual([b]);
    expect(store.getState().activePaneId).toBe(newLeaf.id);
    expect(store.getState().tabs[a]).toMatchObject({
      isPinned: false,
    });
  });
  it("moveTabToNewPane splits against a different target pane than the source tab pane", () => {
    store.getState().openTab({ path: "a.md" });
    const b = store.getState().openTab({ path: "b.md" });
    const pane1 = store.getState().activePaneId;

    // First split: a and b into separate panes
    store.getState().moveTabToNewPane(b, pane1, "vertical");
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);
    const pane2 = leaves.find((l) => l.tabGroup.tabIds.includes(b))!.id;

    // Add a third tab c to pane 1
    store.getState().activatePane(pane1);
    const c = store.getState().openTab({ path: "c.md" });

    // Move c (in pane 1) to split pane 2
    store.getState().moveTabToNewPane(c, pane2, "horizontal", "after");

    const finalLeaves = collectLeaves(store.getState().root);
    expect(finalLeaves).toHaveLength(3);
    const leafC = finalLeaves.find((l) => l.tabGroup.tabIds.includes(c))!;
    expect(leafC.tabGroup.tabIds).toEqual([c]);
    expect(store.getState().activePaneId).toBe(leafC.id);
  });


  describe("resize sashes (ADR-043 Phase 6)", () => {
    it("split children start with equal 0.5 sizes", () => {
      store.getState().openTab({ path: "a.md" });
      store.getState().splitActivePane("vertical");

      const root = store.getState().root;
      expect(root.type).toBe("split");
      if (root.type === "split") {
        expect(root.children[0].size).toBe(0.5);
        expect(root.children[1].size).toBe(0.5);
      }
    });

    it("resizeSplit writes normalized sizes onto the split children", () => {
      store.getState().openTab({ path: "a.md" });
      store.getState().splitActivePane("vertical");
      const root = store.getState().root;
      expect(root.type).toBe("split");
      if (root.type !== "split") return;
      const splitId = root.id;

      // Deliberately non-normalized (e.g. some error in pointer math).
      store.getState().resizeSplit(splitId, [0.75, 0.5]);

      const after = store.getState().root;
      expect(after.type).toBe("split");
      if (after.type === "split") {
        expect(after.children[0].size).toBeCloseTo(0.6, 5);
        expect(after.children[1].size).toBeCloseTo(0.4, 5);
      }
    });

    it("resizeSplit commits a tiny positive requested fraction from an overdrag", () => {
      store.getState().openTab({ path: "a.md" });
      store.getState().splitActivePane("vertical");
      const root = store.getState().root;
      if (root.type !== "split") return;
      const splitId = root.id;

      store.getState().resizeSplit(splitId, [Number.EPSILON, 1.4]);

      const after = store.getState().root;
      expect(after.type).toBe("split");
      if (after.type === "split") {
        expect(after.children[0].size).toBeGreaterThan(0);
        expect(after.children[1].size).toBeCloseTo(1, 10);
      }
    });

    it("resizeSplit is a no-op for an unknown split or wrong child count", () => {
      store.getState().openTab({ path: "a.md" });
      store.getState().splitActivePane("vertical");
      const before = store.getState().root;

      store.getState().resizeSplit("pane-ghost", [0.5, 0.5]);
      expect(store.getState().root).toBe(before);

      const root = store.getState().root;
      if (root.type === "split") {
        store.getState().resizeSplit(root.id, [0.9]); // only 1 of 2 sizes
        expect(store.getState().root).toBe(before);
      }
    });

    it("moveTabToNewPane placement 'before' puts the fresh pane first", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      const paneId = store.getState().activePaneId;

      store
        .getState()
        .moveTabToNewPane(a, paneId, "horizontal", "before");

      const root = store.getState().root;
      expect(root.type).toBe("split");
      if (root.type === "split") {
        expect(root.orientation).toBe("horizontal");
        expect(root.children[0].type).toBe("leaf");
        const first = root.children[0];
        if (first.type === "leaf") {
          expect(first.tabGroup.tabIds).toEqual([a]);
        }
        // The original pane keeps its remaining tab behind the fresh one.
        expect(collectLeaves(store.getState().root)[1].tabGroup.tabIds).toEqual([
          b,
        ]);
      }
    });
  });
  it("keeps stacked mode independent per pane and inherits it on split", () => {
    const firstTab = store.getState().openTab({ path: "a.md" });
    const firstPane = store.getState().activePaneId;
    store.getState().toggleStackedTabs();
    store.getState().splitActivePane("horizontal");
    const leaves = collectLeaves(store.getState().root);
    expect(leaves.find((leaf) => leaf.id === firstPane)?.tabGroup.isStacked).toBe(true);
    expect(leaves.find((leaf) => leaf.tabGroup.activeTabId !== firstTab)?.tabGroup.isStacked).toBe(true);
    const second = leaves.find((leaf) => leaf.id !== firstPane)!;
    store.getState().setStackedTabs(false, second.id);
    expect(collectLeaves(store.getState().root).map((leaf) => leaf.tabGroup.isStacked)).toEqual([true, false]);
  });
});
