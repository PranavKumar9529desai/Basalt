import { describe, expect, it } from "vitest";
import { clampProgress, formatVersion, safeHttpUrl } from "./updateFormat";

describe("update format helpers", () => {
  it("normalizes versions with a single leading v", () => {
    expect(formatVersion("2.0.0")).toBe("v2.0.0");
    expect(formatVersion("v2.0.0")).toBe("v2.0.0");
    expect(formatVersion("  ")).toBe("");
    expect(formatVersion(null)).toBe("");
  });

  it("clamps finite progress values to 0..100", () => {
    expect(clampProgress(-5)).toBe(0);
    expect(clampProgress(42.5)).toBe(42.5);
    expect(clampProgress(120)).toBe(100);
    expect(clampProgress(Number.NaN)).toBe(0);
    expect(clampProgress(null)).toBe(0);
  });

  it("only accepts http and https URLs", () => {
    expect(safeHttpUrl("https://github.com/releases")).toBe(
      "https://github.com/releases",
    );
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("file:///tmp/x")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
  });
});
