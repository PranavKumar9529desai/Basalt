// Timelapse lifecycle: the reveal mask installs while the animation runs and
// is torn down at completion, the way a manual stop does. The stale-mask
// regression hid count-0 orphans/tags forever after one animation.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EngineContext } from "./context";
import { startTimelapse, stopTimelapse } from "./timelapse";
import type { Mock } from "vitest";

interface RendererStub {
  setNodeAlphas: Mock<(alphas: Float32Array) => void>;
  setEdgeReveal: Mock<(reveals: Float32Array) => void>;
}

interface TimelapseFixture {
  ctx: EngineContext;
  renderer: RendererStub;
}

function makeContext(): TimelapseFixture {
  const setNodeAlphas = vi.fn<(alphas: Float32Array) => void>();
  const setEdgeReveal = vi.fn<(reveals: Float32Array) => void>();
  const renderer: RendererStub = { setNodeAlphas, setEdgeReveal };
  const ctx = {
    controls: {
      current: {
        query: "",
        local: false,
        showOrphans: true,
        showTags: true,
        showFolders: false,
        showAttach: false,
        hideUnresolved: false,
      },
    },
    pathsRef: { current: ["a.md", "b.md", "#tag"] },
    tagsRef: { current: [["tag"], [], []] },
    isTagRef: { current: [false, false, true] },
    isUnresolvedRef: { current: [false, false, false] },
    isFolderRef: { current: [false, false, false] },
    attachRef: { current: [false, false, false] },
    adjRef: { current: [[1], [0], [1]] },
    forwardAdjRef: { current: [[1], [0], []] },
    revealRef: { current: new Float64Array([100, 200, 0]) },
    rendererRef: { current: renderer },
    activeMapRef: { current: [0, 1, 2] },
    activeEdgesRef: { current: new Uint32Array([0, 1]) },
    frameRef: { current: null },
    viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: true } },
    glRef: { current: { clientWidth: 800, clientHeight: 600 } },
    timelapseRevealRef: { current: null },
    timelapseProgressRef: { current: null },
    nodeAlphaBaseRef: { current: new Float32Array([1, 1, 1]) },
    nodeAlphaScratchRef: { current: new Float32Array(0) },
    edgeRevealScratchRef: { current: new Float32Array(0) },
    timelapseTimerRef: { current: null },
    dirtyRef: { current: false },
  } as unknown as EngineContext;
  return { ctx, renderer };
}

describe("graph timelapse", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("installs the mask over nodes outside the reveal set while running", async () => {
    const { ctx, renderer } = makeContext();
    startTimelapse(ctx);
    await vi.advanceTimersByTimeAsync(100);

    const reveal = ctx.timelapseRevealRef.current;
    expect(reveal).not.toBeNull();
    // The tag node is in the active map but outside the note-driven reveal
    // set: it stays masked while the animation runs.
    const alphas = renderer.setNodeAlphas.mock.lastCall![0];
    expect(alphas[2]).toBe(0);
    expect(alphas[0]).toBeGreaterThan(0);
    expect(ctx.timelapseProgressRef.current?.running).toBe(true);
  });

  it("restores the full graph when the animation completes", async () => {
    const { ctx, renderer } = makeContext();
    startTimelapse(ctx);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(ctx.timelapseRevealRef.current).toBeNull();
    expect(ctx.timelapseProgressRef.current?.running).toBe(false);
    // The base array is uploaded by identity — the mask multiply is gone.
    expect(renderer.setNodeAlphas).toHaveBeenLastCalledWith(
      ctx.nodeAlphaBaseRef.current,
    );
    expect(Array.from(renderer.setEdgeReveal.mock.lastCall![0])).toEqual([1]);
  });

  it("stops cleanly mid-animation", () => {
    const { ctx } = makeContext();
    startTimelapse(ctx);
    stopTimelapse(ctx);

    expect(ctx.timelapseTimerRef.current).toBeNull();
    expect(ctx.timelapseRevealRef.current).toBeNull();
    expect(ctx.timelapseProgressRef.current?.running).toBe(false);
  });
});

describe("graph timelapse (radial)", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Two notes: the first sits at the viewport-centre seed (dist 0), the
   *  second 1000 world units away. maxRadius 1000 clamps the duration to 4s
   *  (0.25 px/ms), so the far note stays masked until the front reaches it. */
  function makeRadialContext() {
    const fixture = makeContext();
    fixture.ctx.pathsRef.current = ["near.md", "far.md"];
    fixture.ctx.tagsRef.current = [[], []];
    fixture.ctx.isTagRef.current = [false, false];
    // Unlinked: a linked far note would ride along as its neighbour's target
    // (targets follow their note), hiding the wavefront delay this tests.
    fixture.ctx.adjRef.current = [[], []];
    fixture.ctx.forwardAdjRef.current = [[], []];
    fixture.ctx.revealRef.current = new Float64Array([100, 200]);
    fixture.ctx.activeMapRef.current = [0, 1];
    fixture.ctx.activeEdgesRef.current = new Uint32Array([0, 1]);
    fixture.ctx.nodeAlphaBaseRef.current = new Float32Array([1, 1]);
    fixture.ctx.frameRef.current = {
      positions: new Float32Array([400, 300, 1400, 300]),
      nodeCount: 2,
      alpha: 1,
    };
    return fixture;
  }

  it("reveals the seed cluster first and holds the far node behind the front", async () => {
    const { ctx, renderer } = makeRadialContext();
    startTimelapse(ctx, "radial");
    await vi.advanceTimersByTimeAsync(200);

    const progress = ctx.timelapseProgressRef.current;
    expect(progress?.mode).toBe("radial");
    expect(progress?.maxRadius).toBe(1000);
    expect(progress?.seed).toEqual([400, 300]);
    expect(progress?.running).toBe(true);
    const alphas = renderer.setNodeAlphas.mock.lastCall![0];
    expect(alphas[0]).toBeGreaterThan(0);
    expect(alphas[1]).toBe(0);
  });

  it("sweeps the far node when the front arrives, then restores", async () => {
    const { ctx, renderer } = makeRadialContext();
    startTimelapse(ctx, "radial");
    await vi.advanceTimersByTimeAsync(6_000);

    expect(ctx.timelapseRevealRef.current).toBeNull();
    expect(ctx.timelapseProgressRef.current?.running).toBe(false);
    expect(renderer.setNodeAlphas).toHaveBeenLastCalledWith(
      ctx.nodeAlphaBaseRef.current,
    );
  });
});
