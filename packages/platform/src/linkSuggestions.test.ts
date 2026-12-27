import { describe, expect, it } from "vitest";
import { toLinkSuggestion, toLinkSuggestions } from "./linkSuggestions";
import type { Suggestion } from "./generated/types/Suggestion";

const row: Suggestion = {
  name: "Map.md",
  path: "DSA/Map.md",
  title: "Map",
  linkTarget: "DSA/Map",
  folder: "DSA",
  backlinks: 3,
  ambiguous: true,
  kind: "note",
  leafKind: null,
  score: 12,
  indices: [0, 2],
  indicesBasis: "title",
};

describe("link suggestion mapping", () => {
  it("carries the full suggest row into the picker contract", () => {
    expect(toLinkSuggestion(row)).toEqual({
      name: "Map.md",
      path: "DSA/Map.md",
      type: "note",
      title: "Map",
      linkTarget: "DSA/Map",
      folder: "DSA",
      ambiguous: true,
      leafKind: null,
      backlinks: 3,
      indices: [0, 2],
      indicesBasis: "title",
    });
  });

  it("maps a batch in order", () => {
    const rows = [
      row,
      { ...row, name: "docs", path: "docs", kind: "folder" as const },
    ];
    expect(toLinkSuggestions(rows).map((s) => s.type)).toEqual([
      "note",
      "folder",
    ]);
  });
});
