import { describe, expect, it } from "vitest";
import { patchViewField } from "./patch";

describe("patchViewField", () => {
  it("uses the caller's explicit view for renames", () => {
    expect(patchViewField({ rename_view: { from: "One", to: "Two" }, view: "Two" }, "One")).toBe("Two");
  });

  it("targets no view when deleting", () => {
    expect(patchViewField({ delete_view: "One" }, "One")).toBeUndefined();
  });

  it("falls back to the current view for ordinary edits", () => {
    expect(patchViewField({ limit: 10 }, "One")).toBe("One");
  });

  it("preserves explicit view on duplicate_view", () => {
    expect(
      patchViewField({ duplicate_view: { from: "One", to: "One copy" }, view: "One copy" }, "One"),
    ).toBe("One copy");
  });
});
