import { describe, expect, it } from "vitest";

import { nextZoomScale, wheelPixels } from "./zoom";
import { MAX_SCALE, MIN_SCALE } from "./geometry";

describe("wheelPixels", () => {
  it("passes pixel deltas through untouched", () => {
    expect(wheelPixels(0, 120)).toBe(120);
    expect(wheelPixels(0, -3.5)).toBe(-3.5);
  });

  it("rescales line and page deltas to pixels (Obsidian's onWheel)", () => {
    expect(wheelPixels(1, 3)).toBe(120);
    expect(wheelPixels(2, 0.15)).toBe(120);
  });
});

describe("nextZoomScale", () => {
  it("multiplies by 1.5 per notch, in both directions", () => {
    expect(nextZoomScale(1, -120)).toBeCloseTo(1.5, 6);
    expect(nextZoomScale(1, 120)).toBeCloseTo(1 / 1.5, 6);
  });

  it("clamps to the camera range", () => {
    expect(nextZoomScale(MAX_SCALE, -1200)).toBe(MAX_SCALE);
    expect(nextZoomScale(MIN_SCALE, 1200)).toBe(MIN_SCALE);
  });

  it("is reversible across a notch pair", () => {
    expect(nextZoomScale(nextZoomScale(1, 120), -120)).toBeCloseTo(1, 6);
  });
});
