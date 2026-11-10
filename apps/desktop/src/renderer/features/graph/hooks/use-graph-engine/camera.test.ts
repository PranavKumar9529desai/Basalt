import { describe, expect, it } from "vitest";
import type { EngineContext } from "./context";
import { advanceCamera, fit, isCameraViewingScene, open } from "./camera";
import { clearCameraKeys, createCameraKeys } from "../../lib/cameraKeys";
import { toWorld } from "../../lib/geometry";

/** Context for view-setting tests: one view, one canvas, optional frame. */
function makeViewContext(opts: {
  view: { scale: number; ox: number; oy: number; placed?: boolean };
  width?: number;
  height?: number;
  positions?: Float32Array | null;
}): EngineContext {
  const { view, width = 1200, height = 800, positions = null } = opts;
  return {
    viewRef: { current: view },
    frameRef: {
      current: positions
        ? { positions, nodeCount: positions.length / 2, alpha: 1 }
        : null,
    },
    activeMapRef: { current: positions ? [0, 1] : [] },
    glRef: { current: { clientWidth: width, clientHeight: height } },
    cameraMotionRef: { current: null },
    dirtyRef: { current: false },
  } as unknown as EngineContext;
}

function makeContext(scale = 1, ox = 0, oy = 0): EngineContext {
  return {
    viewRef: { current: { scale, ox, oy, placed: true } },
    cameraMotionRef: {
      current: {
        targetScale: 4,
        targetOx: 120,
        targetOy: -80,
        anchor: null,
      },
    },
    glRef: { current: { clientWidth: 800, clientHeight: 600 } },
    keysRef: { current: createCameraKeys() },
    panVelocityRef: { current: { x: 0, y: 0 } },
    lastWheelRef: { current: Number.NEGATIVE_INFINITY },
  } as unknown as EngineContext;
}

describe("advanceCamera", () => {
  it("approaches the target without overshooting", () => {
    const ctx = makeContext();
    let previousScale = ctx.viewRef.current.scale;
    let previousOx = ctx.viewRef.current.ox;

    for (let i = 0; i < 4; i++) {
      advanceCamera(ctx);
      expect(ctx.viewRef.current.scale).toBeGreaterThan(previousScale);
      expect(ctx.viewRef.current.scale).toBeLessThanOrEqual(4);
      expect(ctx.viewRef.current.ox).toBeGreaterThan(previousOx);
      expect(ctx.viewRef.current.ox).toBeLessThanOrEqual(120);
      previousScale = ctx.viewRef.current.scale;
      previousOx = ctx.viewRef.current.ox;
    }
  });

  it("closes 15% of the zoom gap per frame (Obsidian's updateZoom)", () => {
    const ctx = makeContext();
    advanceCamera(ctx);
    expect(ctx.viewRef.current.scale).toBeCloseTo(1 + (4 - 1) * 0.15, 6);
  });

  it("eases at the same rate on a 120 Hz frame", () => {
    const ctx = makeContext();
    advanceCamera(ctx, 8.33);
    const perFrame = 1 - Math.pow(0.85, 8.33 / 16.67);
    expect(ctx.viewRef.current.scale).toBeCloseTo(1 + (4 - 1) * perFrame, 6);
  });

  it("snaps once it is within 1% of the target ratio", () => {
    const ctx = makeContext();
    ctx.cameraMotionRef.current!.targetScale = 1.005;
    advanceCamera(ctx);
    expect(ctx.viewRef.current.scale).toBe(1.005);
  });

  it("keeps the anchored world point glued to the cursor while zooming", () => {
    const ctx = makeContext();
    const anchor = { x: 400, y: 300 };
    ctx.cameraMotionRef.current = {
      targetScale: 4,
      targetOx: 0,
      targetOy: 0,
      anchor,
    };
    const before = toWorld(anchor.x, anchor.y, ctx.viewRef.current);

    for (let i = 0; i < 20; i++) {
      advanceCamera(ctx);
      const [wx, wy] = toWorld(anchor.x, anchor.y, ctx.viewRef.current);
      expect(wx).toBeCloseTo(before[0], 6);
      expect(wy).toBeCloseTo(before[1], 6);
    }
    expect(ctx.viewRef.current.scale).toBeGreaterThan(1);
  });

  it("drives the pan from held arrow keys", () => {
    const ctx = makeContext();
    ctx.cameraMotionRef.current = null;
    ctx.keysRef.current.left = true;
    // Obsidian applies last frame's velocity before retargeting it, so the
    // first frame only ramps the velocity up.
    advanceCamera(ctx, 16.67);
    advanceCamera(ctx, 16.67);
    // ArrowLeft moves the viewport left, so the content offset grows.
    expect(ctx.viewRef.current.ox).toBeGreaterThan(0);
  });

  it("keeps the physics gate closed while a key or glide drives the camera", () => {
    const ctx = makeContext();
    ctx.cameraMotionRef.current = null;
    ctx.keysRef.current.right = true;
    advanceCamera(ctx, 16.67);
    expect(performance.now() - ctx.lastWheelRef.current).toBeLessThan(150);

    clearCameraKeys(ctx.keysRef.current);
    ctx.panVelocityRef.current = { x: 0, y: 0 };
  });

  it("applies released-pan inertia and dies out", () => {
    const ctx = makeContext();
    ctx.cameraMotionRef.current = null;
    ctx.panVelocityRef.current = { x: 1, y: 0 };
    advanceCamera(ctx);
    expect(ctx.viewRef.current.ox).toBeCloseTo(16.67, 1);
    for (let i = 0; i < 400; i++) advanceCamera(ctx);
    expect(ctx.panVelocityRef.current.x).toBe(0);
  });

  it("settles exactly on the target", () => {
    const ctx = makeContext();
    let active = true;
    for (let i = 0; i < 200; i++) active = advanceCamera(ctx);

    expect(active).toBe(false);
    expect(ctx.viewRef.current).toMatchObject({
      scale: 4,
      ox: 120,
      oy: -80,
    });
  });
});

describe("fit", () => {
  it("does not place the camera while the canvas has no size", () => {
    const view = { scale: 1, ox: 0, oy: 0, placed: false };
    const ctx = makeViewContext({
      view,
      width: 0,
      height: 0,
      positions: new Float32Array([0, 0, 10, 10]),
    });

    fit(ctx);
    expect(view.placed).toBe(false);
    expect(ctx.dirtyRef.current).toBe(false);
  });

  it("does not place the camera or compute NaN when positions are empty", () => {
    const view = { scale: 1, ox: 0, oy: 0, placed: false };
    const ctx = makeViewContext({ view, positions: new Float32Array(0) });

    fit(ctx);
    expect(view.placed).toBe(false);
    expect(Number.isNaN(view.ox)).toBe(false);
    expect(Number.isNaN(view.oy)).toBe(false);
  });

  it("centres the layout and places the camera when both are valid", () => {
    const view = { scale: 1, ox: 0, oy: 0, placed: false };
    const ctx = makeViewContext({
      view,
      width: 800,
      height: 600,
      positions: new Float32Array([-100, -100, 100, 100]),
    });

    fit(ctx);
    expect(view.placed).toBe(true);
    expect(ctx.dirtyRef.current).toBe(true);
    expect(view.ox).toBe(400);
    expect(view.oy).toBe(300);
  });
});

describe("isCameraViewingScene", () => {
  it("returns false when nodes are panned off-screen", () => {
    const view = { scale: 1 / 128, ox: 122, oy: 1138 };
    const positions = new Float32Array([-100, -100, 100, 100]);
    expect(isCameraViewingScene(view, positions, 2, 1200, 800)).toBe(false);
  });

  it("returns true when nodes overlap the screen viewport", () => {
    const view = { scale: 1, ox: 400, oy: 300 };
    const positions = new Float32Array([-100, -100, 100, 100]);
    expect(isCameraViewingScene(view, positions, 2, 800, 600)).toBe(true);
  });
});

describe("open", () => {
  it("opens at unit scale with the layout centre on screen (Obsidian)", () => {
    const view = { scale: 0.02, ox: 10, oy: 10, placed: false };
    const ctx = makeViewContext({ view });

    open(ctx);

    // Fitting a 25k vault instead puts every node at 1-3 px and the graph reads
    // as a haze; the opening frame is a readable window, "Fit" is an action.
    expect(view).toMatchObject({ scale: 1, ox: 600, oy: 400, placed: true });
    expect(ctx.dirtyRef.current).toBe(true);
  });

  it("does nothing before the canvas has a size", () => {
    const view = { scale: 0.02, ox: 10, oy: 10, placed: false };
    const ctx = makeViewContext({ view, width: 0, height: 0 });

    open(ctx);

    expect(view.placed).toBe(false);
    expect(view.scale).toBe(0.02);
  });
});
