import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import type { EngineContext } from "./context";
import { FALLBACK_COLORS } from "../../lib/themeColors";
import { restoreRendererResources } from "./scene";

beforeEach(() => {
  vi.stubGlobal("window", { devicePixelRatio: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

class FakeRenderer {
  pendingRebuild = true;
  rebuilt = false;
  uploadedEdges: { edges: Uint32Array; count: number } | null = null;
  uploadedPositions: Float32Array | null = null;
  uploadedColorCount = 0;
  uploadedFlags: Float32Array | null = null;
  uploadedEdgeFolders: Float32Array | null = null;
  uploadedEdgeDuplicates: Float32Array | null = null;
  uploadedHoverFade: number | null = null;
  uploadedHoverSpotlight: Uint32Array | null = null;
  uploadedNodeSpotlight: { hoverIndex: number; neighbors: readonly number[] | Uint32Array | null } | null = null;
  resizeArgs: [number, number, number] | null = null;
  edgeColor: unknown = null;

  needsResourceRebuild(): boolean {
    return this.pendingRebuild;
  }
  rebuildResources(): void {
    this.rebuilt = true;
    this.pendingRebuild = false;
  }
  setEdgeColor(c: unknown): void {
    this.edgeColor = c;
  }
  setHoverInk(): void {}
  setHoverColors(): void {}
  setHoverFade(t: number): void {
    this.uploadedHoverFade = t;
  }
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
  setEdgeFolders(f: Float32Array): void {
    this.uploadedEdgeFolders = f;
  }
  setEdgeDuplicates(d: Float32Array): void {
    this.uploadedEdgeDuplicates = d;
  }
  setFlags(flags: Float32Array): void {
    this.uploadedFlags = flags;
  }
  setEdgeFlags(): void {}
  setHasHover(): void {}
  setHoverSpotlight(edges: Uint32Array): void {
    this.uploadedHoverSpotlight = edges;
  }
  setNodeSpotlight(
    hoverIndex: number,
    neighbors: readonly number[] | Uint32Array | null,
  ): void {
    this.uploadedNodeSpotlight = { hoverIndex, neighbors };
  }
  setPositions(positions: Float32Array): void {
    this.uploadedPositions = positions;
  }
}

function makeContext() {
  const renderer = new FakeRenderer();
  const positions = new Float32Array([1, 2, 3, 4]);
  const edgeFolders = new Float32Array([1]);
  const edgeDuplicates = new Float32Array([0]);
  const ctx = {
    glRef: { current: { clientWidth: 640, clientHeight: 480 } },
    labelRef: { current: null },
    rendererRef: { current: renderer },
    frameRef: { current: { positions, nodeCount: 2, alpha: 0 } },
    activeMapRef: { current: [0, 1] },
    activeEdgesRef: { current: new Uint32Array([0, 1]) },
    edgeFoldersRef: { current: edgeFolders },
    edgeDuplicatesRef: { current: edgeDuplicates },
    sizesRef: { current: new Float32Array([8, 9]) },
    flagsRef: { current: new Float32Array([0, 0]) },
    flagsDirtyRef: { current: true },
    edgeFlagsRef: { current: new Float32Array([0]) },
    edgeFlagsDirtyRef: { current: true },
    activeAdjRef: { current: [[1], [0]] },
    activeEdgeAdjRef: { current: [[0], [0]] },
    hoverRef: { current: -1 },
    hoverFadeRef: { current: 0.4 },
    isFolderRef: { current: [false, false] },
    isTagRef: { current: [false, false] },
    isUnresolvedRef: { current: [false, false] },
    attachRef: { current: [false, false] },
    colorGroupIndicesRef: { current: new Uint8Array([255, 255]) },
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
  return { ctx, renderer, positions, edgeFolders, edgeDuplicates };
}

describe("restoreRendererResources", () => {
  it("rebuilds resources in place and re-uploads held CPU buffers", () => {
    const { ctx, renderer, positions, edgeFolders, edgeDuplicates } = makeContext();

    expect(restoreRendererResources(ctx)).toBe(true);
    expect(renderer.rebuilt).toBe(true);
    expect(renderer.pendingRebuild).toBe(false);
    expect(renderer.resizeArgs).toEqual([640, 480, 1]);
    expect(renderer.edgeColor).toEqual([0.1, 0.2, 0.3]);
    expect(renderer.uploadedHoverFade).toBe(0.4);
    expect(renderer.uploadedColorCount).toBe(2 * 3);
    expect(renderer.uploadedEdges?.count).toBe(1);
    expect(renderer.uploadedEdgeFolders).toBe(edgeFolders);
    expect(renderer.uploadedEdgeDuplicates).toBe(edgeDuplicates);
    expect(renderer.uploadedPositions).toBe(positions);
    expect(renderer.uploadedFlags).toEqual(new Float32Array([0, 0]));
    expect(renderer.uploadedHoverSpotlight).toEqual(new Uint32Array(0));
    expect(renderer.uploadedNodeSpotlight).toEqual({
      hoverIndex: -1,
      neighbors: null,
    });
    expect(ctx.flagsDirtyRef.current).toBe(false);
    expect(ctx.edgeFlagsDirtyRef.current).toBe(false);
    expect(ctx.lastArrowFrameRef.current).toBeNull();
    expect(ctx.dirtyRef.current).toBe(true);
  });

  it("restores active hover and node spotlights on context recovery", () => {
    const { ctx, renderer } = makeContext();
    ctx.hoverRef.current = 1;

    expect(restoreRendererResources(ctx)).toBe(true);
    expect(renderer.uploadedHoverSpotlight).toEqual(new Uint32Array([0, 1]));
    expect(renderer.uploadedNodeSpotlight).toEqual({
      hoverIndex: 1,
      neighbors: [0],
    });
  });

  it("is a no-op when no restore is pending", () => {
    const { ctx, renderer } = makeContext();
    renderer.pendingRebuild = false;

    expect(restoreRendererResources(ctx)).toBe(false);
    expect(renderer.rebuilt).toBe(false);
  });
});
