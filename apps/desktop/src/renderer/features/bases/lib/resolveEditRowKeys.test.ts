import { describe, expect, it } from "vitest";
import { resolveEditRowKeys } from "./resolveEditRowKeys";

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
