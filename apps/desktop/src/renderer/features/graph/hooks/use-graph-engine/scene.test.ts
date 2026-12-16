import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineContext } from "./context";
import { FALLBACK_COLORS } from "../../lib/themeColors";
import { restoreRendererResources } from "./scene";

beforeEach(() => {
  // Node-env suite: restore reads window.devicePixelRatio for the resize.
  vi.stubGlobal("window", { devicePixelRatio: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stateful fake renderer: restore outcomes are observable fields, not calls. */
class FakeRenderer {
  pendingRebuild = true;
  rebuilt = false;
  simSource: unknown = null;
  uploadedEdges: { edges: Uint32Array; count: number } | null = null;
  uploadedPositions: Float32Array | null = null;
  uploadedColorCount = 0;
  uploadedFlags: Float32Array | null = null;
  resizeArgs: [number, number, number] | null = null;
  edgeColor: unknown = null;

  needsResourceRebuild(): boolean {
    return this.pendingRebuild;
  }
  rebuildResources(): void {
    this.rebuilt = true;
    this.pendingRebuild = false;
  }
  createSim(): FakeSim {
    return new FakeSim();
  }
  setSimSource(sim: unknown): void {
    this.simSource = sim;
  }
  setEdgeColor(c: unknown): void {
    this.edgeColor = c;
  }
  setHoverInk(): void {}
  setHoverColors(): void {}
  resize(w: number, h: number, dpr: number): void {
    this.resizeArgs = [w, h, dpr];
  }
  setSizes(): void {}
  setNodeSizeMult(): void {}
  setLineSizeMult(): void {}
  setColors(colors: Float32Array): void {
    this.uploadedColorCount = colors.length;
  }
  setNodeAlphas(): void {}
  setEdgeReveal(): void {}
  setEdges(edges: Uint32Array, count: number): void {
    this.uploadedEdges = { edges, count };
  }
  setEdgeFolders(): void {}
  setFlags(flags: Float32Array): void {
    this.uploadedFlags = flags;
  }
  setEdgeFlags(): void {}
  setHasHover(): void {}
  setPositions(positions: Float32Array): void {
    this.uploadedPositions = positions;
  }
}

class FakeSim {
  settled = false;
  disposed = false;
  builtWith: unknown[] | null = null;
  build(...args: unknown[]): void {
    this.builtWith = args;
  }
  dispose(): void {
    this.disposed = true;
  }
}

function makeContext() {
  const renderer = new FakeRenderer();
  const oldSim = new FakeSim();
  oldSim.settled = true;
  const positions = new Float32Array([1, 2, 3, 4]);
  const ctx = {
    glRef: { current: { clientWidth: 640, clientHeight: 480 } },
    labelRef: { current: null },
    rendererRef: { current: renderer },
    simRef: { current: oldSim },
    frameRef: { current: { positions, nodeCount: 2, alpha: 0 } },
    activeMapRef: { current: [0, 1] },
    activeEdgesRef: { current: new Uint32Array([0, 1]) },
    sizesRef: { current: new Float32Array([8, 9]) },
    flagsRef: { current: new Float32Array([0, 0]) },
    flagsDirtyRef: { current: true },
    edgeFlagsRef: { current: new Float32Array([0]) },
    edgeFlagsDirtyRef: { current: true },
    hoverRef: { current: -1 },
    isFolderRef: { current: [false, false] },
    isTagRef: { current: [false, false] },
    isUnresolvedRef: { current: [false, false] },
    attachRef: { current: [false, false] },
    tagsRef: { current: [[], []] },
    pathsRef: { current: ["a.md", "b.md"] },
    controls: { current: { activeNotePath: null } },
    themeColorsRef: {
      current: { ...FALLBACK_COLORS, edge: [0.1, 0.2, 0.3] },
    },
    nodeAlphaBaseRef: { current: new Float32Array(0) },
    nodeAlphaScratchRef: { current: new Float32Array(0) },
    edgeRevealScratchRef: { current: new Float32Array(0) },
    timelapseRevealRef: { current: null },
    lastArrowFrameRef: { current: { positions, nodeCount: 2, alpha: 0 } },
    dirtyRef: { current: false },
  } as unknown as EngineContext;
  return { ctx, renderer, oldSim, positions };
}

describe("restoreRendererResources", () => {
  it("rebuilds resources in place and reseeds the sim from the last frame", () => {
    const { ctx, renderer, oldSim, positions } = makeContext();

    expect(restoreRendererResources(ctx)).toBe(true);
    expect(renderer.rebuilt).toBe(true);
    expect(renderer.pendingRebuild).toBe(false);
    expect(oldSim.disposed).toBe(true);
    expect(renderer.resizeArgs).toEqual([640, 480, 1]);
    expect(renderer.edgeColor).toEqual([0.1, 0.2, 0.3]);

    const sim = ctx.simRef.current as unknown as FakeSim;
    expect(sim).not.toBe(oldSim);
    // Settled sim restored settled from the exact last-frame positions.
    expect(sim.builtWith).toEqual([
      2,
      new Uint32Array([0, 1]),
      positions,
      true,
    ]);
    expect(renderer.simSource).toBe(sim);

    // Scene buffers re-uploaded onto the fresh GL objects.
    expect(renderer.uploadedColorCount).toBe(2 * 3);
    expect(renderer.uploadedEdges?.count).toBe(1);
    expect(renderer.uploadedPositions).toBe(positions);
    expect(renderer.uploadedFlags).toEqual(new Float32Array([0, 0]));
    expect(ctx.flagsDirtyRef.current).toBe(false);
    expect(ctx.edgeFlagsDirtyRef.current).toBe(false);
    expect(ctx.lastArrowFrameRef.current).toBeNull();
    expect(ctx.dirtyRef.current).toBe(true);
  });

  it("is a no-op when no restore is pending", () => {
    const { ctx, renderer, oldSim } = makeContext();
    renderer.pendingRebuild = false;

    expect(restoreRendererResources(ctx)).toBe(false);
    expect(renderer.rebuilt).toBe(false);
    expect(oldSim.disposed).toBe(false);
  });
});
