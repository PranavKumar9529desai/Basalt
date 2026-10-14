import { describe, expect, it } from "vitest";
import type { EngineContext } from "./context";
import { advanceCamera } from "./camera";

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
