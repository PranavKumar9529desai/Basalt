import { describe, expect, it } from "vitest";
import { orderColumnsByIds } from "./columnDrag";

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
