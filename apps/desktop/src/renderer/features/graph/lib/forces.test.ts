import { describe, expect, it } from "vitest";

import { centerGravity, linkStrength, repelForce, sliderForce } from "./forces";

// The stored force numbers are Obsidian *slider positions*; the sim receives
// the value on its exponential curve (entry.js:166960). A linear map here made
// the default centre force ~5x too strong, so these pin the curve itself.
describe("Obsidian force slider curve", () => {
  it("maps the endpoints exactly", () => {
    expect(sliderForce(0)).toBeCloseTo(0, 6);
    expect(sliderForce(1)).toBeCloseTo(1, 6);
  });

  it("turns the default centre slider position into Obsidian's 0.1", () => {
    expect(centerGravity(0.518)).toBeCloseTo(0.1, 3);
    // Our slider steps in 0.01, so the stored default is 0.52 rather than
    // Obsidian's exact 0.518; the resulting force differs by 0.6%.
    expect(centerGravity(0.52)).toBeCloseTo(0.1, 2);
  });

  it("is monotonic and clamps out-of-range input", () => {
    const values = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map(sliderForce);
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]);
    }
    expect(sliderForce(-1)).toBe(0);
    expect(sliderForce(2)).toBe(1);
  });

  it("keeps link strength at 1 for the top position", () => {
    expect(linkStrength(1)).toBeCloseTo(1, 6);
  });

  it("keeps repulsion equal to Obsidian's cube at every position", () => {
    // Obsidian sends slider ** 3; ours is 1000 at the default 10, so the two
    // curves agree up to that constant.
    for (const v of [1, 5, 10, 20]) {
      expect(repelForce(v)).toBeCloseTo(Math.pow(v, 3), 6);
    }
  });
});
