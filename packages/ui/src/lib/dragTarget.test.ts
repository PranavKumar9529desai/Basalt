import { describe, expect, it } from "vitest";
import { targetIndexForSlots } from "./dragTarget";

const slots = [
  { start: 0, size: 100 },
  { start: 100, size: 100 },
  { start: 200, size: 100 },
];
// Midpoints: 50, 150, 250. Hysteresis margin: 6px.

describe("targetIndexForSlots", () => {
  it("targets the last slot whose midpoint is left of the pointer", () => {
    expect(targetIndexForSlots(slots, 10, 0)).toBe(0);
    expect(targetIndexForSlots(slots, 160, 1)).toBe(1);
    expect(targetIndexForSlots(slots, 9999, 2)).toBe(2);
    expect(targetIndexForSlots(slots, -50, 0)).toBe(0);
    expect(targetIndexForSlots([], 100, 0)).toBe(0);
  });

  it("holds the current target inside the hysteresis band around its midpoint", () => {
    // Target 1 (midpoint 150): jitter just below/above the next midpoint
    // the target holds at 1 instead of flipping to 2 or down to 0.
    expect(targetIndexForSlots(slots, 255, 1)).toBe(1);
    expect(targetIndexForSlots(slots, 257, 1)).toBe(2);
    expect(targetIndexForSlots(slots, 145, 1)).toBe(1);
    expect(targetIndexForSlots(slots, 143, 1)).toBe(0);
  });

  it("oscillating around a midpoint holds the target", () => {
    let target = 1;
    for (const pointer of [252, 248, 254, 246, 255, 245]) {
      target = targetIndexForSlots(slots, pointer, target);
      expect(target).toBe(1);
    }
    for (const pointer of [148, 152, 146, 154, 145, 155]) {
      target = targetIndexForSlots(slots, pointer, target);
      expect(target).toBe(1);
    }
  });

  it("clamps an out-of-range current target to the raw slot", () => {
    expect(targetIndexForSlots(slots, 260, 99)).toBe(2);
    expect(targetIndexForSlots(slots, 10, -3)).toBe(0);
  });

  it("accepts jumps past the margin in one move", () => {
    expect(targetIndexForSlots(slots, 290, 0)).toBe(2);
    expect(targetIndexForSlots(slots, 10, 2)).toBe(0);
  });
});
