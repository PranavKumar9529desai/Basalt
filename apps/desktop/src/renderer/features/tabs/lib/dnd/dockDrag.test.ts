/**
 * Dock drag target resolution tests (ADR-043 §3) — pure geometry.
 */
import { describe, expect, it } from "vitest";
import {
  gapIndex,
  resolveDropTarget,
  type DockGroupStripSpan,
  type TabSpan,
} from "./dockDrag";

const tabs = (ids: readonly string[], lefts = [0, 40, 80]): TabSpan[] =>
  ids.map((id, i) => ({ id, left: lefts[i], right: lefts[i] + 30 }));

describe("gapIndex", () => {
  it("inserts before the first tab when the pointer is left of its midpoint", () => {
    expect(gapIndex(tabs(["a", "b", "c"]), 5)).toBe(0);
  });

  it("inserts between tabs by midpoint", () => {
    // a midpoint = 15, b midpoint = 55.
    expect(gapIndex(tabs(["a", "b", "c"]), 40)).toBe(1);
    expect(gapIndex(tabs(["a", "b", "c"]), 70)).toBe(2);
  });

  it("appends past the last tab's midpoint", () => {
    expect(gapIndex(tabs(["a", "b", "c"]), 120)).toBe(3);
  });
});

describe("resolveDropTarget", () => {
  const dock = { top: 0, bottom: 400 };
  // Strips sit clear of the dock's 20px edge bands so split zones exist.
  const dockGroupStripSpans: DockGroupStripSpan[] = [
    { groupId: "g1", top: 40, bottom: 80, tabs: tabs(["t1", "t2", "t3"]) },
    { groupId: "g2", top: 240, bottom: 280, tabs: tabs(["t4", "t5"]) },
  ];

  it("reorders inside the origin group's strip", () => {
    const target = resolveDropTarget(
      dock,
      20,
      dockGroupStripSpans,
      "g1",
      40,
      60,
    );
    expect(target).toEqual({ kind: "reorder", groupId: "g1", index: 1 });
  });

  it("merges onto another group's strip with a gap index", () => {
    const target = resolveDropTarget(
      dock,
      20,
      dockGroupStripSpans,
      "g1",
      100,
      260,
    );
    expect(target).toEqual({ kind: "merge", groupId: "g2", index: 2 });
  });

  it("splits before/after in the dock's edge bands", () => {
    expect(
      resolveDropTarget(dock, 20, dockGroupStripSpans, "g1", 10, 5),
    ).toEqual({
      kind: "split",
      position: "before",
    });
    expect(
      resolveDropTarget(dock, 20, dockGroupStripSpans, "g1", 10, 395),
    ).toEqual({
      kind: "split",
      position: "after",
    });
  });

  it("resolves to null in the unowned gap between groups", () => {
    expect(
      resolveDropTarget(dock, 20, dockGroupStripSpans, "g1", 10, 120),
    ).toBeNull();
  });
});
