import { describe, expect, it } from "vitest";
import {
  clampDockWidth,
  DOCK_COLLAPSE_THRESHOLD_PX,
  DOCK_MIN_WIDTH_PX,
  maxDockWidth,
} from "./dockWidth";

describe("dock width bounds", () => {
  it("caps a wide window at 80% of the frame", () => {
    expect(maxDockWidth(2000)).toBe(1600);
    expect(clampDockWidth(1900, 2000)).toBe(1600);
  });

  it("keeps the 200px floor on narrow frames", () => {
    expect(maxDockWidth(240)).toBe(DOCK_MIN_WIDTH_PX);
    expect(clampDockWidth(120, 240)).toBe(DOCK_MIN_WIDTH_PX);
  });

  it("collapses below 50px while a drag shrinks the panel", () => {
    expect(DOCK_COLLAPSE_THRESHOLD_PX).toBe(50);
    expect(clampDockWidth(300, 1200)).toBe(300);
  });
});
