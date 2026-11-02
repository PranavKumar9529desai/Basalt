import { describe, expect, it } from "vitest";
import { shouldSyncLivePositions } from "./draw";

describe("shouldSyncLivePositions", () => {
  it("keeps live positions while labels are visible", () => {
    expect(shouldSyncLivePositions(2, 0, false, false)).toBe(true);
    expect(shouldSyncLivePositions(1, -1, false, false)).toBe(true);
  });

  it("keeps live positions during hover and node drag", () => {
    expect(shouldSyncLivePositions(0.25, 0, true, false)).toBe(true);
    expect(shouldSyncLivePositions(0.25, 0, false, true)).toBe(true);
  });

  it("avoids live readback when labels are hidden", () => {
    expect(shouldSyncLivePositions(0.5, 0, false, false)).toBe(false);
  });
});
