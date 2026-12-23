import { describe, expect, it } from "vitest";
import type { GraphMapScene } from "../types";
import { buildMapColors, buildMapDisplayPaths, mapAreaLinks } from "./mapScene";
import { FALLBACK_COLORS } from "./themeColors";

describe("mapScene helpers", () => {
  it("formats area labels with membership counts and stable palette colors", () => {
    const areas = [
      { key: "", label: "Root", memberCount: 2, provenance: 1, topTags: [] },
      { key: "work", label: "work", memberCount: 7, provenance: 0, topTags: [] },
    ];
    expect(buildMapDisplayPaths(areas)).toEqual(["Root · 2", "work · 7"]);
    expect(
      buildMapDisplayPaths([
        { key: "c/1", label: "topic", memberCount: 5, provenance: 3, topTags: [] },
      ]),
    ).toEqual(["topic · 5 · derived"]);
    const colors = buildMapColors(2, FALLBACK_COLORS);
    FALLBACK_COLORS.series[0].forEach((c, i) =>
      expect(colors[i]).toBeCloseTo(c, 5),
    );
    FALLBACK_COLORS.series[1].forEach((c, i) =>
      expect(colors[3 + i]).toBeCloseTo(c, 5),
    );
  });

  it("returns incident aggregate links sorted by weight then index", () => {
    const scene: GraphMapScene = {
      effectiveMode: "map",
      lens: "folders",
      visibleNotes: 9,
      areas: [
        { key: "", label: "Root", memberCount: 1, provenance: 1, topTags: [] },
        { key: "a", label: "a", memberCount: 4, provenance: 0, topTags: [] },
        { key: "b", label: "b", memberCount: 4, provenance: 0, topTags: [] },
      ],
      edges: new Uint32Array([0, 1, 0, 2, 1, 2]),
      edgeWeights: new Uint32Array([2, 5, 7]),
    };
    expect(mapAreaLinks(scene, 0)).toEqual([
      { otherIndex: 2, otherLabel: "b", weight: 5 },
      { otherIndex: 1, otherLabel: "a", weight: 2 },
    ]);
  });
});
