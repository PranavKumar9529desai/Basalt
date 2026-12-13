import { describe, expect, it } from "vitest";
import {
  advanceDragSession,
  computeEdgeScrollVelocity,
  computeVirtualSlotRect,
  createPendingDragSession,
  hitTestVirtualGrid,
  nearestVirtualGridCardPath,
  reorderSelectedPaths,
  resolveGridDropOutcome,
} from "./gridDrag";

describe("reorderSelectedPaths", () => {
  it("moves a selected group as a block while preserving its order", () => {
    expect(reorderSelectedPaths(
      ["a", "b", "c", "d", "e"],
      ["b", "d"],
      "e",
    )).toEqual(["a", "c", "b", "d", "e"]);
  });

  it("leaves the order unchanged when dropped on a selected item", () => {
    const paths = ["a", "b", "c"];
    expect(reorderSelectedPaths(paths, ["a", "c"], "c")).toBe(paths);
  });
});

describe("virtual grid geometry", () => {
  const layout = {
    columnCount: 3,
    itemWidth: 220,
    itemHeight: 264,
    gap: 16,
    paddingInline: 16,
    paddingTop: 16,
  };
  const origin = { left: 0, top: 0, scrollTop: 0 };
  const paths = ["a", "b", "c", "d", "e"];

  it("computes a slot rect from its virtual index and applies scroll offset", () => {
    expect(computeVirtualSlotRect("d", 3, layout, origin)).toEqual({
      path: "d",
      left: 16,
      top: 296,
      width: 220,
      height: 264,
    });
    expect(computeVirtualSlotRect("d", 3, layout, { ...origin, scrollTop: 100 }).top).toBe(196);
  });

  it("hit-tests virtual slots without reading card DOM rects", () => {
    const hit = hitTestVirtualGrid(paths, layout, origin, 300, 100);
    expect(hit?.hit.path).toBe("b");
    expect(hit?.hit.inFolderZone).toBe(true);
    expect(hitTestVirtualGrid(paths, layout, origin, 10, 10)).toBeNull();
    expect(hitTestVirtualGrid(paths, layout, origin, 300, 600)).toBeNull();
  });

  it("reads the folder zone on both axes for cards and only vertically for list rows", () => {
    // x=430 is inside slot b but outside its center 60% horizontal band.
    const cardAxis = hitTestVirtualGrid(paths, layout, origin, 430, 100, "both");
    expect(cardAxis?.hit.path).toBe("b");
    expect(cardAxis?.hit.inFolderZone).toBe(false);

    const listAxis = hitTestVirtualGrid(paths, layout, origin, 430, 100, "vertical");
    expect(listAxis?.hit.path).toBe("b");
    expect(listAxis?.hit.inFolderZone).toBe(true);
  });

  it("finds the nearest slot when the pointer sits in a grid gap", () => {
    expect(nearestVirtualGridCardPath(paths, "e", layout, origin, 245, 100)).toBe("b");
    expect(nearestVirtualGridCardPath(paths, "a", layout, origin, 10, 10)).toBe("b");
    expect(nearestVirtualGridCardPath(paths, "e", layout, origin, 10, 10)).toBe("a");
    expect(nearestVirtualGridCardPath([], "a", layout, origin, 10, 10)).toBeNull();
  });

  it("computes edge auto-scroll velocity with a dead zone in the middle", () => {
    expect(computeEdgeScrollVelocity(10, 0, 500)).toBeLessThan(0);
    expect(computeEdgeScrollVelocity(495, 0, 500)).toBeGreaterThan(0);
    expect(computeEdgeScrollVelocity(250, 0, 500)).toBe(0);
    expect(computeEdgeScrollVelocity(10, 500, 0)).toBe(0);
  });
});

describe("advanceDragSession", () => {
  const items = new Map([
    ["DSA/Sliding Window", { path: "DSA/Sliding Window", is_folder: true }],
    ["DSA/alpha.md", { path: "DSA/alpha.md", is_folder: false }],
    ["DSA/beta.md", { path: "DSA/beta.md", is_folder: false }],
  ]);
  const cards = [
    { path: "DSA/Sliding Window", left: 16, top: 16, width: 220, height: 264 },
    { path: "DSA/alpha.md", left: 260, top: 16, width: 220, height: 264 },
    { path: "DSA/beta.md", left: 504, top: 16, width: 220, height: 264 },
  ];
  const rect = { left: 504, top: 16, width: 220, height: 264 } as DOMRect;

  it("reorders to the front on a folder outer edge and resets liveOrder inside the inner folder zone", () => {
    const baseOrder = ["DSA/Sliding Window", "DSA/alpha.md", "DSA/beta.md"];
    const session = createPendingDragSession(
      { path: "DSA/beta.md", is_folder: false },
      600,
      100,
      rect,
      220,
      264,
      baseOrder,
      cards,
    );

    // Outer left edge of card 0 (Sliding Window) -> reorders before Sliding Window.
    const edgeSnap = advanceDragSession(
      session,
      { clientX: 30, clientY: 120 } as unknown as PointerEvent,
      items,
      true,
      true,
    );
    expect(edgeSnap?.dropTargetPath).toBeNull();
    expect(edgeSnap?.liveOrder).toEqual(["DSA/beta.md", "DSA/Sliding Window", "DSA/alpha.md"]);

    // Center pocket of card 0 -> targets move into folder and restores startOrder visually.
    const innerSnap = advanceDragSession(
      session,
      { clientX: 120, clientY: 140 } as unknown as PointerEvent,
      items,
      true,
      true,
    );
    expect(innerSnap?.dropTargetPath).toBe("DSA/Sliding Window");
    expect(innerSnap?.liveOrder).toEqual(baseOrder);
    expect(resolveGridDropOutcome(session, baseOrder, true)).toEqual({
      kind: "move",
      paths: ["DSA/beta.md"],
      targetFolderPath: "DSA/Sliding Window",
    });
  });
});
