import { describe, expect, it } from "vitest";
import { fuzzyMatch } from "@workspace/utils";

describe("fuzzyMatch", () => {
  it("ranks exact and prefix matches above subsequences", () => {
    const matches = fuzzyMatch(["Theme: Dark mode", "dark Theme", "Theme"], "theme", (item) => item);
    expect(matches[0]?.item).toBe("Theme");
    expect(matches[0]?.score).toBeGreaterThan(matches[1]?.score ?? 0);
  });
  it("keeps multiword exact and prefix matches at highest priority", () => {
    const results = fuzzyMatch(["The dark mode", "Dark mode", "Dark mode settings"], "dark mode", (item) => item);
    expect(results[0]?.item).toBe("Dark mode");
    expect(results[0]?.score).toBeGreaterThanOrEqual(10_000);
    expect(results.find((result) => result.item === "Dark mode settings")?.score).toBeGreaterThan(5_000);
  });

  it("returns source UTF-16 offsets after multibyte and case-fold expansion", () => {
    expect(fuzzyMatch(["éclair"], "cl", (item) => item)[0]?.indices).toEqual([1, 2]);
    expect(fuzzyMatch(["İndice"], "indice", (item) => item)[0]?.indices).toEqual([0, 1, 2, 3, 4, 5]);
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
