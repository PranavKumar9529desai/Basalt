import { describe, expect, it } from "vitest";
import { reorderSelectedPaths } from "./gridDrag";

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
