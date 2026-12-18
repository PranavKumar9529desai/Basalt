import { describe, expect, it } from "vitest";
import { placePanel } from "./contextMenuPlacement";

const viewport = { width: 1200, height: 800 };
const point = (x: number, y: number) => ({ x, y, width: 0, height: 0 });
const row = (x: number, y: number) => ({ x, y, width: 180, height: 28 });

describe("placePanel", () => {
  it("opens a root menu below the pointer when it fits", () => {
    expect(placePanel(point(100, 100), { width: 240, height: 320 }, viewport, "below"))
      .toEqual({ x: 100, y: 104, side: "bottom" });
  });

  it("flips a root menu above the pointer near the bottom edge", () => {
    const placement = placePanel(point(100, 700), { width: 240, height: 320 }, viewport, "below");
    expect(placement.side).toBe("top");
    expect(placement.y).toBe(376);
  });

  it("clamps a root menu that fits on neither side", () => {
    const placement = placePanel(point(100, 400), { width: 240, height: 780 }, viewport, "below");
    expect(placement.y).toBe(8);
  });

  it("opens a submenu to the right of its trigger row", () => {
    expect(placePanel(row(300, 200), { width: 200, height: 260 }, viewport, "beside"))
      .toEqual({ x: 484, y: 200, side: "right" });
  });

  it("flips a submenu to the left when the right edge is too close", () => {
    const placement = placePanel(row(900, 200), { width: 200, height: 260 }, viewport, "beside");
    expect(placement.side).toBe("left");
    expect(placement.x).toBe(696);
  });

  it("shifts a submenu up so its bottom stays in the viewport", () => {
    const placement = placePanel(row(300, 700), { width: 200, height: 260 }, viewport, "beside");
    expect(placement.side).toBe("right");
    expect(placement.y).toBe(532);
  });

  it("keeps the submenu horizontally clamped when it flips left near the left edge", () => {
    const placement = placePanel(row(100, 200), { width: 200, height: 260 }, viewport, "beside");
    expect(placement.x).toBe(284);
    expect(placement.side).toBe("right");
  });
});
