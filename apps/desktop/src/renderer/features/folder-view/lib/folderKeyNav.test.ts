import { describe, expect, it } from "vitest";
import {
  findVirtualIndexForPath,
  isAppendOnlyOrder,
  sparseIndexForPath,
  stepGridCursor,
} from "./folderKeyNav";

describe("stepGridCursor", () => {
  it("returns null for an empty collection or a non-navigation key", () => {
    expect(stepGridCursor(0, 3, 0, "ArrowRight")).toBeNull();
    expect(stepGridCursor(5, 3, 1, "Tab")).toBeNull();
  });

  it("moves horizontally within a grid row and clamps at both edges", () => {
    expect(stepGridCursor(7, 3, 1, "ArrowRight")).toBe(2);
    expect(stepGridCursor(7, 3, 2, "ArrowRight")).toBe(2);
    expect(stepGridCursor(7, 3, 0, "ArrowLeft")).toBe(0);
    expect(stepGridCursor(7, 3, 4, "ArrowLeft")).toBe(3);
  });

  it("moves vertically by a full row and clamps on the last row", () => {
    expect(stepGridCursor(7, 3, 1, "ArrowDown")).toBe(4);
    expect(stepGridCursor(7, 3, 4, "ArrowDown")).toBe(4);
    expect(stepGridCursor(7, 3, 4, "ArrowUp")).toBe(1);
    expect(stepGridCursor(7, 3, 1, "ArrowUp")).toBe(1);
  });

  it("treats a one-column list as vertical-only", () => {
    expect(stepGridCursor(4, 1, 1, "ArrowDown")).toBe(2);
    expect(stepGridCursor(4, 1, 1, "ArrowUp")).toBe(0);
    expect(stepGridCursor(4, 1, 1, "ArrowRight")).toBeNull();
    expect(stepGridCursor(4, 1, 1, "ArrowLeft")).toBeNull();
  });

  it("supports Home, End, PageUp, and PageDown", () => {
    expect(stepGridCursor(30, 3, 15, "Home")).toBe(0);
    expect(stepGridCursor(30, 3, 15, "End")).toBe(29);
    expect(stepGridCursor(30, 3, 15, "PageDown")).toBe(27);
    expect(stepGridCursor(30, 3, 15, "PageUp")).toBe(3);
    expect(stepGridCursor(30, 3, 29, "PageDown")).toBe(29);
    expect(stepGridCursor(30, 3, 0, "PageUp")).toBe(0);
  });

  it("maps a dense path to its sparse virtual index past holes", () => {
    const sparse = [{ path: "a.md" }, undefined, undefined, { path: "d.md" }];
    expect(sparseIndexForPath(sparse, "a.md")).toBe(0);
    expect(sparseIndexForPath(sparse, "d.md")).toBe(3);
    expect(sparseIndexForPath(sparse, "missing.md")).toBe(-1);
  });

  it("spans the full virtual list: End and frontier crossings use totalCount, not the loaded subset", () => {
    expect(stepGridCursor(25000, 1, 0, "End")).toBe(24999);
    expect(stepGridCursor(25000, 3, 0, "End")).toBe(24999);
    // Crossing from the last loaded slot (119) into the unloaded range.
    expect(stepGridCursor(25000, 1, 119, "ArrowDown")).toBe(120);
    expect(stepGridCursor(25000, 1, 24880, "PageDown")).toBe(24880 + 4);
    expect(stepGridCursor(25000, 1, 24999, "ArrowDown")).toBe(24999);
  });

  it("resolves a path to its virtual index through the sparse window", () => {
    const sparse = new Map<number, { path: string }>([[24000, { path: "last.md" }]]);
    expect(findVirtualIndexForPath(25000, (i) => sparse.get(i), "last.md")).toBe(24000);
    expect(findVirtualIndexForPath(25000, (i) => sparse.get(i), "missing.md")).toBe(-1);
    expect(findVirtualIndexForPath(0, (i) => sparse.get(i), "last.md")).toBe(-1);
  });

  it("detects append-only order changes for FLIP skipping", () => {
    expect(isAppendOnlyOrder(["a", "b"], ["a", "b", "c"])).toBe(true);
    expect(isAppendOnlyOrder([], ["a"])).toBe(true);
    expect(isAppendOnlyOrder(["a", "b"], ["a", "b"])).toBe(false);
    expect(isAppendOnlyOrder(["a", "b"], ["b", "a", "c"])).toBe(false);
    expect(isAppendOnlyOrder(["a", "b", "c"], ["a", "b"])).toBe(false);
  });

  it("enters the grid at the first item for forward navigation when no cursor exists", () => {
    expect(stepGridCursor(5, 3, null, "ArrowRight")).toBe(0);
    expect(stepGridCursor(5, 3, null, "ArrowDown")).toBe(0);
    expect(stepGridCursor(5, 3, null, "End")).toBe(4);
    expect(stepGridCursor(5, 3, null, "Tab")).toBeNull();
  });
});
