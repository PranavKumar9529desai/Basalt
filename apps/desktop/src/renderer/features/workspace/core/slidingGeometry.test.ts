import { describe, expect, it } from "vitest";
import {
  STACKED_MIN_PANE_WIDTH,
  STACKED_PREFERRED_PANE_WIDTH,
  STACKED_SPINE_WIDTH,
  computeStackedLayout,
} from "./slidingGeometry";

describe("computeStackedLayout pane width", () => {
  it("stretches a lone stacked pane to fill the track", () => {
    const layout = computeStackedLayout(1, [STACKED_SPINE_WIDTH], 1194, 0);

    expect(layout.availablePaneWidth).toBe(1194 - STACKED_SPINE_WIDTH);
    expect(layout.panes[0]?.width).toBe(1194 - STACKED_SPINE_WIDTH);
  });

  it("keeps the preferred width and scrolls when panes overflow the track", () => {
    const spines = Array.from({ length: 4 }, () => STACKED_SPINE_WIDTH);
    const layout = computeStackedLayout(4, spines, 1194, 3);

    expect(layout.availablePaneWidth).toBe(STACKED_PREFERRED_PANE_WIDTH);
    expect(layout.panes.every((pane) => pane.width === STACKED_PREFERRED_PANE_WIDTH)).toBe(true);
  });

  it("shares leftover space across panes when all fit above the preferred width", () => {
    const spines = [STACKED_SPINE_WIDTH, STACKED_SPINE_WIDTH];
    const layout = computeStackedLayout(2, spines, 1600, 1);

    expect(layout.availablePaneWidth).toBe((1600 - 2 * STACKED_SPINE_WIDTH) / 2);
    const contentWidth = 2 * STACKED_SPINE_WIDTH + 2 * layout.availablePaneWidth;
    expect(contentWidth).toBe(1600);
  });

  it("never shrinks a pane below the minimum width", () => {
    const layout = computeStackedLayout(2, [STACKED_SPINE_WIDTH, STACKED_SPINE_WIDTH], 200, 0);

    expect(layout.availablePaneWidth).toBe(STACKED_MIN_PANE_WIDTH);
  });
});
