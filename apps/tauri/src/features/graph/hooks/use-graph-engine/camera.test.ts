import { describe, expect, it } from "vitest";
import type { EngineContext } from "./context";
import { advanceCamera, fit, isCameraViewingScene } from "./camera";

function makeContext(scale = 1, ox = 0, oy = 0): EngineContext {
  return {
    viewRef: { current: { scale, ox, oy, fitted: true } },
    cameraMotionRef: {
      current: { targetScale: 4, targetOx: 120, targetOy: -80 },
    },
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

  it("settles exactly on the target", () => {
    const ctx = makeContext();
    let active = true;
    for (let i = 0; i < 30; i++) active = advanceCamera(ctx);

    expect(active).toBe(false);
    expect(ctx.viewRef.current).toMatchObject({
      scale: 4,
      ox: 120,
      oy: -80,
    });
  });
});

describe("fit", () => {
  it("does not mark fitted if canvas clientWidth or clientHeight is 0", () => {
    const view = { scale: 1, ox: 0, oy: 0, fitted: false };
    const ctx = {
      viewRef: { current: view },
      frameRef: { current: { positions: new Float32Array([0, 0, 10, 10]), nodeCount: 2, alpha: 1 } },
      activeMapRef: { current: [0, 1] },
      glRef: { current: { clientWidth: 0, clientHeight: 0 } },
      cameraMotionRef: { current: null },
      dirtyRef: { current: false },
    } as unknown as EngineContext;

    fit(ctx);
    expect(view.fitted).toBe(false);
    expect(ctx.dirtyRef.current).toBe(false);
  });
  it("does not mark fitted or compute NaN when frame positions are empty", () => {
    const view = { scale: 1, ox: 0, oy: 0, fitted: false };
    const ctx = {
      viewRef: { current: view },
      frameRef: { current: { positions: new Float32Array(0), nodeCount: 0, alpha: 0 } },
      activeMapRef: { current: [0, 1] },
      glRef: { current: { clientWidth: 800, clientHeight: 600 } },
      cameraMotionRef: { current: null },
      dirtyRef: { current: false },
    } as unknown as EngineContext;

    fit(ctx);
    expect(view.fitted).toBe(false);
    expect(Number.isNaN(view.ox)).toBe(false);
    expect(Number.isNaN(view.oy)).toBe(false);
  });


  it("fits view and marks fitted when valid dimensions and frame are present", () => {
    const view = { scale: 1, ox: 0, oy: 0, fitted: false };
    const ctx = {
      viewRef: { current: view },
      frameRef: { current: { positions: new Float32Array([-100, -100, 100, 100]), nodeCount: 2, alpha: 1 } },
      activeMapRef: { current: [0, 1] },
      glRef: { current: { clientWidth: 800, clientHeight: 600 } },
      cameraMotionRef: { current: null },
      dirtyRef: { current: false },
    } as unknown as EngineContext;

    fit(ctx);
    expect(view.fitted).toBe(true);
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
