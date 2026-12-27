import { describe, expect, it } from "vitest";
import { resolveEditRowKeys } from "./resolveEditRowKeys";
import { toggleRowSelection } from "./rowIdentity";

describe("resolveEditRowKeys", () => {
  it("fans out to all selected rows for a non-identity cell on a selected row", () => {
    expect(
      resolveEditRowKeys({
        selectedRowKeys: ["a", "b", "c"],
        clickedRowKey: "b",
        isIdentityColumn: false,
      }),
    ).toEqual(["a", "b", "c"]);
  });

  it("keeps identity-column edits on the clicked row", () => {
    expect(
      resolveEditRowKeys({
        selectedRowKeys: ["a", "b"],
        clickedRowKey: "a",
        isIdentityColumn: true,
      }),
    ).toEqual(["a"]);
  });

  it("keeps single-row edits when the clicked row is outside the selection or selection is single", () => {
    expect(
      resolveEditRowKeys({
        selectedRowKeys: ["a", "b"],
        clickedRowKey: "c",
        isIdentityColumn: false,
      }),
    ).toEqual(["c"]);
    expect(
      resolveEditRowKeys({
        selectedRowKeys: ["a"],
        clickedRowKey: "a",
        isIdentityColumn: false,
      }),
    ).toEqual(["a"]);
    expect(
      resolveEditRowKeys({
        selectedRowKeys: [],
        clickedRowKey: "a",
        isIdentityColumn: false,
      }),
    ).toEqual(["a"]);
  });
});

describe("toggleRowSelection", () => {
  const all = ["r1", "r2", "r3", "r4", "r5"];

  it("extends contiguous range from fallback anchor when Shift+clicking after plain focus", () => {
    const res = toggleRowSelection([], null, "r4", true, all, "r2");
    expect(res).toEqual({ selected: ["r2", "r3", "r4"], anchor: "r2" });
  });

  it("preserves the original anchor across repeated Shift+clicks", () => {
    const first = toggleRowSelection([], null, "r4", true, all, "r2");
    const shrunk = toggleRowSelection(first.selected, first.anchor, "r3", true, all);
    expect(shrunk).toEqual({ selected: ["r2", "r3"], anchor: "r2" });
    const reversed = toggleRowSelection(shrunk.selected, shrunk.anchor, "r1", true, all);
    expect(reversed).toEqual({ selected: ["r1", "r2"], anchor: "r2" });
  });
});
