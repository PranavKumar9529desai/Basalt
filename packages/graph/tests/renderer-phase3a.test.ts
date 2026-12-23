import { describe, expect, it } from "vitest";

import * as Shaders from "../src/shaders";
import { FrameRenderer } from "../src/renderer/render";
import type { ContextTracker } from "../src/renderer/context";
import type { ProgramSet, SceneUniforms } from "../src/renderer/setup";
import { BufferSet } from "../src/renderer/buffers";

describe("Phase 3a shader invariants", () => {
  it("replaces gl.POINTS with instanced quads in scene shaders", () => {
    for (const src of [Shaders.VERT_SCENE, Shaders.VERT_SCENE_TEX]) {
      expect(src).not.toContain("gl_PointSize");
      expect(src).not.toContain("uMaxPointCss");
      expect(src).toContain("layout(location = 0) in vec2 aCorner");
      expect(src).toContain("uHoverFade");
      expect(src).toContain("uPass");
      expect(src).toContain("uOverviewDensity");
      expect(src).toContain("vImportance");
    }
    expect(Shaders.VERT_SCENE_TEX).toContain("gl_InstanceID");
    expect(Shaders.FRAG_NODE).toContain("vLocal");
    expect(Shaders.FRAG_NODE).toContain("vRadiusDev");
    expect(Shaders.FRAG_NODE).toContain("vRingDev");
    expect(Shaders.FRAG_NODE).toContain("uHoverFade");
    expect(Shaders.FRAG_NODE).toContain("uOverviewDensity");
    expect(Shaders.FRAG_NODE).toContain("vImportance");
    expect(Shaders.FRAG_NODE).not.toContain("gl_PointCoord");
  });

  it("uses analytic cross-axis AA, dedup, and uPass in edge shaders", () => {
    for (const src of [Shaders.VERT_EDGE, Shaders.VERT_EDGE_TEX]) {
      expect(src).not.toContain("uEdgeKeep");
      expect(src).toContain("aEdgeDup");
      expect(src).toContain("vCrossDev");
      expect(src).toContain("vHalfWDev");
      expect(src).toContain("uHoverFade");
      expect(src).toContain("uPass");
      expect(src).toContain("uTransitingAlpha");
      expect(src).toContain("vTransiting");
    }
    expect(Shaders.FRAG_EDGE).toContain("vCrossDev");
    expect(Shaders.FRAG_EDGE).toContain("vHalfWDev");
    expect(Shaders.FRAG_EDGE).toContain("uEdgeRestAlpha");
    expect(Shaders.FRAG_EDGE).toContain("uHoverFade");
    expect(Shaders.FRAG_EDGE).toContain("uTransitingAlpha");
    expect(Shaders.FRAG_EDGE).toContain("vTransiting");
  });

  it("removes GPU pick shaders", () => {
    expect("VERT_PICK" in Shaders).toBe(false);
    expect("VERT_PICK_TEX" in Shaders).toBe(false);
    expect("FRAG_PICK" in Shaders).toBe(false);
    expect("FRAG_POINTS" in Shaders).toBe(false);
  });

  it("supports per-edge hover flags in arrow shaders", () => {
    expect(Shaders.VERT_ARROW_TEX).toContain("layout(location = 3) in float aEdgeFlag");
    expect(Shaders.VERT_ARROW_TEX).toContain("uPass");
    expect(Shaders.FRAG_ARROW).toContain("vEdgeFlag");
    expect(Shaders.FRAG_ARROW).toContain("uHoverFade");
    expect(Shaders.FRAG_ARROW).toContain("uArrowBaseAlpha");
    expect(Shaders.FRAG_ARROW).toContain("uHoverInk");
  });
});

interface RecordedDraw {
  prog: string;
  pass: number | null;
  mode: number;
  first: number;
  count: number;
  instances: number;
}

function createMockRenderer(overrides?: Partial<BufferSet>) {
  const draws: RecordedDraw[] = [];
  let currentProg = "";
  const passByProg: Record<string, number | null> = {
    edge: null,
    scene: null,
    sceneSpot: null,
    arrow: null,
  };
  const progEdge = { id: "edge" } as unknown as WebGLProgram;
  const progScene = { id: "scene" } as unknown as WebGLProgram;
  const progSceneSpot = { id: "sceneSpot" } as unknown as WebGLProgram;
  const progArrows = { id: "arrow" } as unknown as WebGLProgram;

  const uEdgePass = { name: "edgePass" } as unknown as WebGLUniformLocation;
  const uScenePass = { name: "scenePass" } as unknown as WebGLUniformLocation;
  const uSpotScenePass = { name: "spotScenePass" } as unknown as WebGLUniformLocation;
  const uArrowPass = { name: "arrowPass" } as unknown as WebGLUniformLocation;

  const gl = {
    COLOR_BUFFER_BIT: 1,
    TRIANGLES: 4,
    TRIANGLE_STRIP: 5,
    TEXTURE0: 0,
    TEXTURE_2D: 0,
    canvas: { width: 800, height: 600 },
    clear: () => {},
    viewport: () => {},
    useProgram: (p: WebGLProgram) => {
      currentProg = (p as unknown as { id: string }).id;
    },
    uniform1f: (loc: WebGLUniformLocation | null, val: number) => {
      if (loc === uEdgePass) passByProg.edge = val;
      if (loc === uScenePass) passByProg.scene = val;
      if (loc === uSpotScenePass) passByProg.sceneSpot = val;
      if (loc === uArrowPass) passByProg.arrow = val;
    },
    uniform1i: () => {},
    uniform2f: () => {},
    uniform3fv: () => {},
    activeTexture: () => {},
    bindTexture: () => {},
    bindVertexArray: () => {},
    drawArraysInstanced: (
      mode: number,
      first: number,
      count: number,
      instances: number,
    ) => {
      draws.push({
        prog: currentProg,
        pass: passByProg[currentProg] ?? null,
        mode,
        first,
        count,
        instances,
      });
    },
    drawArrays: () => {
      throw new Error("unexpected non-instanced drawArrays");
    },
  } as unknown as WebGL2RenderingContext;

  const spotSceneUniforms = {
    res: null,
    scale: null,
    offset: null,
    dpr: null,
    hoverFade: null,
    pass: uSpotScenePass,
    accent: null,
    ring: null,
    nodeSizeMult: null,
    overviewDensity: null,
    positions: null,
    positionsW: null,
  } as unknown as SceneUniforms;

  const progs = {
    progEdge,
    progScene,
    progSceneSpot,
    progArrows,
    edgeTexelFetch: true,
    sceneTexelFetch: true,
    arrowTexelFetch: true,
    uEdgePass,
    uScenePass,
    uArrowPass,
    spotSceneUniforms,
  } as unknown as ProgramSet;

  const buffers = {
    nodeCount: 100,
    edgeCount: 250,
    uniqueEdgeCount: 250,
    spotEdgeCount: 0,
    spotNodeCount: 0,
    arrowVertCount: 0,
    positionsTex: {} as WebGLTexture,
    positionsTexW: 10,
    vaoEdges: {} as WebGLVertexArrayObject,
    vaoScene: {} as WebGLVertexArrayObject,
    vaoArrows: {} as WebGLVertexArrayObject,
    vaoSpotEdges: {} as WebGLVertexArrayObject,
    vaoSpotNodes: {} as WebGLVertexArrayObject,
    vaoSpotArrows: {} as WebGLVertexArrayObject,
    ...overrides,
  } as unknown as BufferSet;

  const ctx = { lost: false } as unknown as ContextTracker;
  const renderer = new FrameRenderer(ctx, gl, progs, buffers);
  renderer.setShowEdges(true);
  renderer.setShowArrows(true);
  renderer.setView({ scale: 0.2, ox: 0, oy: 0 });
  return { renderer, draws, gl };
}

describe("FrameRenderer 2-pass Z-lift and instanced node quads", () => {
  it("draws a single rest pass when hoverFade is 0", () => {
    const { renderer, draws, gl } = createMockRenderer();
    renderer.setHoverFade(0);
    renderer.render();

    // At scale=0.2, arrowBaseAlpha=0 and hoverFade=0 -> arrows skipped.
    expect(draws).toEqual([
      { prog: "edge", pass: -1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 250 },
      { prog: "scene", pass: -1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 100 },
    ]);
  });

  it("issues 2-pass Z-lift including overview arrows when hoverFade > 0", () => {
    const { renderer, draws, gl } = createMockRenderer();
    renderer.setHoverFade(0.8);
    renderer.render();

    expect(draws).toEqual([
      // Dimmed background
      { prog: "edge", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 250 },
      { prog: "scene", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 100 },
      { prog: "arrow", pass: 0, mode: gl.TRIANGLES, first: 0, count: 3, instances: 250 },
      // Spotlight foreground strictly on top
      { prog: "edge", pass: 1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 250 },
      { prog: "arrow", pass: 1, mode: gl.TRIANGLES, first: 0, count: 3, instances: 250 },
      { prog: "scene", pass: 1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 100 },
      { prog: "scene", pass: 2, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 100 },
    ]);
  });

  it("uses dedicated hover spotlight buffer count in Pass 2 when spotEdgeCount > 0", () => {
    const { renderer, draws, gl } = createMockRenderer({
      nodeCount: 25_000,
      edgeCount: 180_000,
      uniqueEdgeCount: 120_000,
      spotEdgeCount: 2,
    });
    renderer.setHoverFade(0.9);
    renderer.setInteracting(true);
    renderer.render();

    expect(draws).toEqual([
      // Dimmed background capped to interacting overview prefix (6,000)
      { prog: "edge", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 6_000 },
      { prog: "scene", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 25_000 },
      { prog: "arrow", pass: 0, mode: gl.TRIANGLES, first: 0, count: 3, instances: 6_000 },
      // Spotlight foreground draws ONLY the 2 incident edges & arrows
      { prog: "edge", pass: 1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 2 },
      { prog: "arrow", pass: 1, mode: gl.TRIANGLES, first: 0, count: 3, instances: 2 },
      { prog: "scene", pass: 1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 25_000 },
      { prog: "scene", pass: 2, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 25_000 },
    ]);
  });

  it("uses a single spotlight node draw when spotNodeCount > 0", () => {
    const { renderer, draws, gl } = createMockRenderer({
      nodeCount: 25_000,
      edgeCount: 180_000,
      uniqueEdgeCount: 120_000,
      spotEdgeCount: 4,
      spotNodeCount: 5,
    });
    renderer.setHoverFade(0.9);
    renderer.setInteracting(true);
    renderer.render();

    expect(draws).toEqual([
      { prog: "edge", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 6_000 },
      { prog: "scene", pass: 0, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 25_000 },
      { prog: "arrow", pass: 0, mode: gl.TRIANGLES, first: 0, count: 3, instances: 6_000 },
      { prog: "edge", pass: 1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 4 },
      { prog: "arrow", pass: 1, mode: gl.TRIANGLES, first: 0, count: 3, instances: 4 },
      // Single draw with uPass=-1 replaces two 25k-node sweeps
      { prog: "sceneSpot", pass: -1, mode: gl.TRIANGLE_STRIP, first: 0, count: 4, instances: 5 },
    ]);
  });
});

function createMockGl() {
  let nextBufId = 1;
  let boundBuf: { id: number } | null = null;
  const bufferDataCalls: Array<{ bufId: number; data: unknown }> = [];
  const bufferSubDataCalls: Array<{ bufId: number; data: Float32Array }> = [];
  let texSubImageCalls = 0;

  const gl = {
    ARRAY_BUFFER: 1,
    STATIC_DRAW: 2,
    DYNAMIC_DRAW: 3,
    FLOAT: 4,
    TEXTURE_2D: 5,
    TEXTURE_MIN_FILTER: 6,
    TEXTURE_MAG_FILTER: 7,
    TEXTURE_WRAP_S: 8,
    TEXTURE_WRAP_T: 9,
    NEAREST: 10,
    CLAMP_TO_EDGE: 11,
    RG32F: 12,
    RG: 13,
    createBuffer: () => ({ id: nextBufId++ }),
    deleteBuffer: () => {},
    createTexture: () => ({ tex: true }),
    deleteTexture: () => {},
    createVertexArray: () => ({ vao: true }),
    deleteVertexArray: () => {},
    bindVertexArray: () => {},
    bindBuffer: (_target: number, buf: { id: number } | null) => {
      boundBuf = buf;
    },
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    texSubImage2D: () => {
      texSubImageCalls++;
    },
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    vertexAttribDivisor: () => {},
    bufferData: (_target: number, data: unknown) => {
      if (boundBuf) {
        bufferDataCalls.push({
          bufId: boundBuf.id,
          data: data instanceof Float32Array ? new Float32Array(data) : data,
        });
      }
    },
    bufferSubData: (_target: number, _offset: number, data: Float32Array) => {
      if (boundBuf) {
        bufferSubDataCalls.push({
          bufId: boundBuf.id,
          data: new Float32Array(data),
        });
      }
    },
  } as unknown as WebGL2RenderingContext;

  return {
    gl,
    bufferDataCalls,
    bufferSubDataCalls,
    getTexSubImageCalls: () => texSubImageCalls,
  };
}

describe("BufferSet Phase 3a optimizations", () => {
  it("uploads a 4-vertex TRIANGLE_STRIP quad for edgeCornerBuf", () => {
    const { gl, bufferDataCalls } = createMockGl();
    const buffers = new BufferSet(gl, true, true, true);
    const edgeCornerId = (buffers.edgeCornerBuf as unknown as { id: number }).id;
    const call = bufferDataCalls.find((c) => c.bufId === edgeCornerId);
    expect(call).toBeDefined();
    expect(Array.from(call!.data as Float32Array)).toEqual([
      -1, -1, 1, -1, -1, 1, 1, 1,
    ]);
  });

  it("skips posBuf upload when sceneTexelFetch is true and still refreshes positionsTex", () => {
    const { gl, bufferSubDataCalls, getTexSubImageCalls } = createMockGl();
    const buffers = new BufferSet(gl, true, true, true);
    const posBufId = (buffers.posBuf as unknown as { id: number }).id;

    buffers.setPositions(new Float32Array([1, 2, 3, 4, 5, 6]));

    expect(bufferSubDataCalls.filter((c) => c.bufId === posBufId)).toHaveLength(0);
    expect(getTexSubImageCalls()).toBe(1);
  });

  it("uploads posBuf when sceneTexelFetch is false", () => {
    const { gl, bufferSubDataCalls } = createMockGl();
    const buffers = new BufferSet(gl, false, false, false);
    const posBufId = (buffers.posBuf as unknown as { id: number }).id;

    buffers.setPositions(new Float32Array([1, 2, 3, 4]));

    expect(bufferSubDataCalls.filter((c) => c.bufId === posBufId)).toHaveLength(1);
  });

  it("packs neighbors first (flag=2) and hovered node last (flag=1) in setNodeSpotlight", () => {
    const { gl, bufferSubDataCalls } = createMockGl();
    const buffers = new BufferSet(gl, true, true, true);
    const spotPosId = (buffers.spotNodePosBuf as unknown as { id: number }).id;
    const spotFlagId = (buffers.spotNodeFlagBuf as unknown as { id: number }).id;

    buffers.setPositions(new Float32Array([10, 20, 30, 40, 50, 60]));
    buffers.setColors(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    buffers.setSizes(new Float32Array([8, 10, 12]));
    buffers.setNodeAlphas(new Float32Array([1, 0.5, 1]));

    buffers.setNodeSpotlight(1, [0, 1, 2, 99, -1]);
    expect(buffers.spotNodeCount).toBe(3);

    const lastFlag = bufferSubDataCalls.filter((c) => c.bufId === spotFlagId).at(-1)!;
    expect(Array.from(lastFlag.data)).toEqual([2, 2, 1]);

    const lastPos = bufferSubDataCalls.filter((c) => c.bufId === spotPosId).at(-1)!;
    expect(Array.from(lastPos.data)).toEqual([10, 20, 50, 60, 30, 40]);

    // Subsequent setPositions updates only the spotlight buffer for active indices.
    bufferSubDataCalls.length = 0;
    buffers.setPositions(new Float32Array([11, 22, 33, 44, 55, 66]));
    const updatedPos = bufferSubDataCalls.filter((c) => c.bufId === spotPosId);
    expect(updatedPos).toHaveLength(1);
    expect(Array.from(updatedPos[0].data)).toEqual([11, 22, 55, 66, 33, 44]);

    // Clearing spotlight resets count to 0.
    buffers.setNodeSpotlight(-1, null);
    expect(buffers.spotNodeCount).toBe(0);
  });
});
