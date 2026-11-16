import { describe, expect, it } from "vitest";
import {
  buildAlphaArray,
  buildColorArray,
  FALLBACK_COLORS,
  readThemeColors,
  type ColorContext,
} from "./themeColors";

function context(overrides: Partial<ColorContext> = {}): ColorContext {
  return {
    colors: FALLBACK_COLORS,
    mode: "single",
    isTag: [false],
    isFolder: [false],
    isUnresolved: [false],
    paths: ["note.md"],
    attach: [false],
    cluster: new Uint32Array(1),
    clusterCount: 1,
    tags: [[]],
    ...overrides,
  };
}

function expectRgb(actual: Float32Array, expected: [number, number, number]) {
  expect(actual[0]).toBeCloseTo(expected[0], 5);
  expect(actual[1]).toBeCloseTo(expected[1], 5);
  expect(actual[2]).toBeCloseTo(expected[2], 5);
}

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

describe("Obsidian fill priority", () => {
  it("paints type hues and the unresolved 0.5 alpha", () => {
    expectRgb(buildColorArray([0], context({ isTag: [true] })), FALLBACK_COLORS.tag);
    expectRgb(
      buildColorArray([0], context({ isUnresolved: [true] })),
      FALLBACK_COLORS.unresolved,
    );
    expectRgb(
      buildColorArray([0], context({ attach: [true] })),
      FALLBACK_COLORS.attachment,
    );
    expect(
      buildAlphaArray(
        [0, 1, 2],
        context({ isUnresolved: [false, true, false] }),
      ),
    ).toEqual(new Float32Array([1, 0.5, 1]));
  });

  it("orders tag over unresolved over attachment", () => {
    expectRgb(
      buildColorArray(
        [0],
        context({ isTag: [true], isUnresolved: [true], attach: [true] }),
      ),
      FALLBACK_COLORS.tag,
    );
    const unresolved = context({
      isUnresolved: [true],
      attach: [true],
    });
    expectRgb(buildColorArray([0], unresolved), FALLBACK_COLORS.unresolved);
    expect(buildAlphaArray([0], unresolved)[0]).toBe(0.5);
  });

  it("keeps type hues in categorical modes; only note-like nodes are bucketed", () => {
    for (const mode of ["tag", "folder", "cluster"] as const) {
      const shared = {
        mode,
        cluster: new Uint32Array([1]),
        clusterCount: 2,
        tags: [["work"]],
      };
      expectRgb(
        buildColorArray([0], { ...context(shared), isTag: [true] }),
        FALLBACK_COLORS.tag,
      );
      expectRgb(
        buildColorArray([0], { ...context(shared), attach: [true] }),
        FALLBACK_COLORS.attachment,
      );
    }
  });

  it("keeps folders on node ink outside folder mode and buckets them inside it", () => {
    expectRgb(
      buildColorArray([0], { ...context(), isFolder: [true], mode: "cluster", clusterCount: 2 }),
      FALLBACK_COLORS.note,
    );
    const bucketed = buildColorArray([0], { ...context(), isFolder: [true], mode: "folder" });
    const onSeries = FALLBACK_COLORS.series.some(
      ([r, g, b]) =>
        Math.abs(r - bucketed[0]) < 1e-5 &&
        Math.abs(g - bucketed[1]) < 1e-5 &&
        Math.abs(b - bucketed[2]) < 1e-5,
    );
    expect(onSeries).toBe(true);
  });

  it("buckets a tagged note onto the series in tag mode", () => {
    const color = buildColorArray([0], {
      ...context({ tags: [["work"]] }),
      mode: "tag",
    });
    const onSeries = FALLBACK_COLORS.series.some(
      ([r, g, b]) =>
        Math.abs(r - color[0]) < 1e-5 &&
        Math.abs(g - color[1]) < 1e-5 &&
        Math.abs(b - color[2]) < 1e-5,
    );
    expect(onSeries).toBe(true);
  });

  it("lets a colour group override type, and the focused path override the group", () => {
    const grouped = context({
      isUnresolved: [true],
      colorGroups: [{ id: "g", query: "path:note", color: "#123456" }],
    });
    const color = buildColorArray([0], grouped);
    expect(color[0]).toBeCloseTo(0x12 / 255, 5);
    expect(color[1]).toBeCloseTo(0x34 / 255, 5);
    expect(color[2]).toBeCloseTo(0x56 / 255, 5);
    // Obsidian's explicit group colour is opaque, even on an unresolved node.
    expect(buildAlphaArray([0], grouped)[0]).toBe(1);

    expectRgb(
      buildColorArray([0], { ...grouped, focusedPath: "note.md" }),
      FALLBACK_COLORS.focused,
    );
  });
});
