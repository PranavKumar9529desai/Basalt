import { describe, it, expect } from "vitest";

import { MIN_PANE_FRACTION, normalizeSplitSizes } from "../../lib/layoutTree";
import { resizeFractions, type ResizePolicy } from "./resizeGeometry";

function expectFractions(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((fraction, index) => {
    expect(fraction).toBeCloseTo(expected[index], 10);
  });
}

const relativePane: ResizePolicy = {
  mode: "relative",
  minSize: MIN_PANE_FRACTION,
  collapsible: false,
};

const pixelDock: ResizePolicy = {
  mode: "pixel",
  minSize: 200,
  maxSize: 800,
  collapsible: true,
  collapseThreshold: 50,
};

describe("store-core: resize policy geometry", () => {
  it("moves only the two children beside the sash and keeps display equal to request when unconstrained", () => {
    const result = resizeFractions({
      fractions: [0.25, 0.25, 0.5],
      sashIndex: 1,
      delta: 100,
      containerSize: 1000,
      policy: relativePane,
    });

    expectFractions(result.display, [0.25, 0.35, 0.4]);
    expectFractions(result.requested, [0.25, 0.35, 0.4]);
  });

  it("applies a relative pane drag to one fraction pair and honors the minimum", () => {
    const dragged = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: 100,
      containerSize: 1000,
      policy: relativePane,
    });
    expectFractions(dragged.display, [0.6, 0.4]);
    expectFractions(dragged.requested, [0.6, 0.4]);
    expect(dragged.display.reduce((sum, value) => sum + value, 0)).toBeCloseTo(
      1,
      10,
    );

    const overdragged = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: -600,
      containerSize: 1000,
      policy: relativePane,
    });
    expectFractions(overdragged.display, [
      MIN_PANE_FRACTION,
      1 - MIN_PANE_FRACTION,
    ]);
  });

  it("commits a positive requested fraction after an overdrag, clamped or collapsed", () => {
    const overdrag = {
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: -900,
      containerSize: 1000,
    };

    const clamped = resizeFractions({ ...overdrag, policy: relativePane });
    expectFractions(clamped.display, [MIN_PANE_FRACTION, 1 - MIN_PANE_FRACTION]);
    expect(
      clamped.requested.every(
        (fraction) => Number.isFinite(fraction) && fraction > 0,
      ),
    ).toBe(true);
    expect(clamped.requested[1]).toBeCloseTo(1.4, 10);

    const collapsed = resizeFractions({ ...overdrag, policy: pixelDock });
    expectFractions(collapsed.display, [0, 1]);
    expect(
      collapsed.requested.every(
        (fraction) => Number.isFinite(fraction) && fraction > 0,
      ),
    ).toBe(true);
  });

  it("keeps the requested fraction when a narrow frame clamps the displayed fraction", () => {
    const result = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: -400,
      containerSize: 1000,
      policy: pixelDock,
    });

    expectFractions(result.requested, [0.1, 0.9]);
    expectFractions(result.display, [0.2, 0.8]);
  });

  it("caps the displayed fraction at the policy maximum without changing the request", () => {
    const result = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: 400,
      containerSize: 1000,
      policy: pixelDock,
    });

    expectFractions(result.requested, [0.9, 0.1]);
    expectFractions(result.display, [0.8, 0.2]);
  });

  it("resolves ADR-043's minimum to the 0.10 tree invariant, not the stale 0.15 clamp", () => {
    expect(MIN_PANE_FRACTION).toBe(0.1);
    expect(
      normalizeSplitSizes([
        MIN_PANE_FRACTION * 0.5,
        1 - MIN_PANE_FRACTION * 0.5,
      ])[0],
    ).toBe(0.1);

    const result = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: -450,
      containerSize: 1000,
      policy: { ...relativePane, minSize: 0.02 },
    });

    expectFractions(result.requested, [0.05, 0.95]);
    expectFractions(result.display, [0.1, 0.9]);
  });

  it("reports a collapsed display fraction while keeping the requested size", () => {
    const result = resizeFractions({
      fractions: [0.5, 0.5],
      sashIndex: 0,
      delta: -460,
      containerSize: 1000,
      policy: pixelDock,
    });

    expectFractions(result.requested, [0.04, 0.96]);
    expectFractions(result.display, [0, 1]);
  });

  it("applies dock pixel bounds and the collapse gesture to one delta sequence", () => {
    const frame = 1000;
    const dock: ResizePolicy = {
      mode: "pixel",
      minSize: 200,
      maxSize: 800,
      collapsible: true,
      collapseThreshold: 50,
    };
    const base = [0.3, 0.7];
    const drag = (delta: number) =>
      resizeFractions({
        fractions: base,
        sashIndex: 0,
        delta,
        containerSize: frame,
        policy: dock,
      });

    expectFractions(drag(100).requested, [0.4, 0.6]);
    expectFractions(drag(-350).display, [0, 1]);
    expectFractions(drag(-50).display, [0.25, 0.75]);
    expectFractions(drag(600).requested, [0.9, 0.1]);
    expectFractions(drag(600).display, [0.8, 0.2]);
  });

  it("resizes only the adjacent pair of a three-group dock stack", () => {
    const result = resizeFractions({
      fractions: [1 / 3, 1 / 3, 1 / 3],
      sashIndex: 1,
      delta: 80,
      containerSize: 800,
      policy: relativePane,
    });

    expectFractions(result.display, [1 / 3, 0.4333333333, 0.2333333333]);
    expectFractions(result.requested, result.display);
    expect(result.display.reduce((sum, value) => sum + value, 0)).toBeCloseTo(
      1,
      10,
    );
  });

  it("returns the healed current fractions on unusable input", () => {
    const fractions = [Number.NaN, 1];

    const result = resizeFractions({
      fractions,
      sashIndex: 0,
      delta: 100,
      containerSize: 0,
      policy: pixelDock,
    });

    expect(result.display).toEqual(normalizeSplitSizes(fractions));
    expect(result.requested).toEqual(fractions);
  });
});
