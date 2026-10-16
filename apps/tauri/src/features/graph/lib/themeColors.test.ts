import { describe, expect, it } from "vitest";
import { readThemeColors } from "./themeColors";

describe("themeColors resolution", () => {
  it("resolves visible non-black edge colors even in blank DOM environment", () => {
    const colors = readThemeColors();
    expect(colors.edge).toBeDefined();
    expect(colors.edge.length).toBe(3);
    const sum = colors.edge[0] + colors.edge[1] + colors.edge[2];
    expect(sum).toBeGreaterThan(0.2);
    const noteSum = colors.note[0] + colors.note[1] + colors.note[2];
    expect(noteSum).toBeGreaterThan(0.2);
  });

  it("handles DOM canvas getComputedStyle resolution with fallback on black/empty", () => {
    let fill = "#000";
    const fakeCanvas = {
      getContext: () => ({
        get fillStyle() {
          return fill;
        },
        set fillStyle(val: string) {
          fill = val;
        },
      }),
    };
    const origDoc = globalThis.document;
    const origGcs = globalThis.getComputedStyle;
    try {
      globalThis.document = {
        createElement: () => fakeCanvas,
        documentElement: {},
      } as unknown as Document;
      globalThis.getComputedStyle = (() => ({
        getPropertyValue: (prop: string) => {
          if (prop === "--sat-graph-edge") return "#64748b";
          if (prop === "--sat-graph-node") return "#8a8f9e";
          return "";
        },
      })) as unknown as typeof getComputedStyle;

      const colors = readThemeColors();
      expect(colors.edge[0]).toBeCloseTo(0x64 / 255, 2);
      expect(colors.edge[1]).toBeCloseTo(0x74 / 255, 2);
      expect(colors.edge[2]).toBeCloseTo(0x8b / 255, 2);
    } finally {
      globalThis.document = origDoc;
      globalThis.getComputedStyle = origGcs;
    }
  });
});
