import { describe, expect, it } from "vitest";
import { fuzzyMatch } from "../src/fuzzy";

describe("fuzzyMatch", () => {
  it("ranks exact and prefix matches above subsequences", () => {
    const matches = fuzzyMatch(["Theme: Dark mode", "dark Theme", "Theme"], "theme", (item) => item);
    expect(matches[0]?.item).toBe("Theme");
    expect(matches[0]?.score).toBeGreaterThan(matches[1]?.score ?? 0);
  });

  it("matches acronym-like word boundaries with UTF-16 indices", () => {
    const result = fuzzyMatch(["Theme: Dark mode"], "th da", (item) => item);
    expect(result[0]?.indices).toEqual([0, 1, 7, 8]);
  });

  it("omits unmatched items and returns all items for an empty query", () => {
    expect(fuzzyMatch(["Alpha", "Beta"], "zz", (item) => item)).toEqual([]);
    expect(fuzzyMatch(["Alpha", "Beta"], "", (item) => item)).toEqual([
      { item: "Alpha", score: 0, indices: [] },
      { item: "Beta", score: 0, indices: [] },
    ]);
  });
});
