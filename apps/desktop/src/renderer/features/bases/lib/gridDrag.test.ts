import { describe, expect, it } from "vitest";
import {
  advanceDragSession,
  createPendingDragSession,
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
