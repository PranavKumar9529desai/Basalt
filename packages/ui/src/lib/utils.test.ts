import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn sat-type conflict group", () => {
  it("keeps only a caller-supplied type role over the adapter base role", () => {
    expect(cn("sat-type-body", "sat-type-label")).toBe("sat-type-label");
    expect(cn("sat-type-label", "sat-type-compact")).toBe("sat-type-compact");
  });

  it("preserves unrelated classes around the winning type role", () => {
    expect(cn("px-2 sat-type-body font-medium", "sat-type-label")).toBe(
      "px-2 font-medium sat-type-label",
    );
  });

  it("keeps standard tailwind conflicts working", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});
