import { describe, expect, it } from "vitest";
import {
  GRID_DRAG_MINI_PAPER_HEIGHT,
  GRID_DRAG_MINI_PAPER_WIDTH,
  GRID_DRAG_PICKUP_MS,
  GRID_DRAG_SETTLE_MS,
  resolveGridDragOverlayFrame,
} from "./gridDragOverlay";
import type { ActiveGridDrag, SettlingGridDrag } from "./gridDragTypes";

const phase = { collapsed: false, tracking: false, expanded: false };

function dragFrame(overrides: Partial<ActiveGridDrag> = {}): ActiveGridDrag {
  return {
    sessionId: 1,
    sourcePath: "DSA/alpha.md",
    isFolder: false,
    movingCount: 1,
    currentX: 300,
    currentY: 400,
    offsetX: 20,
    offsetY: 30,
    magneticX: 0,
    magneticY: 0,
    width: 220,
    height: 264,
    sourceRect: { left: 20, top: 30, width: 220, height: 264 },
    grabX: 0.5,
    grabY: 0.5,
    dropTargetPath: null,
    liveOrder: ["DSA/alpha.md"],
    ...overrides,
  };
}

function settleFrame(
  overrides: Partial<SettlingGridDrag> = {},
): SettlingGridDrag {
  return {
    sessionId: 1,
    sourcePath: "DSA/alpha.md",
    isFolder: false,
    movingCount: 1,
    fromX: 100,
    fromY: 200,
    grabX: 0.5,
    grabY: 0.5,
    targetRect: { left: 300, top: 100, width: 220, height: 264 },
    ...overrides,
  };
}

describe("resolveGridDragOverlayFrame", () => {
  it("returns null without an active drag or settle", () => {
    expect(resolveGridDragOverlayFrame(null, null, phase)).toBeNull();
  });

  it("scales the pickup frame to the source card rect", () => {
    const frame = resolveGridDragOverlayFrame(
      dragFrame(),
      null,
      phase,
    );
    expect(frame).toMatchObject({
      phase: "pickup",
      isPill: false,
      width: GRID_DRAG_MINI_PAPER_WIDTH,
      height: GRID_DRAG_MINI_PAPER_HEIGHT,
      tx: 20,
      ty: 30,
      transition: "none",
      opacity: 1,
    });
    expect(frame?.sx).toBeCloseTo(220 / GRID_DRAG_MINI_PAPER_WIDTH);
    expect(frame?.sy).toBeCloseTo(264 / GRID_DRAG_MINI_PAPER_HEIGHT);
  });

  it("anchors the active frame to the cursor with magnetic offset and grab point", () => {
    const frame = resolveGridDragOverlayFrame(
      dragFrame({ grabX: 0.25, magneticX: 12, magneticY: -8 }),
      null,
      { ...phase, collapsed: true },
    );
    expect(frame?.phase).toBe("active");
    expect(frame?.tx).toBeCloseTo(300 + 12 - 0.25 * GRID_DRAG_MINI_PAPER_WIDTH);
    expect(frame?.ty).toBeCloseTo(400 - 8 - 0.5 * GRID_DRAG_MINI_PAPER_HEIGHT);
    expect(frame?.transition).toBe(
      `transform ${GRID_DRAG_PICKUP_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`,
    );
    expect(frame?.sx).toBe(1);
    expect(frame?.sy).toBe(1);
  });

  it("drops the transition once tracking and uses pill dimensions for folders", () => {
    const frame = resolveGridDragOverlayFrame(
      dragFrame({ isFolder: true }),
      null,
      { ...phase, collapsed: true, tracking: true },
    );
    expect(frame).toMatchObject({
      phase: "active",
      isPill: true,
      width: 220,
      height: 40,
      transition: "none",
    });
  });

  it("resolves both settle legs and retargets the expanded frame", () => {
    const initial = resolveGridDragOverlayFrame(null, settleFrame(), phase);
    expect(initial).toMatchObject({
      phase: "settling",
      tx: 100 - 0.5 * GRID_DRAG_MINI_PAPER_WIDTH,
      ty: 200 - 0.5 * GRID_DRAG_MINI_PAPER_HEIGHT,
      opacity: 1,
      transition: "none",
    });

    const expanded = resolveGridDragOverlayFrame(null, settleFrame(), {
      ...phase,
      expanded: true,
    });
    expect(expanded).toMatchObject({
      phase: "settling",
      tx: 300 + 220 / 2 - GRID_DRAG_MINI_PAPER_WIDTH / 2,
      ty: 100 + 264 * 0.56 - GRID_DRAG_MINI_PAPER_HEIGHT,
      sx: 0.65,
      sy: 0.65,
      opacity: 0,
      transition: `transform ${GRID_DRAG_SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${GRID_DRAG_SETTLE_MS}ms ease-out`,
    });
  });
});
