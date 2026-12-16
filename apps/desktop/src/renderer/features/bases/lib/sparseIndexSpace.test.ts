import { describe, expect, it } from "vitest";
import { SparsePagedWindow } from "@workspace/utils";
import type { BaseGroup, BaseRow } from "../types";
import {
  buildRowKeyIndex,
  flatToVisualIndex,
  groupSegments,
  remapFlatIndexByRowKey,
  segmentsFromLoadedRows,
  visualCountForSegments,
  visualSlotAt,
} from "./sparseIndexSpace";

function makeGroup(id: string, count: number): BaseGroup {
  return {
    id,
    label: id,
    count,
    key: { type: "text", value: id },
  } as BaseGroup;
}

function makeRow(path: string, group: string | null = null): BaseRow {
  return { path, cells: {}, group } as BaseRow;
}

describe("groupSegments", () => {
  it("derives flat ranges from group counts without loading rows", () => {
    const segments = groupSegments(
      [makeGroup("todo", 2), makeGroup("done", 1)],
      3,
    );

    expect(segments).toEqual([
      { group: makeGroup("todo", 2), flatStart: 0, count: 2 },
      { group: makeGroup("done", 1), flatStart: 2, count: 1 },
    ]);
  });

  it("keeps an empty group as a zero-count segment", () => {
    const segments = groupSegments(
      [makeGroup("todo", 1), makeGroup("null:", 0)],
      1,
    );

    expect(segments).toHaveLength(2);
    expect(segments![1]).toMatchObject({ flatStart: 1, count: 0 });
  });

  it("returns null when group counts do not sum to the flat total", () => {
    expect(groupSegments([makeGroup("todo", 5)], 3)).toBeNull();
  });

  it("returns one ungrouped segment when there are no groups", () => {
    expect(groupSegments([], 25000)).toEqual([
      { group: null, flatStart: 0, count: 25000 },
    ]);
  });
});

describe("visual mapping over segments", () => {
  const segments = groupSegments(
    [makeGroup("todo", 2), makeGroup("done", 1)],
    3,
  )!;

  it("excludes group headers from flat indices", () => {
    expect(visualCountForSegments(segments, false)).toBe(5);
    expect(visualSlotAt(0, segments, false)).toMatchObject({ kind: "header" });
    expect(visualSlotAt(1, segments, false)).toEqual({
      kind: "row",
      flatIndex: 0,
      segmentIndex: 0,
    });
    expect(visualSlotAt(2, segments, false)).toEqual({
      kind: "row",
      flatIndex: 1,
      segmentIndex: 0,
    });
    expect(visualSlotAt(3, segments, false)).toMatchObject({ kind: "header" });
    expect(visualSlotAt(4, segments, false)).toEqual({
      kind: "row",
      flatIndex: 2,
      segmentIndex: 1,
    });
    expect(visualSlotAt(5, segments, false)).toBeUndefined();
  });

  it("maps flat indices to visual indices across headers", () => {
    expect(flatToVisualIndex(0, segments, false)).toBe(1);
    expect(flatToVisualIndex(1, segments, false)).toBe(2);
    expect(flatToVisualIndex(2, segments, false)).toBe(4);
    expect(flatToVisualIndex(3, segments, false)).toBeUndefined();
  });

  it("includes empty-group headers only when asked, without shifting flat rows", () => {
    const withEmpty = groupSegments(
      [makeGroup("todo", 1), makeGroup("null:", 0)],
      1,
    )!;

    expect(visualCountForSegments(withEmpty, false)).toBe(2);
    expect(visualCountForSegments(withEmpty, true)).toBe(3);
    expect(visualSlotAt(2, withEmpty, true)).toMatchObject({ kind: "header" });
    expect(flatToVisualIndex(0, withEmpty, true)).toBe(1);
  });

  it("preserves flat row order across layouts sharing the segments", () => {
    const flatOrder = segments.flatMap((segment) =>
      Array.from(
        { length: segment.count },
        (_, index) => segment.flatStart + index,
      ),
    );

    expect(flatOrder).toEqual([0, 1, 2]);
    for (const flatIndex of flatOrder) {
      const visual = flatToVisualIndex(flatIndex, segments, false)!;
      expect(visualSlotAt(visual, segments, false)).toMatchObject({
        kind: "row",
        flatIndex,
      });
    }
  });
});

describe("segmentsFromLoadedRows", () => {
  it("derives contiguous runs in loaded order", () => {
    const rows = [
      makeRow("a.md", "string:todo"),
      makeRow("b.md", "string:todo"),
      makeRow("c.md", "string:done"),
    ];
    const groups = [
      makeGroup("string:todo", 120),
      makeGroup("string:done", 90),
    ];

    const segments = segmentsFromLoadedRows(rows, groups);

    expect(
      segments.map((segment) => [
        segment.group?.id,
        segment.flatStart,
        segment.count,
      ]),
    ).toEqual([
      ["string:todo", 0, 2],
      ["string:done", 2, 1],
    ]);
  });

  it("returns no segments for no loaded rows", () => {
    expect(segmentsFromLoadedRows([], [makeGroup("todo", 3)])).toEqual([]);
  });
});

describe("row identity remapping", () => {
  it("indexes loaded rows by rowKey and skips holes", () => {
    const sparse: Array<BaseRow | undefined> = [
      makeRow("a.md"),
      undefined,
      makeRow("c.md"),
    ];

    expect([...buildRowKeyIndex(sparse)]).toEqual([
      ["a.md", 0],
      ["c.md", 2],
    ]);
  });

  it("follows a row moved by a refresh reorder", () => {
    const previous = [makeRow("a.md"), makeRow("b.md")];
    const nextIndex = buildRowKeyIndex([makeRow("b.md"), makeRow("a.md")]);

    expect(remapFlatIndexByRowKey(previous, nextIndex, 0)).toBe(1);
    expect(remapFlatIndexByRowKey(previous, nextIndex, 1)).toBe(0);
  });

  it("reports absent loaded rows as null and unloaded slots as undefined", () => {
    const previous: Array<BaseRow | undefined> = [makeRow("a.md"), undefined];
    const nextIndex = buildRowKeyIndex([makeRow("b.md")]);

    expect(remapFlatIndexByRowKey(previous, nextIndex, 0)).toBeNull();
    expect(remapFlatIndexByRowKey(previous, nextIndex, 1)).toBeUndefined();
  });
});

describe("SparsePagedWindow range coverage", () => {
  it("lists every missing range in a partially loaded span", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a", "b"], 10);
    window.setPage(4, ["e"], 10);
    window.setPage(8, ["i", "j"], 10);

    expect(window.missingRanges(0, 9)).toEqual([
      [2, 3],
      [5, 7],
    ]);
    expect(window.isRangeLoaded(0, 1)).toBe(true);
    expect(window.isRangeLoaded(0, 2)).toBe(false);
    expect(window.isRangeLoaded(5, 4)).toBe(true);
  });

  it("clamps the missing range end to the recorded total count", () => {
    const window = new SparsePagedWindow<string>();
    window.setPage(0, ["a"], 3);

    expect(window.missingRanges(0, 25000)).toEqual([[1, 2]]);
  });
});
