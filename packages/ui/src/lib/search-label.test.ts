import { describe, expect, it } from "vitest";
import { deriveSearchLabel } from "./search-label";

describe("deriveSearchLabel", () => {
  it("strips a trailing ellipsis character", () => {
    expect(deriveSearchLabel("Search\u2026")).toBe("Search");
    expect(deriveSearchLabel("Insert template\u2026")).toBe("Insert template");
  });

  it("strips a trailing three-dot ellipsis", () => {
    expect(deriveSearchLabel("Type a command...")).toBe("Type a command");
  });

  it("trims surrounding whitespace before and after stripping", () => {
    expect(deriveSearchLabel("  Search in vault...  ")).toBe("Search in vault");
    expect(deriveSearchLabel("  Open file \u2026 ")).toBe("Open file");
  });

  it("falls back to Search for empty or missing placeholders", () => {
    expect(deriveSearchLabel("")).toBe("Search");
    expect(deriveSearchLabel("   ")).toBe("Search");
    expect(deriveSearchLabel(undefined)).toBe("Search");
    expect(deriveSearchLabel("...")).toBe("Search");
    expect(deriveSearchLabel("\u2026")).toBe("Search");
  });

  it("leaves a placeholder without a trailing ellipsis unchanged", () => {
    expect(deriveSearchLabel("https://example.com")).toBe("https://example.com");
    expect(deriveSearchLabel("Search views")).toBe("Search views");
  });
});
