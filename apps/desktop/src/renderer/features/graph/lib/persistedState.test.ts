import { describe, expect, it } from "vitest";
import { buildPersistedState } from "./persistedState";
import { isDefaultCamera } from "./geometry";
import type { PersistenceValues } from "../types";

const mockValues: PersistenceValues = {
  query: "",
  local: false,
  localDepth: 2,
  localRoot: null,
  showOrphans: true,
  showTags: false,
  showFolders: false,
  showAttach: false,
  hideUnresolved: true,
  showArrows: false,
  colorMode: "single",
  controlsOpen: true,
  colorGroups: [],
  localForelinks: true,
  localBacklinks: true,
  localInterlinks: true,
  nodeSizeMult: 1,
  lineSizeMult: 1,
  textFadeMult: 0,
  repelStrength: 10,
  linkDistance: 250,
  linkStrength: 1,
  centerStrength: 0.52,
};

describe("buildPersistedState", () => {
  it("omits camera when not placed (uninitialized dummy camera)", () => {
    const camera = { scale: 1, ox: 0, oy: 0, placed: false };
    const state = buildPersistedState(mockValues, camera);
    expect(state.camera).toBeUndefined();
  });

  it("omits camera when placed is true but values are the default camera (1, 0, 0)", () => {
    const camera = { scale: 1, ox: 0, oy: 0, placed: true };
    const state = buildPersistedState(mockValues, camera);
    expect(state.camera).toBeUndefined();
  });

  it("persists camera when placed and scale or offsets have been positioned", () => {
    const camera = { scale: 0.85, ox: 150, oy: -200, placed: true };
    const state = buildPersistedState(mockValues, camera);
    expect(state.camera).toEqual({ scale: 0.85, ox: 150, oy: -200 });
  });
});

describe("isDefaultCamera", () => {
  it("returns true for uninitialized scale 1, ox 0, oy 0", () => {
    expect(isDefaultCamera({ scale: 1, ox: 0, oy: 0 })).toBe(true);
  });
  it("returns true for sub-pixel floating-point drift near default", () => {
    expect(isDefaultCamera({ scale: 1.000001, ox: 0.00001, oy: -0.00002 })).toBe(true);
  });

  it("returns false when scale or offsets have moved", () => {
    expect(isDefaultCamera({ scale: 1.5, ox: 0, oy: 0 })).toBe(false);
    expect(isDefaultCamera({ scale: 1, ox: 10, oy: 0 })).toBe(false);
    expect(isDefaultCamera({ scale: 1, ox: 0, oy: -10 })).toBe(false);
  });
});
