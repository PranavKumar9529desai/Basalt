import { describe, expect, it } from "vitest";
import {
  buildColorArray,
  buildNodeTypes,
  FALLBACK_COLORS,
  NODE_TYPE,
  nodeTypeOf,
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

describe("graph encoding", () => {
  it("assigns one glyph per node with tag winning every tie", () => {
    const ctx = context({
      isTag: [true],
      isFolder: [true],
      isUnresolved: [true],
      attach: [true],
    });
    expect(nodeTypeOf(0, ctx)).toBe(NODE_TYPE.tag);
    expect(nodeTypeOf(0, context({ isFolder: [true], isUnresolved: [true] }))).toBe(
      NODE_TYPE.unresolved,
    );
    expect(nodeTypeOf(0, context({ isFolder: [true], attach: [true] }))).toBe(
      NODE_TYPE.attachment,
    );
    expect(nodeTypeOf(0, context({ isFolder: [true] }))).toBe(NODE_TYPE.folder);
    expect(nodeTypeOf(0, context())).toBe(NODE_TYPE.note);
  });

  it("maps types for the drawn subset in order", () => {
    const types = buildNodeTypes([0, 1, 2], {
      ...context(),
      isTag: [false, true, false],
      isFolder: [false, false, true],
    });
    expect([...types]).toEqual([NODE_TYPE.note, NODE_TYPE.tag, NODE_TYPE.folder]);
  });

  it("keeps non-tag glyphs on the node ink in single mode", () => {
    for (const flags of [
      {},
      { isFolder: [true] },
      { attach: [true] },
      { isUnresolved: [true] },
    ]) {
      const color = buildColorArray([0], context(flags));
      expect(color[0]).toBeCloseTo(FALLBACK_COLORS.note[0], 5);
      expect(color[1]).toBeCloseTo(FALLBACK_COLORS.note[1], 5);
      expect(color[2]).toBeCloseTo(FALLBACK_COLORS.note[2], 5);
    }
  });

  it("keeps unresolved and attachment glyphs on node ink in categorical modes", () => {
    for (const mode of ["tag", "folder", "cluster"] as const) {
      for (const flags of [{ isUnresolved: [true] }, { attach: [true] }]) {
        const color = buildColorArray([0], {
          ...context(flags),
          mode,
          cluster: new Uint32Array([1]),
          clusterCount: 2,
          tags: [["work"]],
        });
        expect(color[0]).toBeCloseTo(FALLBACK_COLORS.note[0], 5);
        expect(color[1]).toBeCloseTo(FALLBACK_COLORS.note[1], 5);
        expect(color[2]).toBeCloseTo(FALLBACK_COLORS.note[2], 5);
      }
    }
  });

  it("keeps folders on node ink outside folder mode", () => {
    for (const mode of ["tag", "cluster"] as const) {
      const color = buildColorArray([0], {
        ...context({ isFolder: [true] }),
        mode,
        cluster: new Uint32Array([1]),
        clusterCount: 2,
        tags: [["work"]],
      });
      expect(color[0]).toBeCloseTo(FALLBACK_COLORS.note[0], 5);
      expect(color[1]).toBeCloseTo(FALLBACK_COLORS.note[1], 5);
      expect(color[2]).toBeCloseTo(FALLBACK_COLORS.note[2], 5);
    }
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

  it("uses the tag accent and the categorical series where colour carries identity", () => {
    const tag = buildColorArray([0], context({ isTag: [true] }));
    expect(tag[0]).toBeCloseTo(FALLBACK_COLORS.tag[0], 5);
    expect(tag[1]).toBeCloseTo(FALLBACK_COLORS.tag[1], 5);
    expect(tag[2]).toBeCloseTo(FALLBACK_COLORS.tag[2], 5);

    const cluster = buildColorArray([0], {
      ...context({ cluster: new Uint32Array([1]), clusterCount: 2 }),
      mode: "cluster",
    });
    expect(cluster[0]).toBeCloseTo(FALLBACK_COLORS.series[1][0], 5);
    expect(cluster[1]).toBeCloseTo(FALLBACK_COLORS.series[1][1], 5);
    expect(cluster[2]).toBeCloseTo(FALLBACK_COLORS.series[1][2], 5);
  });
});
