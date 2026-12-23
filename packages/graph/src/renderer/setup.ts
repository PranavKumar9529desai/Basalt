// Shader program linking and uniform-location lookup for the note-link graph
// renderer. Locations are per-program, so each program has its own set.
// Split out of renderer.ts per the 200-line module budget.
//
// The edge program probes the GPU texelFetch path first (positions texture
// endpoint fetch — removes the per-frame CPU gather/upload); if the driver's
// GLSL compiler rejects it, we silently fall back to the CPU-gather program.
// One probe compile at init; the decision is baked for the context lifetime.

import {
  VERT_SCENE,
  VERT_SCENE_TEX,
  FRAG_NODE,
  VERT_EDGE,
  VERT_EDGE_TEX,
  FRAG_EDGE,
  VERT_ARROW,
  VERT_ARROW_TEX,
  FRAG_ARROW,
} from "../shaders";
import { link } from "../programs";

export interface SceneUniforms {
  res: WebGLUniformLocation | null;
  scale: WebGLUniformLocation | null;
  offset: WebGLUniformLocation | null;
  dpr: WebGLUniformLocation | null;
  hoverFade: WebGLUniformLocation | null;
  pass: WebGLUniformLocation | null;
  accent: WebGLUniformLocation | null;
  ring: WebGLUniformLocation | null;
  nodeSizeMult: WebGLUniformLocation | null;
  overviewDensity: WebGLUniformLocation | null;
  positions: WebGLUniformLocation | null;
  positionsW: WebGLUniformLocation | null;
}

function lookupSceneUniforms(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
): SceneUniforms {
  return {
    res: gl.getUniformLocation(prog, "uResolution"),
    scale: gl.getUniformLocation(prog, "uScale"),
    offset: gl.getUniformLocation(prog, "uOffset"),
    dpr: gl.getUniformLocation(prog, "uDpr"),
    hoverFade: gl.getUniformLocation(prog, "uHoverFade"),
    pass: gl.getUniformLocation(prog, "uPass"),
    accent: gl.getUniformLocation(prog, "uAccent"),
    ring: gl.getUniformLocation(prog, "uRing"),
    nodeSizeMult: gl.getUniformLocation(prog, "uNodeSizeMult"),
    overviewDensity: gl.getUniformLocation(prog, "uOverviewDensity"),
    positions: gl.getUniformLocation(prog, "uPositions"),
    positionsW: gl.getUniformLocation(prog, "uPositionsW"),
  };
}

export class ProgramSet {
  readonly progScene: WebGLProgram;
  readonly progSceneSpot: WebGLProgram;
  readonly progEdge: WebGLProgram;
  readonly progArrows: WebGLProgram;

  // True when the texelFetch edge program compiled (VERT_EDGE_TEX); false on
  // fallback to the CPU-gather program. The flag is read by BufferSet (VAO
  // attribute width + upload path) and FrameRenderer (texture binding).
  readonly edgeTexelFetch: boolean;
  readonly sceneTexelFetch: boolean;
  readonly arrowTexelFetch: boolean;
  // Uniform locations (locations are per-program, so each program has its own set).
  readonly uSceneRes: WebGLUniformLocation | null;
  readonly uSceneScale: WebGLUniformLocation | null;
  readonly uSceneOffset: WebGLUniformLocation | null;
  readonly uSceneDpr: WebGLUniformLocation | null;
  readonly uSceneHoverFade: WebGLUniformLocation | null;
  readonly uScenePass: WebGLUniformLocation | null;
  readonly uSceneAccent: WebGLUniformLocation | null;
  readonly uSceneRing: WebGLUniformLocation | null;
  readonly uSceneNodeSizeMult: WebGLUniformLocation | null;
  readonly uSceneOverviewDensity: WebGLUniformLocation | null;
  readonly uScenePositions: WebGLUniformLocation | null;
  readonly uScenePositionsW: WebGLUniformLocation | null;
  readonly spotSceneUniforms: SceneUniforms;

  readonly uEdgeRes: WebGLUniformLocation | null;
  readonly uEdgeScale: WebGLUniformLocation | null;
  readonly uEdgeOffset: WebGLUniformLocation | null;
  readonly uEdgeDpr: WebGLUniformLocation | null;
  readonly uEdgeColor: WebGLUniformLocation | null;
  readonly uEdgeHoverFade: WebGLUniformLocation | null;
  readonly uEdgeRestAlpha: WebGLUniformLocation | null;
  readonly uEdgeTransitingAlpha: WebGLUniformLocation | null;
  readonly uEdgePass: WebGLUniformLocation | null;
  readonly uEdgeAccent: WebGLUniformLocation | null;
  readonly uEdgeHoverInk: WebGLUniformLocation | null;
  readonly uEdgeLineSizeMult: WebGLUniformLocation | null;
  readonly uEdgePositions: WebGLUniformLocation | null;
  readonly uEdgePositionsW: WebGLUniformLocation | null;

  readonly uArrowRes: WebGLUniformLocation | null;
  readonly uArrowScale: WebGLUniformLocation | null;
  readonly uArrowOffset: WebGLUniformLocation | null;
  readonly uArrowDpr: WebGLUniformLocation | null;
  readonly uArrowNodeSizeMult: WebGLUniformLocation | null;
  readonly uArrowPositions: WebGLUniformLocation | null;
  readonly uArrowPositionsW: WebGLUniformLocation | null;
  readonly uArrowPass: WebGLUniformLocation | null;
  readonly uArrowBaseAlpha: WebGLUniformLocation | null;
  readonly uArrowHoverFade: WebGLUniformLocation | null;
  readonly uArrowHoverInk: WebGLUniformLocation | null;
  readonly uArrowEdgeColor: WebGLUniformLocation | null;
  readonly uArrowEdgeAccent: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    let progScene: WebGLProgram;
    let sceneTexelFetch = true;
    try {
      progScene = link(gl, VERT_SCENE_TEX, FRAG_NODE);
    } catch (err) {
      console.warn(
        "GraphRenderer: texelFetch scene shader rejected — falling back to CPU positions.",
        err,
      );
      progScene = link(gl, VERT_SCENE, FRAG_NODE);
      sceneTexelFetch = false;
    }
    this.progScene = progScene;
    this.sceneTexelFetch = sceneTexelFetch;
    this.progSceneSpot = sceneTexelFetch
      ? link(gl, VERT_SCENE, FRAG_NODE)
      : progScene;

    // Probe texelFetch first; the existing link() diagnostics print the full
    // shader source on failure. Fallback is the previous CPU-gather program.
    let progEdge: WebGLProgram;
    let edgeTexelFetch = true;
    try {
      progEdge = link(gl, VERT_EDGE_TEX, FRAG_EDGE);
    } catch (err) {
      console.warn(
        "GraphRenderer: texelFetch edge shader rejected by this GL driver — falling back to CPU endpoint gather.",
        err,
      );
      progEdge = link(gl, VERT_EDGE, FRAG_EDGE);
      edgeTexelFetch = false;
    }
    this.progEdge = progEdge;
    this.edgeTexelFetch = edgeTexelFetch;

    let progArrows: WebGLProgram;
    let arrowTexelFetch = true;
    try {
      progArrows = link(gl, VERT_ARROW_TEX, FRAG_ARROW);
    } catch (err) {
      console.warn(
        "GraphRenderer: texelFetch arrow shader rejected — falling back to CPU arrows.",
        err,
      );
      progArrows = link(gl, VERT_ARROW, FRAG_ARROW);
      arrowTexelFetch = false;
    }
    this.progArrows = progArrows;
    this.arrowTexelFetch = arrowTexelFetch;

    const sceneUniforms = lookupSceneUniforms(gl, this.progScene);
    this.uSceneRes = sceneUniforms.res;
    this.uSceneScale = sceneUniforms.scale;
    this.uSceneOffset = sceneUniforms.offset;
    this.uSceneDpr = sceneUniforms.dpr;
    this.uSceneHoverFade = sceneUniforms.hoverFade;
    this.uScenePass = sceneUniforms.pass;
    this.uSceneAccent = sceneUniforms.accent;
    this.uSceneRing = sceneUniforms.ring;
    this.uScenePositions = sceneUniforms.positions;
    this.uScenePositionsW = sceneUniforms.positionsW;
    this.uSceneNodeSizeMult = sceneUniforms.nodeSizeMult;
    this.uSceneOverviewDensity = sceneUniforms.overviewDensity;
    this.spotSceneUniforms = sceneTexelFetch
      ? lookupSceneUniforms(gl, this.progSceneSpot)
      : sceneUniforms;

    this.uEdgeRes = gl.getUniformLocation(this.progEdge, "uResolution");
    this.uEdgeScale = gl.getUniformLocation(this.progEdge, "uScale");
    this.uEdgeOffset = gl.getUniformLocation(this.progEdge, "uOffset");
    this.uEdgeDpr = gl.getUniformLocation(this.progEdge, "uDpr");
    this.uEdgeColor = gl.getUniformLocation(this.progEdge, "uEdgeColor");
    this.uEdgeHoverFade = gl.getUniformLocation(this.progEdge, "uHoverFade");
    this.uEdgeRestAlpha = gl.getUniformLocation(this.progEdge, "uEdgeRestAlpha");
    this.uEdgeTransitingAlpha = gl.getUniformLocation(this.progEdge, "uTransitingAlpha");
    this.uEdgePass = gl.getUniformLocation(this.progEdge, "uPass");
    this.uEdgeAccent = gl.getUniformLocation(this.progEdge, "uEdgeAccent");
    this.uEdgeHoverInk = gl.getUniformLocation(this.progEdge, "uHoverInk");
    this.uEdgePositions = gl.getUniformLocation(this.progEdge, "uPositions");
    this.uEdgeLineSizeMult = gl.getUniformLocation(this.progEdge, "uLineSizeMult");
    this.uEdgePositionsW = gl.getUniformLocation(this.progEdge, "uPositionsW");

    this.uArrowRes = gl.getUniformLocation(this.progArrows, "uResolution");
    this.uArrowScale = gl.getUniformLocation(this.progArrows, "uScale");
    this.uArrowOffset = gl.getUniformLocation(this.progArrows, "uOffset");
    this.uArrowDpr = gl.getUniformLocation(this.progArrows, "uDpr");
    this.uArrowNodeSizeMult = gl.getUniformLocation(this.progArrows, "uNodeSizeMult");
    this.uArrowPositions = gl.getUniformLocation(this.progArrows, "uPositions");
    this.uArrowPositionsW = gl.getUniformLocation(this.progArrows, "uPositionsW");
    this.uArrowPass = gl.getUniformLocation(this.progArrows, "uPass");
    this.uArrowBaseAlpha = gl.getUniformLocation(this.progArrows, "uArrowBaseAlpha");
    this.uArrowHoverFade = gl.getUniformLocation(this.progArrows, "uHoverFade");
    this.uArrowHoverInk = gl.getUniformLocation(this.progArrows, "uHoverInk");
    this.uArrowEdgeColor = gl.getUniformLocation(this.progArrows, "uEdgeColor");
    this.uArrowEdgeAccent = gl.getUniformLocation(this.progArrows, "uEdgeAccent");
  }

  dispose(gl: WebGL2RenderingContext): void {
    gl.deleteProgram(this.progScene);
    if (this.progSceneSpot !== this.progScene) {
      gl.deleteProgram(this.progSceneSpot);
    }
    gl.deleteProgram(this.progEdge);
    gl.deleteProgram(this.progArrows);
  }
}
