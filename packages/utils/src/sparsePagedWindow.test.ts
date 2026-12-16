import { describe, expect, it } from "vitest";
import { SparsePagedWindow } from "./sparsePagedWindow";

describe("SparsePagedWindow", () => {
  it("stores a page at its offset slots and records the total count", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b", "c"], 25000);

    expect(window.totalCount).toBe(25000);
    expect(window.loadedCount).toBe(3);
    expect(window.get(0)).toBe("a");
    expect(window.get(2)).toBe("c");
    expect(window.has(3)).toBe(false);
    expect(window.get(3)).toBeUndefined();
  });

  it("anchors a jump page at 24000 while preserving earlier pages", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b", "c"], 25000);
    window.setPage(24000, ["x", "y"], 25000);

    expect(window.get(0)).toBe("a");
    expect(window.get(24000)).toBe("x");
    expect(window.get(24001)).toBe("y");
    expect(window.has(120)).toBe(false);
    expect(window.loadedCount).toBe(5);

    const sparse = window.toSparseArray();
    expect(sparse.length).toBe(24002);
    expect(sparse[0]).toBe("a");
    expect(sparse[24000]).toBe("x");
    expect(24000 in sparse).toBe(true);
    expect(120 in sparse).toBe(false);
    expect(sparse[120]).toBeUndefined();
  });

  it("overwrites slots from a later page at the same offset", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b", "c"], 25000);
    window.setPage(0, ["a2"], 25000);

    expect(window.get(0)).toBe("a2");
    expect(window.get(1)).toBe("b");
    expect(window.loadedCount).toBe(3);
  });

  it("prunes slots past a shrunken total count", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b", "c"], 25000);
    window.setPage(24000, ["x", "y"], 25000);
    window.setPage(0, ["a"], 10);

    expect(window.totalCount).toBe(10);
    expect(window.has(24000)).toBe(false);
    expect(window.get(24000)).toBeUndefined();
    expect(window.toSparseArray().length).toBe(3);
  });

  it("drops page items at or past the total count", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(8, ["a", "b", "c"], 10);

    expect(window.get(8)).toBe("a");
    expect(window.get(9)).toBe("b");
    expect(window.has(10)).toBe(false);
    expect(window.loadedCount).toBe(2);
  });

  it("finds the first missing index in a range", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b", "c"], 25000);
    window.setPage(24000, ["x", "y"], 25000);

    expect(window.firstMissingIndex(0, 2)).toBeUndefined();
    expect(window.firstMissingIndex(0, 10)).toBe(3);
    expect(window.firstMissingIndex(24000, 24005)).toBe(24002);
    expect(window.firstMissingIndex(23998, 24000)).toBe(23998);
  });

  it("clear empties slots and resets the total count", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b"], 25000);
    window.clear();

    expect(window.totalCount).toBe(0);
    expect(window.loadedCount).toBe(0);
    expect(window.get(0)).toBeUndefined();
    expect(window.toSparseArray()).toEqual([]);
  });

  it("records the total count from an empty page", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, [], 42);

    expect(window.totalCount).toBe(42);
    expect(window.loadedCount).toBe(0);
    expect(window.toSparseArray()).toEqual([]);
  });

  it("skips slots before index zero for a negative offset", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(-1, ["a", "b"], 10);

    expect(window.get(0)).toBe("b");
    expect(window.has(1)).toBe(false);
    expect(window.loadedCount).toBe(1);
  });
});
