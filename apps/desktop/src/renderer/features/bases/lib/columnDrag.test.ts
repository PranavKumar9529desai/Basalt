import { describe, expect, it } from "vitest";
import { orderColumnsByIds, targetIndexForPointer } from "./columnDrag";

const rects = [
  { id: "a", left: 0, width: 100 },
  { id: "b", left: 100, width: 100 },
  { id: "c", left: 200, width: 100 },
];

describe("targetIndexForPointer", () => {
  it("targets the last column whose midpoint is left of the pointer", () => {
    expect(targetIndexForPointer(rects, 10)).toBe(0);
    expect(targetIndexForPointer(rects, 49)).toBe(0);
    expect(targetIndexForPointer(rects, 50)).toBe(0);
    expect(targetIndexForPointer(rects, 51)).toBe(0);
    expect(targetIndexForPointer(rects, 149)).toBe(0);
    expect(targetIndexForPointer(rects, 151)).toBe(1);
    expect(targetIndexForPointer(rects, 251)).toBe(2);
    expect(targetIndexForPointer(rects, 9999)).toBe(2);
    expect(targetIndexForPointer(rects, -50)).toBe(0);
    expect(targetIndexForPointer([], 100)).toBe(0);
  });
});

describe("orderColumnsByIds", () => {
  const columns = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("returns committed order without a preview", () => {
    expect(orderColumnsByIds(columns, null)).toEqual(columns);
    expect(orderColumnsByIds(columns, [])).toEqual(columns);
    expect(orderColumnsByIds(columns, undefined)).toEqual(columns);
  });

  it("leads with preview sequence and appends unknown columns in place", () => {
    expect(orderColumnsByIds(columns, ["c", "a"]).map((c) => c.id)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
  });

  it("drops preview ids that no longer exist", () => {
    expect(orderColumnsByIds(columns, ["c", "gone", "a"]).map((c) => c.id)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
  });
});
