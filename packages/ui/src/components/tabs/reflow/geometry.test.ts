import { describe, expect, it } from "vitest";
import {
  computeReflow,
  EMPTY_REFLOW,
  type RectMap,
  type TabRect,
} from "./geometry";

function rects(spec: Array<[id: string, x: number, width?: number]>): RectMap {
  return rectsAt(spec.map(([id, x, width]) => [id, x, 0, width]));
}

function rectsAt(
  spec: Array<[id: string, x: number, y: number, width?: number]>,
): RectMap {
  return new Map<string, TabRect>(
    spec.map(([id, x, y, width = 100]) => [
      id,
      { id, x, y, width, height: 35 },
    ]),
  );
}

describe("computeReflow", () => {
  it("does nothing on first mount", () => {
    expect(
      computeReflow(new Map(), rects([["a", 0]]), { currentIds: ["a"] }),
    ).toEqual(EMPTY_REFLOW);
  });

  it("does nothing when no pill survives", () => {
    expect(
      computeReflow(
        rects([
          ["a", 0],
          ["b", 100],
        ]),
        new Map(),
        { currentIds: ["p"] },
      ),
    ).toEqual(EMPTY_REFLOW);
  });

  it("does nothing on a full replacement such as the empty-placeholder swap", () => {
    expect(
      computeReflow(
        rects([
          ["a", 0],
          ["b", 100],
        ]),
        rects([["p", 0]]),
        {
          currentIds: ["p"],
        },
      ),
    ).toEqual(EMPTY_REFLOW);
  });

  it("slides only the survivors of a middle close and exits the removed pill", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
        ["c", 200],
      ]),
      rects([
        ["a", 0],
        ["c", 100],
      ]),
      { currentIds: ["a", "c"] },
    );
    expect(plan.moves).toEqual([
      { id: "c", dx: 100, dy: 0, fromWidth: 100, toWidth: 100 },
    ]);
    expect(plan.exits.map((exit) => exit.id)).toEqual(["b"]);
    expect(plan.entries).toEqual([]);
  });

  it("slides every survivor after a first-tab close", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
        ["c", 200],
      ]),
      rects([
        ["b", 0],
        ["c", 100],
      ]),
      { currentIds: ["b", "c"] },
    );
    expect(plan.moves.map((move) => [move.id, move.dx])).toEqual([
      ["b", 100],
      ["c", 100],
    ]);
  });

  it("has no horizontal motion on a last-tab close", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
        ["c", 200],
      ]),
      rects([
        ["a", 0],
        ["b", 100],
      ]),
      { currentIds: ["a", "b"] },
    );
    expect(plan.moves).toEqual([]);
    expect(plan.exits.map((exit) => exit.id)).toEqual(["c"]);
  });

  it("treats a bulk close as one plan", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
        ["c", 200],
        ["d", 300],
      ]),
      rects([
        ["a", 0],
        ["d", 100],
      ]),
      { currentIds: ["a", "d"] },
    );
    expect(plan.moves).toEqual([
      { id: "d", dx: 200, dy: 0, fromWidth: 100, toWidth: 100 },
    ]);
    expect(plan.exits.map((exit) => exit.id)).toEqual(["b", "c"]);
  });

  it("does not treat a hidden tab that leaves the window as a close", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["hidden", 100],
        ["b", 200],
      ]),
      rects([
        ["a", 0],
        ["b", 100],
      ]),
      { currentIds: ["a", "hidden", "b"] },
    );
    expect(plan.exits).toEqual([]);
    expect(plan.moves.map((move) => [move.id, move.dx])).toEqual([["b", 100]]);
  });

  it("carries a width delta in the same move", () => {
    const plan = computeReflow(
      rects([
        ["a", 0, 70],
        ["b", 70, 70],
      ]),
      rects([
        ["a", 0, 100],
        ["b", 100, 100],
      ]),
      {
        currentIds: ["a", "b"],
      },
    );
    expect(plan.moves).toEqual([
      { id: "a", dx: 0, dy: 0, fromWidth: 70, toWidth: 100 },
      { id: "b", dx: -30, dy: 0, fromWidth: 70, toWidth: 100 },
    ]);
  });

  it("keeps the previous width when widths are frozen", () => {
    const plan = computeReflow(
      rects([
        ["a", 0, 70],
        ["b", 70, 70],
      ]),
      rects([
        ["a", 0, 100],
        ["b", 100, 100],
      ]),
      { currentIds: ["a", "b"], freezeWidth: true },
    );
    expect(plan.moves).toEqual([
      { id: "b", dx: -30, dy: 0, fromWidth: 70, toWidth: 70, frozen: true },
    ]);
  });

  it("fades a mid-strip insertion in place and slides its right neighbours", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
      ]),
      rects([
        ["a", 0],
        ["n", 100],
        ["b", 200],
      ]),
      { currentIds: ["a", "n", "b"] },
    );
    expect(plan.entries).toEqual([{ id: "n", kind: "fade" }]);
    expect(plan.moves.map((move) => [move.id, move.dx])).toEqual([["b", -100]]);
  });

  it("slides a right-edge insertion in from the clip edge", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
      ]),
      rects([
        ["a", 0],
        ["b", 100],
        ["n", 200],
      ]),
      { currentIds: ["a", "b", "n"], edgeX: 300 },
    );
    expect(plan.entries).toEqual([{ id: "n", kind: "edge", fromX: 300 }]);
    expect(plan.moves).toEqual([]);
  });

  it("slides a reorder from pre-drop slots", () => {
    const plan = computeReflow(
      rects([
        ["a", 0],
        ["b", 100],
        ["c", 200],
      ]),
      rects([
        ["b", 0],
        ["a", 100],
        ["c", 200],
      ]),
      { currentIds: ["b", "a", "c"] },
    );
    expect(plan.moves.map((move) => [move.id, move.dx])).toEqual([
      ["b", 100],
      ["a", -100],
    ]);
    expect(plan.exits).toEqual([]);
    expect(plan.entries).toEqual([]);
  });

  it("slides a survivor vertically when its slot moves down", () => {
    const plan = computeReflow(
      rectsAt([
        ["a", 0, 0],
        ["b", 100, 0],
      ]),
      rectsAt([
        ["a", 0, 0],
        ["b", 100, 40],
      ]),
      { currentIds: ["a", "b"] },
    );
    expect(plan.moves).toEqual([
      { id: "b", dx: 0, dy: -40, fromWidth: 100, toWidth: 100 },
    ]);
    expect(plan.exits).toEqual([]);
    expect(plan.entries).toEqual([]);
  });

  it("carries horizontal and vertical deltas in the same move", () => {
    const plan = computeReflow(
      rectsAt([
        ["a", 0, 0],
        ["b", 100, 60],
      ]),
      rectsAt([
        ["a", 0, 0],
        ["b", 130, 20],
      ]),
      { currentIds: ["a", "b"] },
    );
    expect(plan.moves).toEqual([
      { id: "b", dx: -30, dy: 40, fromWidth: 100, toWidth: 100 },
    ]);
  });

  it("snaps sub-pixel deltas on both axes to zero", () => {
    const plan = computeReflow(
      rectsAt([
        ["a", 0, 0.2],
        ["b", 10.2, 0],
      ]),
      rectsAt([
        ["a", 0.4, 0.4],
        ["b", 10.4, 0.3],
      ]),
      { currentIds: ["a", "b"] },
    );
    expect(plan.moves).toEqual([]);
  });

  it("is instant under reduced motion", () => {
    expect(
      computeReflow(
        rects([
          ["a", 0],
          ["b", 100],
        ]),
        rects([["a", 0]]),
        {
          currentIds: ["a"],
          reducedMotion: true,
        },
      ),
    ).toEqual(EMPTY_REFLOW);
  });
});
