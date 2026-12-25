import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineContext } from "./context";
import { FALLBACK_COLORS } from "../../lib/themeColors";
import { shouldSyncLivePositions, startDrawLoop } from "./draw";
import { GraphSessionService } from "../../lib/graphSessionService";

const mockStep = vi.fn();

vi.mock("../../lib/graphSessionWire", () => ({
  decodeGraphSessionStep: (v: {
    positions: Float32Array;
    nodeCount: number;
    alpha: number;
    settled: boolean;
  }) => v,
}));

describe("shouldSyncLivePositions", () => {
  it("keeps live positions while labels are visible", () => {
    expect(shouldSyncLivePositions(2, 0, false, false)).toBe(true);
    expect(shouldSyncLivePositions(1, -1, false, false)).toBe(true);
  });

  it("keeps live positions during hover and node drag", () => {
    expect(shouldSyncLivePositions(0.25, 0, true, false)).toBe(true);
    expect(shouldSyncLivePositions(0.25, 0, false, true)).toBe(true);
  });

  it("avoids live readback when labels are hidden", () => {
    expect(shouldSyncLivePositions(0.5, 0, false, false)).toBe(false);
  });
});

describe("startDrawLoop pipelined stepping and lazy spatial grid", () => {
  afterEach(() => {
    mockStep.mockReset();
    vi.unstubAllGlobals();
  });

  it("marks SpatialGrid dirty on step receive and pipelines next unsettled step without waiting for rAF", async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    let markDirtyCalls = 0;
    let buildCalls = 0;
    let stepCalls = 0;

    let resolveStep1!: (v: unknown) => void;
    let resolveStep2!: (v: unknown) => void;
    mockStep
      .mockImplementationOnce(() => {
        stepCalls++;
        return new Promise((resolve) => {
          resolveStep1 = resolve;
        });
      })
      .mockImplementationOnce(() => {
        stepCalls++;
        return new Promise((resolve) => {
          resolveStep2 = resolve;
        });
      });

    const graphSessions = new GraphSessionService({
      open: async () => new Uint8Array(0),
      step: async (args) => {
        const res = (await mockStep(args)) as {
          ok: boolean;
          value: Uint8Array;
        };
        if (!res.ok) throw new Error("step failed");
        return res.value;
      },
      close: async () => true,
    });
    const sessionId = graphSessions.createSession("draw-test-leaf");

    const ctx = {
      glRef: { current: { clientWidth: 800, clientHeight: 600 } },
      labelRef: { current: { getContext: () => null } },
      rendererRef: {
        current: {
          isContextLost: () => false,
          needsResourceRebuild: () => false,
          setPositions: () => {},
          setView: () => {},
          setHoverFade: () => {},
          setFlags: () => {},
          setEdgeFlags: () => {},
          setShowArrows: () => {},
          setHasHover: () => {},
          setHoverSpotlight: () => {},
          setNodeSpotlight: () => {},
          render: () => {},
        },
      },
      frameRef: {
        current: {
          positions: new Float32Array([0, 0]),
          nodeCount: 1,
          alpha: 1,
        },
      },
      settledRef: { current: false },
      syntheticRef: { current: false },
      pendingStepRef: { current: null },
      sessionIdRef: { current: sessionId },
      leafIdRef: { current: "draw-test-leaf" },
      graphSessionsRef: { current: graphSessions },
      dragRef: { current: null },
      panRef: { current: null },
      lastWheelRef: { current: Number.NEGATIVE_INFINITY },
      spatialGridRef: {
        current: {
          count: 1,
          markDirty: () => {
            markDirtyCalls++;
          },
          build: () => {
            buildCalls++;
          },
          pick: () => -1,
        },
      },
      sizesRef: { current: new Float32Array([8]) },
      activeMapRef: { current: [0] },
      activeEdgesRef: { current: new Uint32Array(0) },
      activeAdjRef: { current: [[]] },
      pathsRef: { current: ["a.md"] },
      isTagRef: { current: [false] },
      flagsRef: { current: new Float32Array(1) },
      flagsDirtyRef: { current: false },
      edgeFlagsRef: { current: new Float32Array(0) },
      edgeFlagsDirtyRef: { current: false },
      hoverRef: { current: -1 },
      hoverFadeRef: { current: 0 },
      hoverPointerRef: { current: null },
      hoverFullRef: { current: -1 },
      hoverFetchRef: { current: 0 },
      hoverEdgeFullRef: { current: -1 },
      setHover: () => {},
      setPreview: () => {},
      viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: true } },
      cameraMotionRef: { current: null },
      controls: { current: {} },
      themeColorsRef: { current: FALLBACK_COLORS },
      timelapseRevealRef: { current: null },
      dirtyRef: { current: false },
      visibleRef: { current: true },
      visibilityListenersRef: { current: new Set() },
      openSessionRef: { current: async () => {} },
    } as unknown as EngineContext;

    const loop = startDrawLoop(ctx);
    // Run one rAF frame to kick off step 1.
    const firstRaf = rafCallbacks.shift()!;
    firstRaf(16);
    expect(stepCalls).toBe(1);

    // Resolve step 1 as unsettled; step 2 starts immediately without another rAF.
    resolveStep1({
      ok: true,
      value: {
        positions: new Float32Array([1, 2]),
        nodeCount: 1,
        alpha: 0.5,
        settled: false,
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(markDirtyCalls).toBe(1);
    expect(buildCalls).toBe(0);
    expect(stepCalls).toBe(2);
    expect(ctx.frameRef.current?.alpha).toBe(0.5);

    // Resolve step 2 as settled; no step 3 dispatched.
    resolveStep2({
      ok: true,
      value: {
        positions: new Float32Array([2, 3]),
        nodeCount: 1,
        alpha: 0,
        settled: true,
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(markDirtyCalls).toBe(2);
    expect(stepCalls).toBe(2);
    expect(ctx.settledRef.current).toBe(true);

    loop.destroy();
  });
});
