import { describe, expect, it } from "vitest";
import {
  clamp,
  insertAlong,
  insertAlongWithHysteresis,
  normalizeRect,
  rectContains,
  spread,
  validRect,
  type DropRect,
} from "./dragGeometry";

describe("dragGeometry", () => {
  it("normalizes RectLike values from left/top/right/bottom and clamps negatives", () => {
    expect(
      normalizeRect({ left: 10, top: 20, right: 110, bottom: 70 }),
    ).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(normalizeRect({ x: 5, y: 5, width: -20, height: 10 })).toEqual({
      x: 5,
      y: 5,
      width: 0,
      height: 10,
    });
    expect(normalizeRect(null)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it("checks containment and validity accurately", () => {
    const rect: DropRect = { x: 10, y: 20, width: 100, height: 50 };
    expect(validRect(rect)).toBe(true);
    expect(validRect({ x: 0, y: 0, width: 0, height: 50 })).toBe(false);
    expect(rectContains(rect, 10, 20)).toBe(true);
    expect(rectContains(rect, 109, 69)).toBe(true);
    expect(rectContains(rect, 110, 69)).toBe(false);
    expect(rectContains(rect, 109, 70)).toBe(false);
  });

  it("clamps and spreads numeric arrays", () => {
    expect(clamp(5, 10, 20)).toBe(10);
    expect(clamp(25, 10, 20)).toBe(20);
    expect(clamp(15, 10, 20)).toBe(15);
    expect(spread([])).toBe(0);
    expect(spread([10, 40, 25])).toBe(30);
  });
});

describe("insertAlong", () => {
  const rows: DropRect[] = [
    { x: 0, y: 0, width: 100, height: 40 },
    { x: 0, y: 48, width: 100, height: 40 },
    { x: 0, y: 96, width: 100, height: 40 },
  ];

  it("handles empty lists", () => {
    expect(insertAlong([], 50, "y")).toEqual({ index: 0, boundary: 0 });
  });

  it("returns midpoint insertion index and leading/trailing edge boundary", () => {
    expect(insertAlong(rows, 10, "y")).toEqual({ index: 0, boundary: 0 });
    expect(insertAlong(rows, 25, "y")).toEqual({ index: 1, boundary: 48 });
    expect(insertAlong(rows, 67, "y")).toEqual({ index: 1, boundary: 48 });
    expect(insertAlong(rows, 68, "y")).toEqual({ index: 2, boundary: 96 });
    expect(insertAlong(rows, 200, "y")).toEqual({ index: 3, boundary: 136 });
  });

  it("supports horizontal axis", () => {
    const lanes: DropRect[] = [
      { x: 0, y: 0, width: 200, height: 500 },
      { x: 212, y: 0, width: 200, height: 500 },
    ];
    expect(insertAlong(lanes, 99, "x")).toEqual({ index: 0, boundary: 0 });
    expect(insertAlong(lanes, 101, "x")).toEqual({ index: 1, boundary: 212 });
    expect(insertAlong(lanes, 400, "x")).toEqual({ index: 2, boundary: 412 });
  });
});

describe("insertAlongWithHysteresis", () => {
  const rows: DropRect[] = [
    { x: 0, y: 0, width: 100, height: 40 }, // mid 20
    { x: 0, y: 48, width: 100, height: 40 }, // mid 68
    { x: 0, y: 96, width: 100, height: 40 }, // mid 116
  ];

  it("holds current index within hysteresis margin when moving forward", () => {
    expect(insertAlongWithHysteresis(rows, 24, "y", 0, 6)).toEqual({
      index: 0,
      boundary: 0,
    });
    expect(insertAlongWithHysteresis(rows, 26, "y", 0, 6)).toEqual({
      index: 1,
      boundary: 48,
    });
  });

  it("holds current index within hysteresis margin when moving backward", () => {
    expect(insertAlongWithHysteresis(rows, 64, "y", 2, 6)).toEqual({
      index: 2,
      boundary: 96,
    });
    expect(insertAlongWithHysteresis(rows, 61, "y", 2, 6)).toEqual({
      index: 1,
      boundary: 48,
    });
  });
});
