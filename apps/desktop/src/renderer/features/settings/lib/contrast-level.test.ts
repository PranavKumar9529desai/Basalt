import { afterEach, describe, expect, it } from "vitest";
import { applyContrastLevel } from "./contrast-level";

const read = () => document.documentElement.style.getPropertyValue("--sat-text-primary");

describe("applyContrastLevel", () => {
  afterEach(() => {
    applyContrastLevel("dark", 0);
  });

  it("leaves the designed ladder untouched at level 0", () => {
    applyContrastLevel("dark", 1);
    expect(read()).not.toBe("");
    applyContrastLevel("dark", 0);
    expect(read()).toBe("");
  });

  it("moves text away from the canvas as the level rises", () => {
    const lightness = (hex: string) => parseInt(hex.slice(1, 3), 16);
    applyContrastLevel("dark", -1);
    const lower = lightness(read());
    applyContrastLevel("dark", 1);
    const higher = lightness(read());
    // A dark canvas: higher contrast means lighter text.
    expect(higher).toBeGreaterThan(lower);
  });

  it("ignores themes without a seed and unknown ids", () => {
    applyContrastLevel("does-not-exist", 1);
    expect(read()).toBe("");
  });
});
