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
