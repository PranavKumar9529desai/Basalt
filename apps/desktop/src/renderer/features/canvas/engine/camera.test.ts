import { describe, expect, it } from "vitest";
import {
  CanvasCamera,
  DAMPING_BASE,
  MAX_ZOOM,
  MIN_ZOOM,
  SNAP_EPSILON,
  WHEEL_PAN_DAMPING,
  ZOOM_BREAKPOINT,
  ZOOM_STEP,
  type CanvasWheelInput,
} from "./camera";

function wheel(overrides: Partial<CanvasWheelInput> = {}): CanvasWheelInput {
  return {
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    spaceHeld: false,
    domCenter: { x: 0, y: 0 },
    ...overrides,
  };
}

function settle(camera: CanvasCamera): void {
  camera.finishViewportAnimation = true;
  camera.tick(0);
}

describe("CanvasCamera constants", () => {
  it("exposes Obsidian zoom, damping, and grid constants", () => {
    expect(MIN_ZOOM).toBe(-4);
    expect(MAX_ZOOM).toBe(1);
    expect(ZOOM_BREAKPOINT).toBe(-1.7);
    expect(SNAP_EPSILON).toBe(0.01);
    expect(DAMPING_BASE).toBe(0.984);
    expect(WHEEL_PAN_DAMPING).toBe(0.93);
    expect(ZOOM_STEP).toBe(0.5);
  });
});

describe("CanvasCamera coordinates and viewport", () => {
  it("converts between DOM-center offsets and world coordinates", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(200, -100, 1, true);
    expect(camera.scale).toBe(2);
    expect(camera.posFromDom({ x: 100, y: -50 })).toEqual({ x: 250, y: -125 });
    expect(camera.domFromPos({ x: 250, y: -125 })).toEqual({ x: 100, y: -50 });
    const roundTrip = camera.posFromDom(camera.domFromPos({ x: 42, y: -17 }));
    expect(roundTrip.x).toBeCloseTo(42);
    expect(roundTrip.y).toBeCloseTo(-17);
  });

  it("computes the world viewport bbox from center, size, and scale", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(800, 600);
    camera.setViewport(100, 50, -1, true);
    expect(camera.getViewportBBox()).toEqual({
      minX: -700,
      minY: -550,
      maxX: 900,
      maxY: 650,
    });
  });

  it("builds the centered CSS transform and zoom-invariant helpers", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(800, 600);
    camera.setViewport(100, 50, 0, true);
    expect(camera.cssTransform()).toBe(
      "translate(400px, 300px) scale(1) translate(-100px, -50px)",
    );
    expect(camera.zoomMultiplier()).toBe(1);
    expect(camera.isZoomedOut()).toBe(false);

    camera.setViewport(0, 0, -2, true);
    expect(camera.zoomMultiplier()).toBe(2);
    expect(camera.isZoomedOut()).toBe(true);
  });

  it("animates resetZoom toward 100% without moving the world center", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(800, 600);
    camera.setViewport(120, -40, -2, true);
    camera.resetZoom();
    expect(camera.tZoom).toBe(0);
    expect(camera.zoom).toBe(-2);
    settle(camera);
    expect(camera.zoom).toBe(0);
    expect(camera.scale).toBe(1);
    expect(camera.x).toBe(120);
    expect(camera.y).toBe(-40);
  });
});

describe("CanvasCamera bbox framing", () => {
  it("never zooms past 100% and centers a small bbox", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.zoomToBbox({ minX: 0, minY: 0, maxX: 400, maxY: 400 }, true);
    expect(camera.zoom).toBe(0);
    expect(camera.scale).toBe(1);
    expect(camera.x).toBe(200);
    expect(camera.y).toBe(200);
  });

  it("applies 1.1x padding when fitting a large bbox", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1100, 1100);
    camera.zoomToBbox({ minX: 0, minY: 0, maxX: 4000, maxY: 4000 });
    expect(camera.tZoom).toBeCloseTo(-2);
    expect(camera.tx).toBe(2000);
    expect(camera.ty).toBe(2000);
    expect(camera.zoom).toBe(0);
    settle(camera);
    expect(camera.zoom).toBeCloseTo(-2);
    expect(camera.scale).toBeCloseTo(0.25);
    expect(camera.x).toBe(2000);
    expect(camera.y).toBe(2000);
  });

  it("clamps fit scale to the minimum zoom scale", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(800, 600);
    camera.zoomToBbox({ minX: 0, minY: 0, maxX: 1_000_000, maxY: 1_000_000 }, true);
    expect(camera.scale).toBe(0.0625);
    expect(camera.zoom).toBe(MIN_ZOOM);
  });

  it("ignores bbox framing while the viewport has zero size", () => {
    const camera = new CanvasCamera();
    camera.zoomToBbox({ minX: 0, minY: 0, maxX: 400, maxY: 400 });
    expect(camera.tZoom).toBe(0);
    expect(camera.tx).toBe(0);
    expect(camera.ty).toBe(0);
  });
});

describe("CanvasCamera damping and tick", () => {
  it("advances targets with exponential damping and settles at the targets", () => {
    const camera = new CanvasCamera();
    camera.setViewport(0, 0, 0, true);
    camera.panBy(100, -50);
    expect(camera.x).toBe(0);
    expect(camera.tx).toBe(100);

    const a = 1 - DAMPING_BASE ** 16;
    expect(camera.tick(16)).toBe(true);
    expect(camera.x).toBeCloseTo(100 * a);
    expect(camera.y).toBeCloseTo(-50 * a);
    let frames = 0;
    while (camera.tick(16) && frames < 5000) frames += 1;
    expect(frames).toBeGreaterThan(0);
    expect(camera.x).toBe(100);
    expect(camera.y).toBe(-50);
  });

  it("snaps sub-epsilon pan and zoom deltas to their targets", () => {
    const camera = new CanvasCamera();
    camera.setViewport(0, 0, 0, true);
    camera.panBy(0.005, 0);
    expect(camera.tick(1)).toBe(false);
    expect(camera.x).toBe(0.005);

    const zoomCamera = new CanvasCamera();
    zoomCamera.setViewport(0, 0, 0, true);
    zoomCamera.zoomBy(0.005);
    expect(zoomCamera.tick(1)).toBe(false);
    expect(zoomCamera.zoom).toBe(0.005);
    expect(zoomCamera.tZoom).toBe(0.005);
  });

  it("finishes viewport animations in a single tick when bypassed", () => {
    const panCamera = new CanvasCamera();
    panCamera.setViewport(0, 0, 0, true);
    panCamera.panBy(200, 100);
    panCamera.finishViewportAnimation = true;
    expect(panCamera.tick(1)).toBe(false);
    expect(panCamera.finishViewportAnimation).toBe(false);
    expect(panCamera.x).toBe(200);
    expect(panCamera.y).toBe(100);

    const zoomCamera = new CanvasCamera();
    zoomCamera.setViewportSize(800, 600);
    zoomCamera.zoomToBbox({ minX: 0, minY: 0, maxX: 4000, maxY: 4000 });
    zoomCamera.finishViewportAnimation = true;
    expect(zoomCamera.tick(1)).toBe(false);
    expect(zoomCamera.x).toBe(2000);
    expect(zoomCamera.y).toBe(2000);
    expect(zoomCamera.zoom).toBeCloseTo(Math.log2(600 / (1.1 * 4000)));
    expect(zoomCamera.scale).toBeCloseTo(600 / (1.1 * 4000));
  });

  it("supports immediate pan, zoom, and viewport updates", () => {
    const camera = new CanvasCamera();
    camera.setViewport(10, 20, 0, true);
    camera.panBy(5, -5, true);
    expect(camera.x).toBe(15);
    expect(camera.y).toBe(15);
    expect(camera.tx).toBe(15);
    expect(camera.ty).toBe(15);

    camera.zoomBy(1, { x: 100, y: 50 }, true);
    expect(camera.zoom).toBe(1);
    expect(camera.scale).toBe(2);
  });
});

describe("CanvasCamera zoom-to-cursor", () => {
  it("keeps the world point under the cursor fixed while zooming in", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    const cursor = { x: 100, y: 50 };
    const before = camera.posFromDom(cursor);
    camera.zoomBy(1, cursor);
    settle(camera);
    expect(camera.zoom).toBe(1);
    expect(camera.scale).toBe(2);
    expect(camera.x).toBe(50);
    expect(camera.y).toBe(25);
    const after = camera.posFromDom(cursor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("zooms around the viewport center when no cursor is provided", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(30, -20, 0, true);
    camera.zoomBy(-1);
    settle(camera);
    expect(camera.zoom).toBe(-1);
    expect(camera.scale).toBe(0.5);
    expect(camera.x).toBe(30);
    expect(camera.y).toBe(-20);
  });
});

describe("CanvasCamera applyWheel", () => {
  it("zooms to cursor on wheel zoom-in and keeps damping for discrete ticks", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    const domCenter = { x: 100, y: 50 };
    const before = camera.posFromDom(domCenter);
    camera.applyWheel(
      wheel({ deltaY: -150, ctrlKey: true, domCenter, wheelDeltaY: -120 }),
    );
    expect(camera.tZoom).toBeCloseTo(0.5);
    expect(camera.zoomCenter).toEqual(domCenter);
    expect(camera.finishViewportAnimation).toBe(false);
    settle(camera);
    expect(camera.zoom).toBeCloseTo(0.5);
    const after = camera.posFromDom(domCenter);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("zooms toward the viewport center on wheel zoom-out", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    camera.applyWheel(
      wheel({
        deltaY: 300,
        ctrlKey: true,
        domCenter: { x: 100, y: 50 },
        wheelDeltaY: -120,
      }),
    );
    expect(camera.tZoom).toBeCloseTo(-1);
    expect(camera.zoomCenter).toEqual({ x: 0, y: 0 });
    settle(camera);
    expect(camera.zoom).toBeCloseTo(-1);
    expect(camera.x).toBe(0);
    expect(camera.y).toBe(0);
  });

  it("doubles macOS non-integer pinch zoom deltas", () => {
    const mac = new CanvasCamera();
    mac.applyWheel(wheel({ deltaY: -1.5, ctrlKey: true, isMac: true }));
    expect(mac.tZoom).toBeCloseTo(0.01);
    const other = new CanvasCamera();
    other.applyWheel(wheel({ deltaY: -1.5, ctrlKey: true, isMac: false }));
    expect(other.tZoom).toBeCloseTo(0.005);
  });

  it("zooms with metaKey and held space", () => {
    const meta = new CanvasCamera();
    meta.applyWheel(wheel({ deltaY: -300, metaKey: true }));
    expect(meta.tZoom).toBeCloseTo(1);
    const space = new CanvasCamera();
    space.applyWheel(wheel({ deltaY: -300, spaceHeld: true }));
    expect(space.tZoom).toBeCloseTo(1);
  });

  it("pans with 0.93 damping and keeps damping for discrete mouse ticks", () => {
    const camera = new CanvasCamera();
    camera.setViewport(0, 0, 0, true);
    camera.applyWheel(wheel({ deltaY: 100, wheelDeltaY: -120 }));
    expect(camera.tx).toBe(0);
    expect(camera.ty).toBeCloseTo(93);
    expect(camera.finishViewportAnimation).toBe(false);
    expect(camera.tick(16)).toBe(true);
    expect(camera.y).toBeCloseTo(93 * (1 - DAMPING_BASE ** 16));
  });

  it("maps Shift vertical wheel to horizontal pan and scales delta modes", () => {
    const shifted = new CanvasCamera();
    shifted.setViewport(0, 0, 0, true);
    shifted.applyWheel(wheel({ deltaY: 100, shiftKey: true, wheelDeltaY: -120 }));
    expect(shifted.tx).toBeCloseTo(93);
    expect(shifted.ty).toBe(0);

    const lined = new CanvasCamera();
    lined.setViewport(0, 0, 0, true);
    lined.applyWheel(wheel({ deltaX: 1, deltaY: 2, deltaMode: 1 }));
    expect(lined.tx).toBeCloseTo(40 * WHEEL_PAN_DAMPING);
    expect(lined.ty).toBeCloseTo(80 * WHEEL_PAN_DAMPING);
    expect(lined.finishViewportAnimation).toBe(true);

    const paged = new CanvasCamera();
    paged.setViewport(0, 0, 0, true);
    paged.applyWheel(wheel({ deltaX: 0, deltaY: 1, deltaMode: 2 }));
    expect(paged.ty).toBeCloseTo(800 * WHEEL_PAN_DAMPING);
  });

  it("bypasses damping for trackpad events", () => {
    const camera = new CanvasCamera();
    camera.setViewport(0, 0, 0, true);
    camera.applyWheel(wheel({ deltaY: 40, wheelDeltaY: -120 }));
    expect(camera.ty).toBeCloseTo(40 * WHEEL_PAN_DAMPING);
    expect(camera.finishViewportAnimation).toBe(true);
    expect(camera.tick(1)).toBe(false);
    expect(camera.y).toBeCloseTo(40 * WHEEL_PAN_DAMPING);
  });
});

describe("CanvasCamera panIntoView", () => {
  it("leaves an already visible bbox untouched", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    camera.panIntoView({ minX: -100, minY: -100, maxX: 100, maxY: 100 });
    expect(camera.tx).toBe(0);
    expect(camera.ty).toBe(0);
  });

  it("nudges minimally inside the viewport using grid padding", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    camera.panIntoView({ minX: -600, minY: -500, maxX: -400, maxY: -300 });
    expect(camera.tx).toBe(-120);
    expect(camera.ty).toBe(-120);
    settle(camera);
    expect(camera.x).toBe(-120);
    expect(camera.y).toBe(-120);
  });

  it("nudges right and bottom edges into view", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(0, 0, 0, true);
    camera.panIntoView({ minX: 450, minY: 350, maxX: 650, maxY: 550 });
    expect(camera.tx).toBe(170);
    expect(camera.ty).toBe(170);
  });

  it("zooms to fit when the padded bbox exceeds the viewport", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(800, 600);
    camera.setViewport(0, 0, 0, true);
    camera.panIntoView({ minX: 0, minY: 0, maxX: 2000, maxY: 2000 }, 0);
    expect(camera.tx).toBe(1000);
    expect(camera.ty).toBe(1000);
    expect(camera.tZoom).toBeCloseTo(Math.log2(600 / (1.1 * 2000)));
  });
});

describe("CanvasCamera adaptive grid", () => {
  it("steps grid spacing 20/40/80/160 across zoom thresholds", () => {
    const camera = new CanvasCamera();
    const spacingAt = (zoom: number) => {
      camera.setViewport(0, 0, zoom, true);
      return camera.gridSpacing();
    };
    expect(spacingAt(0)).toBe(20);
    expect(spacingAt(-0.91)).toBe(20);
    expect(spacingAt(-0.92)).toBe(40);
    expect(spacingAt(-2.16)).toBe(40);
    expect(spacingAt(-2.17)).toBe(80);
    expect(spacingAt(-3.3)).toBe(80);
    expect(spacingAt(-3.31)).toBe(160);
    expect(spacingAt(MIN_ZOOM)).toBe(160);
  });
});

describe("CanvasCamera state persistence", () => {
  it("round-trips the canonical canvas view state", () => {
    const camera = new CanvasCamera();
    expect(camera.getState()).toEqual({ type: "canvas", x: 0, y: 0, zoom: 0 });
    camera.setViewport(120, -80, -1, true);
    expect(camera.getState()).toEqual({ type: "canvas", x: 120, y: -80, zoom: -1 });

    const restored = new CanvasCamera();
    expect(restored.restoreState({ type: "canvas", x: 400, y: -200, zoom: 0.5 })).toBe(true);
    expect(restored.getState()).toEqual({ type: "canvas", x: 400, y: -200, zoom: 0.5 });
    expect(restored.scale).toBeCloseTo(2 ** 0.5);
    expect(restored.tx).toBe(400);
    expect(restored.ty).toBe(-200);
    expect(restored.tZoom).toBe(0.5);
    expect(restored.tick(16)).toBe(false);
  });

  it("clamps restored zoom to camera bounds", () => {
    const high = new CanvasCamera();
    expect(high.restoreState({ type: "canvas", x: 1, y: 2, zoom: 9 })).toBe(true);
    expect(high.zoom).toBe(MAX_ZOOM);
    expect(high.scale).toBe(2);

    const low = new CanvasCamera();
    expect(low.restoreState({ type: "canvas", x: 1, y: 2, zoom: -99 })).toBe(true);
    expect(low.zoom).toBe(MIN_ZOOM);
    expect(low.scale).toBe(0.0625);
  });

  it("ignores default, malformed, and non-canvas states", () => {
    const camera = new CanvasCamera();
    camera.setViewport(50, 60, -1, true);
    const before = camera.getState();
    expect(camera.restoreState({ type: "canvas", x: 0, y: 0, zoom: 0 })).toBe(false);
    expect(camera.getState()).toEqual(before);
    expect(camera.restoreState({ type: "markdown" })).toBe(false);
    expect(camera.restoreState(null)).toBe(false);
    expect(camera.restoreState({})).toBe(false);
    expect(camera.restoreState({ type: "canvas", x: Number.NaN, y: 0, zoom: 0 })).toBe(false);
    expect(camera.getState()).toEqual(before);
  });

  it("restores legacy pan/zoom state relative to the viewport center", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    expect(
      camera.restoreState({ type: "canvas", pan: { x: 100, y: 50 }, zoom: 0.5 }),
    ).toBe(true);
    expect(camera.getState()).toEqual({ type: "canvas", x: 800, y: 700, zoom: -1 });
    expect(camera.scale).toBe(0.5);
    expect(camera.tx).toBe(800);
    expect(camera.ty).toBe(700);
    expect(camera.tZoom).toBe(-1);
  });

  it("ignores default and invalid legacy pan/zoom states", () => {
    const camera = new CanvasCamera();
    camera.setViewportSize(1000, 800);
    camera.setViewport(10, 20, -1, true);
    const before = camera.getState();
    expect(camera.restoreState({ type: "canvas", pan: { x: 0, y: 0 }, zoom: 1 })).toBe(false);
    expect(camera.restoreState({ type: "canvas", pan: { x: 0, y: 0 }, zoom: 0 })).toBe(false);
    expect(
      camera.restoreState({
        type: "canvas",
        pan: { x: Number.POSITIVE_INFINITY, y: 0 },
        zoom: 1,
      }),
    ).toBe(false);
    expect(camera.getState()).toEqual(before);
  });
});
