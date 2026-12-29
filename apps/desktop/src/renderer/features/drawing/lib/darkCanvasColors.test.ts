import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acquireDarkCanvasColors,
  applyDarkFilter,
  installDarkCanvasColors,
  mapColorForDarkCanvas,
  mappingDecision,
  parseCssColor,
  releaseDarkCanvasColors,
  setDarkCanvasMapping,
  withDarkCanvasMappingSuspended,
} from "./darkCanvasColors";
import {
  createDrawingFeatureState,
  installDrawingFeatureState,
} from "./drawingFeatureState";

beforeEach(() => {
  installDrawingFeatureState(createDrawingFeatureState());
});

afterEach(() => {
  installDrawingFeatureState(null);
});

/**
 * Golden values are taken verbatim from upstream's own suite at the merged
 * #10578 commit (packages/common/src/colors.test.ts, 2026-01-04) — the
 * authoritative "CSS filter in JS" implementation. If upstream changes its
 * expectations, these are the values to re-sync (then delete this module).
 */

describe("applyDarkFilter math", () => {
  it("maps black to light gray (invert 93% preserves gray through hue-rotate)", () => {
    // 0.93 * 255 = 237.15 -> 237; rotation preserves achromatic values.
    expect(applyDarkFilter(0, 0, 0)).toEqual({ r: 237, g: 237, b: 237 });
  });

  it("maps white to near-black — the real invert(93%), not a keep-white pass", () => {
    // #ffffff -> #121212 upstream; the old `0.93*(255-v)+v` variant wrongly
    // kept white white and drifted from the CSS filter for light colors.
    expect(applyDarkFilter(255, 255, 255)).toEqual({ r: 18, g: 18, b: 18 });
  });

  it("turns red pale-cyan like the CSS filter does", () => {
    expect(applyDarkFilter(255, 0, 0)).toEqual({ r: 255, g: 144, b: 144 });
  });

  it("turns green mid-green", () => {
    expect(applyDarkFilter(0, 255, 0)).toEqual({ r: 0, g: 143, b: 0 });
  });

  it("turns blue light-purple", () => {
    expect(applyDarkFilter(0, 0, 255)).toEqual({ r: 205, g: 205, b: 255 });
  });

  it("clamps out-of-range channels", () => {
    const out = applyDarkFilter(-10, 300, 128);
    expect(out.r).toBeGreaterThanOrEqual(0);
    expect(out.g).toBeLessThanOrEqual(255);
  });
});

describe("upstream golden parity (excalidraw#10578 colors.test.ts)", () => {
  it("matches every upstream opaque expectation", () => {
    expect(mapColorForDarkCanvas("#000000")).toBe("#ededed");
    expect(mapColorForDarkCanvas("#ffffff")).toBe("#121212");
    expect(mapColorForDarkCanvas("#ff0000")).toBe("#ff9090");
    expect(mapColorForDarkCanvas("#00ff00")).toBe("#008f00");
    expect(mapColorForDarkCanvas("#0000ff")).toBe("#cdcdff");
    expect(mapColorForDarkCanvas("#f00")).toBe("#ff9090");
    expect(mapColorForDarkCanvas("#ff0000ff")).toBe("#ff9090");
    expect(mapColorForDarkCanvas("rgb(255, 0, 0)")).toBe("rgb(255, 144, 144)");
  });

  it("round-trips upstream's alpha case (rgba 0.5 stays 0.5)", () => {
    // Upstream emits 8-char hex; we keep the input family with the same
    // alpha — identical painted pixels.
    expect(mapColorForDarkCanvas("rgba(255, 0, 0, 0.5)")).toBe(
      "rgba(255, 144, 144, 0.5)",
    );
  });
});

describe("parseCssColor", () => {
  it("parses #rrggbb and #rgb", () => {
    expect(parseCssColor("#1e1e1e")).toMatchObject({ r: 30, g: 30, b: 30 });
    expect(parseCssColor("#fff")).toMatchObject({
      r: 255,
      g: 255,
      b: 255,
    });
  });

  it("parses rgb()/rgba() with alpha", () => {
    expect(parseCssColor("rgba(255, 0, 0, 0.5)")).toMatchObject({ alpha: 0.5 });
  });

  it("rejects named colors, transparent, and garbage", () => {
    expect(parseCssColor("transparent")).toBeNull();
    expect(parseCssColor("red")).toBeNull();
    expect(parseCssColor("bogus")).toBeNull();
    expect(parseCssColor("")).toBeNull();
  });
});

describe("mapColorForDarkCanvas", () => {
  it("maps hex to hex and memoizes per input string", () => {
    expect(mapColorForDarkCanvas("#000000")).toBe("#ededed");
    expect(mapColorForDarkCanvas("#ffffff")).toBe("#121212");
    // Repeated calls hit the cache; distinct inputs stay distinct.
    expect(mapColorForDarkCanvas("#000000")).toBe("#ededed");
    expect(mapColorForDarkCanvas("#ffffff")).toBe("#121212");
  });

  it("keeps the input family and alpha", () => {
    expect(mapColorForDarkCanvas("rgb(255, 0, 0)")).toBe("rgb(255, 144, 144)");
    expect(mapColorForDarkCanvas("rgba(255, 0, 0, 0.5)")).toBe(
      "rgba(255, 144, 144, 0.5)",
    );
  });

  it("passes through anything it must not touch", () => {
    expect(mapColorForDarkCanvas("transparent")).toBeNull();
    expect(mapColorForDarkCanvas("red")).toBeNull();
    expect(mapColorForDarkCanvas(42)).toBeNull();
    expect(mapColorForDarkCanvas(null)).toBeNull();
  });
});

describe("mappingDecision gating (cache-aware)", () => {
  afterEach(() => {
    setDarkCanvasMapping(false);
  });

  it("maps detached cache canvases only while a dark surface is mounted", () => {
    expect(mappingDecision(true, false)).toBe(false);
    setDarkCanvasMapping(true);
    expect(mappingDecision(true, false)).toBe(true);
  });

  it("gates attached canvases on their container class", () => {
    setDarkCanvasMapping(true);
    expect(mappingDecision(false, true)).toBe(true);
    expect(mappingDecision(false, false)).toBe(false);
  });

  it("never maps on a light surface, attached or detached", () => {
    expect(mappingDecision(false, true)).toBe(false);
    expect(mappingDecision(true, false)).toBe(false);
  });

  it("disables mapping entirely while an export is in flight (sync)", () => {
    setDarkCanvasMapping(true);
    withDarkCanvasMappingSuspended(() => {
      expect(mappingDecision(true, false)).toBe(false);
      expect(mappingDecision(false, true)).toBe(false);
    });
    expect(mappingDecision(true, false)).toBe(true);
  });

  it("holds the suspension across async work", async () => {
    setDarkCanvasMapping(true);
    await withDarkCanvasMappingSuspended(
      () =>
        new Promise<void>((resolve) => {
          expect(mappingDecision(true, false)).toBe(false);
          resolve();
        }),
    );
    expect(mappingDecision(true, false)).toBe(true);
  });

  it("releases the suspension when the run throws", () => {
    setDarkCanvasMapping(true);
    expect(() =>
      withDarkCanvasMappingSuspended(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(mappingDecision(true, false)).toBe(true);
  });

  it("nests without leaking (counter, not boolean)", () => {
    setDarkCanvasMapping(true);
    withDarkCanvasMappingSuspended(() => {
      withDarkCanvasMappingSuspended(() => {
        setDarkCanvasMapping(true);
        expect(mappingDecision(true, false)).toBe(false);
      });
      expect(mappingDecision(true, false)).toBe(false);
    });
    expect(mappingDecision(true, false)).toBe(true);
  });
});

describe("installDarkCanvasColors", () => {
  it("is safe to call repeatedly and without DOM support", () => {
    expect(() => installDarkCanvasColors()).not.toThrow();
    expect(() => installDarkCanvasColors()).not.toThrow();
  });
});

/**
 * Excalidraw 0.18.1 inverts image elements in JS (`ctx.filter =
 * IMAGE_INVERT_FILTER` inside `generateElementCanvas`), baked into the
 * detached per-element cache canvas. These make sure the interception pins
 * `filter` to `none` while our mapping owns the surface, and that exports
 * (mapping suspended) still get Excalidraw's own filter.
 */
describe("ctx.filter interception (image dark-mode invert)", () => {
  /** Verbatim from @excalidraw/excalidraw 0.18.1 element package. */
  const IMAGE_INVERT_FILTER =
    "invert(100%) hue-rotate(180deg) saturate(1.25)";

  /** Detached cache canvas: no `.excalidraw` ancestor to gate on. */
  class FakeContext2D {
    canvas = { closest: () => null };
    #filter = "none";
    #strokeStyle = "#000000";
    get filter() {
      return this.#filter;
    }
    set filter(value: string) {
      this.#filter = value;
    }
    get strokeStyle() {
      return this.#strokeStyle;
    }
    set strokeStyle(value: string) {
      this.#strokeStyle = value;
    }
  }

  installDarkCanvasColors(FakeContext2D);

  afterEach(() => {
    setDarkCanvasMapping(false);
  });

  it("forces filter to none on a dark surface", () => {
    setDarkCanvasMapping(true);
    const ctx = new FakeContext2D();
    ctx.filter = IMAGE_INVERT_FILTER;
    expect(ctx.filter).toBe("none");
  });

  it("leaves filter untouched on a light surface", () => {
    const ctx = new FakeContext2D();
    ctx.filter = IMAGE_INVERT_FILTER;
    expect(ctx.filter).toBe(IMAGE_INVERT_FILTER);
  });

  it("leaves Excalidraw's export filter alone while mapping is suspended", () => {
    setDarkCanvasMapping(true);
    const ctx = new FakeContext2D();
    withDarkCanvasMappingSuspended(() => {
      ctx.filter = "invert(93%) hue-rotate(180deg)";
      expect(ctx.filter).toBe("invert(93%) hue-rotate(180deg)");
    });
  });

  it("still maps element colors on the same surface", () => {
    setDarkCanvasMapping(true);
    const ctx = new FakeContext2D();
    ctx.strokeStyle = "#ffffff";
    expect(ctx.strokeStyle).toBe("#121212");
  });

  it("ref-counts acquire/release and restores original descriptors at zero", () => {
    class RefCountedContext2D {
      canvas = { closest: () => null };
      #strokeStyle = "#000000";
      get strokeStyle() {
        return this.#strokeStyle;
      }
      set strokeStyle(value: string) {
        this.#strokeStyle = value;
      }
    }
    const orig = Object.getOwnPropertyDescriptor(
      RefCountedContext2D.prototype,
      "strokeStyle",
    );

    acquireDarkCanvasColors(RefCountedContext2D);
    acquireDarkCanvasColors(RefCountedContext2D);
    setDarkCanvasMapping(true);
    const ctx = new RefCountedContext2D();
    ctx.strokeStyle = "#ffffff";
    expect(ctx.strokeStyle).toBe("#121212");

    // Still patched with 1 remaining holder.
    releaseDarkCanvasColors(RefCountedContext2D);
    ctx.strokeStyle = "#000000";
    expect(ctx.strokeStyle).toBe("#ededed");

    // At 0 holders the original descriptor is restored.
    releaseDarkCanvasColors(RefCountedContext2D);
    expect(
      Object.getOwnPropertyDescriptor(
        RefCountedContext2D.prototype,
        "strokeStyle",
      )?.set,
    ).toBe(orig?.set);
    ctx.strokeStyle = "#ffffff";
    expect(ctx.strokeStyle).toBe("#ffffff");

    // Extra release is a safe no-op.
    expect(() => releaseDarkCanvasColors(RefCountedContext2D)).not.toThrow();
  });
});
