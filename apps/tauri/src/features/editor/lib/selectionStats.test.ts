import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";

import { computeSelectionStats } from "./selectionStats";
describe("computeSelectionStats", () => {
  it("counts nothing for an empty selection", () => {
    expect(computeSelectionStats("")).toEqual({ words: 0, characters: 0 });
  });

  it("ignores whitespace-only selections", () => {
    expect(computeSelectionStats("  \n\t ")).toEqual({
      words: 0,
      characters: 5,
    });
  });

  it("splits words on any whitespace run", () => {
    expect(computeSelectionStats("hello  brave\nnew\tworld")).toEqual({
      words: 4,
      characters: 22,
    });
  });

  it("counts characters as raw length including whitespace", () => {
    const stats = computeSelectionStats("a b");
    expect(stats.characters).toBe(3);
    expect(stats.words).toBe(2);
  });

  it("supports CodeMirror Text instances without string conversions", () => {
    const doc = Text.of(["hello  brave", "new\tworld"]);
    expect(computeSelectionStats(doc)).toEqual({
      words: 4,
      characters: 22,
    });
  });
});
