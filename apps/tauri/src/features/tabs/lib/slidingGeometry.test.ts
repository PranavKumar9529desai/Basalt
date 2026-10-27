import { describe, expect, it } from "vitest";
import {
  computeCullingStates,
  computeScrollTarget,
  computeStackedLayout,
  STACKED_MIN_PANE_WIDTH,
} from "./slidingGeometry";

describe("slidingGeometry", () => {
  describe("computeStackedLayout", () => {
    it("distributes available pane width among sticky spines", () => {
      const spineWidths = [40, 40, 40];
      const layout = computeStackedLayout(3, spineWidths, 1000, 0);

      expect(layout.availablePaneWidth).toBe(880);
      expect(layout.minPaneWidth).toBe(880 / 3);

      expect(layout.spines[0]).toEqual({
        left: 0,
        right: 80,
        width: 40,
        isActive: true,
      });
      expect(layout.spines[1]).toEqual({
        left: 40,
        right: 40,
        width: 40,
        isActive: false,
      });
      expect(layout.spines[2]).toEqual({
        left: 80,
        right: 0,
        width: 40,
        isActive: false,
      });

      expect(layout.panes[0].left).toBe(40);
      expect(layout.panes[0].width).toBe(880);
      expect(layout.panes[1].left).toBe(80);
      expect(layout.panes[2].left).toBe(120);
    });

    it("clamps available pane width to minimum 300px in narrow containers", () => {
      const spineWidths = [40, 40];
      const layout = computeStackedLayout(2, spineWidths, 350, 0);
      expect(layout.availablePaneWidth).toBe(STACKED_MIN_PANE_WIDTH);
    });
  });

  describe("computeCullingStates", () => {
    it("never marks the active tab as culled", () => {
      const spineWidths = [40, 40, 40];
      const paneWidths = [880, 880, 880];

      // Active tab 0 at scrollLeft = 5000 (far away)
      const states = computeCullingStates(spineWidths, paneWidths, 5000, 1000, 0);
      expect(states[0]).toBe(false);
    });

    it("marks offscreen panes as culled based on natural flow and viewport boundaries", () => {
      const spineWidths = [40, 40, 40];
      const paneWidths = [880, 880, 880];

      // At scrollLeft = 0: viewport is [0, 1000].
      // Pane 0: [40, 920] (in view)
      // Pane 1: [960, 1840] (starts at 960 < 1000, partially in view)
      // Pane 2: [1880, 2760] (starts at 1880 >= 1000, offscreen right)
      const at0 = computeCullingStates(spineWidths, paneWidths, 0, 1000, 0);
      expect(at0[0]).toBe(false);
      expect(at0[1]).toBe(false);
      expect(at0[2]).toBe(true);

      // At scrollLeft = 920: viewport is [920, 1920].
      // Pane 0: [40, 920] (ends at 920 <= 920, offscreen left)
      // Pane 1: [960, 1840] (in view)
      // Pane 2: [1880, 2760] (starts at 1880 < 1920, partially in view)
      const at920 = computeCullingStates(spineWidths, paneWidths, 920, 1000, 1);
      expect(at920[0]).toBe(true);
      expect(at920[1]).toBe(false);
      expect(at920[2]).toBe(false);
    });
  });

  describe("computeScrollTarget", () => {
    it("calculates exact u / h target scroll positions", () => {
      const spineWidths = [40, 40, 40];
      const paneWidths = [880, 880, 880];

      // For target index 1 at scrollLeft = 0:
      // Target offset = 880px
      const target = computeScrollTarget(spineWidths, paneWidths, 1, 0, 1000);
      expect(target).toBe(880);

      // When already in view at scrollLeft = 880, returns null
      const inView = computeScrollTarget(spineWidths, paneWidths, 1, 880, 1000);
      expect(inView).toBeNull();
    });
  });
});
