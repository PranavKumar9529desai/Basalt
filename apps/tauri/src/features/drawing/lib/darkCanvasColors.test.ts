import { describe, expect, it } from "vitest";
import {
  applyDarkFilter,
  installDarkCanvasColors,
  mapColorForDarkCanvas,
  parseCssColor,
} from "./darkCanvasColors";

describe("applyDarkFilter math", () => {
  it("maps black to light gray (invert 93% preserves gray through hue-rotate)", () => {
    // 0.93 * 255 = 237.15 -> 237; rotation preserves achromatic values.
    expect(applyDarkFilter(0, 0, 0)).toEqual({ r: 237, g: 237, b: 237 });
  });

  it("keeps white white", () => {
    expect(applyDarkFilter(255, 255, 255)).toEqual({
      r: 255,
      g: 255,
      b: 255,
    });
  });

  it("turns red pale-cyan like the CSS filter does", () => {
    // Hand-computed from invert(93%) then hue-rotate(180deg) matrices.
    expect(applyDarkFilter(255, 0, 0)).toEqual({ r: 227, g: 245, b: 245 });
  });

  it("clamps out-of-range channels", () => {
    const out = applyDarkFilter(-10, 300, 128);
    expect(out.r).toBeGreaterThanOrEqual(0);
    expect(out.g).toBeLessThanOrEqual(255);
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
  it("maps hex to hex", () => {
    expect(mapColorForDarkCanvas("#000000")).toBe("#ededed");
    expect(mapColorForDarkCanvas("#ffffff")).toBe("#ffffff");
  });

  it("keeps the input family and alpha", () => {
    expect(mapColorForDarkCanvas("rgb(255, 0, 0)")).toBe("rgb(227, 245, 245)");
    expect(mapColorForDarkCanvas("rgba(255, 0, 0, 0.5)")).toBe(
      "rgba(227, 245, 245, 0.5)",
    );
  });

  it("passes through anything it must not touch", () => {
    expect(mapColorForDarkCanvas("transparent")).toBeNull();
    expect(mapColorForDarkCanvas("red")).toBeNull();
    expect(mapColorForDarkCanvas(42)).toBeNull();
    expect(mapColorForDarkCanvas(null)).toBeNull();
  });
});

describe("installDarkCanvasColors", () => {
  it("is safe to call repeatedly and without DOM support", () => {
    expect(() => installDarkCanvasColors()).not.toThrow();
    expect(() => installDarkCanvasColors()).not.toThrow();
  });
});
