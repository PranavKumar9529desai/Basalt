// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { CanvasStacking } from "./stacking";

describe("CanvasStacking", () => {
  it("orders groups, selection, edges, cards, and overlays into explicit tiers", () => {
    const root = document.createElement("div");
    const stacking = new CanvasStacking(root);
    expect(Number(root.style.getPropertyValue("--canvas-z-selection"))).toBe(-1);
    expect(Number(root.style.getPropertyValue("--canvas-z-edges"))).toBe(0);
    expect(Number(root.style.getPropertyValue("--canvas-z-snap"))).toBe(1);
    expect(Number(root.style.getPropertyValue("--canvas-z-marquee"))).toBe(2);
    expect(Number(root.style.getPropertyValue("--canvas-z-interaction"))).toBe(3);

    const group = stacking.groupZIndex(400, 300);
    const first = stacking.nextCardZIndex();
    const second = stacking.nextCardZIndex();
    const elevated = stacking.nextCardZIndex();
    expect(group).toBe(-120000);
    expect(group).toBeLessThan(stacking.overlayZIndex("selection"));
    expect(stacking.overlayZIndex("selection")).toBeLessThan(
      stacking.overlayZIndex("edges"),
    );
    expect(stacking.overlayZIndex("edges")).toBeLessThan(first);
    expect(second).toBeGreaterThan(first);
    expect(elevated).toBeGreaterThan(second);
    expect(stacking.overlayZIndex("snap")).toBeGreaterThan(elevated);
    expect(stacking.overlayZIndex("marquee")).toBeGreaterThan(
      stacking.overlayZIndex("snap"),
    );
    expect(stacking.overlayZIndex("interaction")).toBeGreaterThan(
      stacking.overlayZIndex("marquee"),
    );
  });

  it("writes updated overlay tiers onto its root as cards are added or elevated", () => {
    const root = document.createElement("div");
    const stacking = new CanvasStacking(root);
    stacking.nextCardZIndex();
    expect(root.style.getPropertyValue("--canvas-z-interaction")).toBe("4");
    stacking.nextCardZIndex();
    expect(root.style.getPropertyValue("--canvas-z-snap")).toBe("3");
    expect(root.style.getPropertyValue("--canvas-z-marquee")).toBe("4");
    expect(root.style.getPropertyValue("--canvas-z-interaction")).toBe("5");
    const other = document.createElement("div");
    stacking.apply(other);
    expect(other.style.getPropertyValue("--canvas-z-interaction")).toBe("5");
  });

  it("works without a bound root for pure ordering", () => {
    const stacking = new CanvasStacking();
    expect(stacking.overlayZIndex("interaction")).toBe(3);
    expect(stacking.nextCardZIndex()).toBe(1);
    expect(stacking.overlayZIndex("interaction")).toBe(4);
  });
});
