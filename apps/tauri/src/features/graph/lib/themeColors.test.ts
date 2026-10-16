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

  it("handles DOM probe getComputedStyle resolution with fallback", () => {
    let colorStyle = "";
    const fakeProbe = {
      style: {
        display: "none",
        get color() {
          return colorStyle;
        },
        set color(val: string) {
          colorStyle = val;
        },
      },
      parentNode: {
        removeChild: () => {},
      },
    };
    const fakeDocElement = {
      appendChild: () => {},
    };
    const origDoc = globalThis.document;
    const origGcs = globalThis.getComputedStyle;
    try {
      globalThis.document = {
        createElement: () => fakeProbe,
        documentElement: fakeDocElement,
      } as unknown as Document;
      globalThis.getComputedStyle = (() => ({
        color: "rgb(100, 116, 139)",
      })) as unknown as typeof getComputedStyle;

      const colors = readThemeColors();
      expect(colors.edge[0]).toBeCloseTo(100 / 255, 2);
      expect(colors.edge[1]).toBeCloseTo(116 / 255, 2);
      expect(colors.edge[2]).toBeCloseTo(139 / 255, 2);
    } finally {
      globalThis.document = origDoc;
      globalThis.getComputedStyle = origGcs;
    }
  });
});
