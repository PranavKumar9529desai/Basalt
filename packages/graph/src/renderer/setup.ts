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
  FRAG_POINTS,
  VERT_EDGE,
  VERT_EDGE_TEX,
  FRAG_EDGE,
  VERT_ARROW,
  VERT_ARROW_TEX,
  FRAG_ARROW,
  VERT_PICK,
  VERT_PICK_TEX,
  FRAG_PICK,
} from "../shaders";
import { link } from "../programs";

export class ProgramSet {
  readonly progScene: WebGLProgram;
  readonly progEdge: WebGLProgram;
  readonly progArrows: WebGLProgram;
  readonly progPick: WebGLProgram;

  // True when the texelFetch edge program compiled (VERT_EDGE_TEX); false on
  // fallback to the CPU-gather program. The flag is read by BufferSet (VAO
  // attribute width + upload path) and FrameRenderer (texture binding).
  readonly edgeTexelFetch: boolean;
  readonly sceneTexelFetch: boolean;
  readonly pickTexelFetch: boolean;
  readonly arrowTexelFetch: boolean;
  // Uniform locations (locations are per-program, so each program has its own set).
  readonly uSceneRes: WebGLUniformLocation | null;
  readonly uSceneScale: WebGLUniformLocation | null;
  readonly uSceneOffset: WebGLUniformLocation | null;
  readonly uSceneDpr: WebGLUniformLocation | null;
  readonly uSceneHasHover: WebGLUniformLocation | null;
  readonly uSceneAccent: WebGLUniformLocation | null;
  readonly uSceneRing: WebGLUniformLocation | null;
  readonly uSceneNodeSizeMult: WebGLUniformLocation | null;
  readonly uSceneMaxPoint: WebGLUniformLocation | null;
  /** Driver's maximum aliased point size in device px. */
  readonly maxPointSize: number;
  readonly uEdgeRes: WebGLUniformLocation | null;
  readonly uEdgeScale: WebGLUniformLocation | null;
  readonly uEdgeOffset: WebGLUniformLocation | null;
  readonly uEdgeDpr: WebGLUniformLocation | null;
  readonly uEdgeColor: WebGLUniformLocation | null;
  readonly uEdgeHasHover: WebGLUniformLocation | null;
  readonly uEdgeAccent: WebGLUniformLocation | null;
  readonly uEdgeHoverInk: WebGLUniformLocation | null;
  readonly uEdgeLineSizeMult: WebGLUniformLocation | null;
  readonly uEdgeKeep: WebGLUniformLocation | null;
  readonly uEdgePositions: WebGLUniformLocation | null;
  readonly uEdgePositionsW: WebGLUniformLocation | null;
  readonly uPickRes: WebGLUniformLocation | null;
  readonly uPickScale: WebGLUniformLocation | null;
  readonly uPickOffset: WebGLUniformLocation | null;
  readonly uPickDpr: WebGLUniformLocation | null;
  readonly uPickNodeSizeMult: WebGLUniformLocation | null;
  readonly uPickMaxPoint: WebGLUniformLocation | null;
  readonly uScenePositions: WebGLUniformLocation | null;
  readonly uScenePositionsW: WebGLUniformLocation | null;
  readonly uPickPositions: WebGLUniformLocation | null;
  readonly uPickPositionsW: WebGLUniformLocation | null;
  readonly uArrowRes: WebGLUniformLocation | null;
  readonly uArrowScale: WebGLUniformLocation | null;
  readonly uArrowOffset: WebGLUniformLocation | null;
  readonly uArrowDpr: WebGLUniformLocation | null;
  readonly uArrowNodeSizeMult: WebGLUniformLocation | null;
  readonly uArrowPositions: WebGLUniformLocation | null;
  readonly uArrowPositionsW: WebGLUniformLocation | null;
  readonly uArrowColor: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    let progScene: WebGLProgram;
    let sceneTexelFetch = true;
    try {
      progScene = link(gl, VERT_SCENE_TEX, FRAG_POINTS);
    } catch (err) {
      console.warn(
        "GraphRenderer: texelFetch scene shader rejected — falling back to CPU positions.",
        err,
      );
      progScene = link(gl, VERT_SCENE, FRAG_POINTS);
      sceneTexelFetch = false;
    }
    this.progScene = progScene;
    this.sceneTexelFetch = sceneTexelFetch;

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
    let progPick: WebGLProgram;
    let pickTexelFetch = true;
    try {
      progPick = link(gl, VERT_PICK_TEX, FRAG_PICK);
    } catch (err) {
      console.warn(
        "GraphRenderer: texelFetch pick shader rejected — falling back to CPU positions.",
        err,
      );
      progPick = link(gl, VERT_PICK, FRAG_PICK);
      pickTexelFetch = false;
    }
    this.progPick = progPick;
    this.pickTexelFetch = pickTexelFetch;

    this.uSceneRes = gl.getUniformLocation(this.progScene, "uResolution");
    this.uSceneScale = gl.getUniformLocation(this.progScene, "uScale");
    this.uSceneOffset = gl.getUniformLocation(this.progScene, "uOffset");
    this.uSceneDpr = gl.getUniformLocation(this.progScene, "uDpr");
    this.uSceneHasHover = gl.getUniformLocation(this.progScene, "uHasHover");
    this.uSceneAccent = gl.getUniformLocation(this.progScene, "uAccent");
    this.uSceneRing = gl.getUniformLocation(this.progScene, "uRing");
    this.uScenePositions = gl.getUniformLocation(this.progScene, "uPositions");
    this.uScenePositionsW = gl.getUniformLocation(this.progScene, "uPositionsW");
    this.uSceneNodeSizeMult = gl.getUniformLocation(this.progScene, "uNodeSizeMult");
    this.uSceneMaxPoint = gl.getUniformLocation(this.progScene, "uMaxPointCss");
    this.uEdgeRes = gl.getUniformLocation(this.progEdge, "uResolution");
    this.uEdgeScale = gl.getUniformLocation(this.progEdge, "uScale");
    this.uEdgeOffset = gl.getUniformLocation(this.progEdge, "uOffset");
    this.uEdgeDpr = gl.getUniformLocation(this.progEdge, "uDpr");
    this.uEdgeColor = gl.getUniformLocation(this.progEdge, "uEdgeColor");
    this.uEdgeHasHover = gl.getUniformLocation(this.progEdge, "uHasHover");
    this.uEdgeAccent = gl.getUniformLocation(this.progEdge, "uEdgeAccent");
    this.uEdgeHoverInk = gl.getUniformLocation(this.progEdge, "uHoverInk");
    // TexelFetch edge program only; null on the gather program (unused there).
    this.uEdgePositions = gl.getUniformLocation(this.progEdge, "uPositions");
    this.uEdgeLineSizeMult = gl.getUniformLocation(this.progEdge, "uLineSizeMult");
    this.uEdgeKeep = gl.getUniformLocation(this.progEdge, "uEdgeKeep");
    this.uEdgePositionsW = gl.getUniformLocation(this.progEdge, "uPositionsW");
    this.uPickRes = gl.getUniformLocation(this.progPick, "uResolution");
    this.uPickScale = gl.getUniformLocation(this.progPick, "uScale");
    this.uPickOffset = gl.getUniformLocation(this.progPick, "uOffset");
    this.uPickDpr = gl.getUniformLocation(this.progPick, "uDpr");
    this.uPickPositions = gl.getUniformLocation(this.progPick, "uPositions");
    this.uPickPositionsW = gl.getUniformLocation(this.progPick, "uPositionsW");
    this.uPickNodeSizeMult = gl.getUniformLocation(this.progPick, "uNodeSizeMult");
    this.uPickMaxPoint = gl.getUniformLocation(this.progPick, "uMaxPointCss");
    this.uArrowRes = gl.getUniformLocation(this.progArrows, "uResolution");
    this.uArrowScale = gl.getUniformLocation(this.progArrows, "uScale");
    this.uArrowOffset = gl.getUniformLocation(this.progArrows, "uOffset");
    this.uArrowColor = gl.getUniformLocation(this.progArrows, "uArrowColor");
    this.uArrowDpr = gl.getUniformLocation(this.progArrows, "uDpr");
    this.uArrowNodeSizeMult = gl.getUniformLocation(this.progArrows, "uNodeSizeMult");
    this.uArrowPositions = gl.getUniformLocation(this.progArrows, "uPositions");
    this.uArrowPositionsW = gl.getUniformLocation(this.progArrows, "uPositionsW");
    const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as
      | Float32Array
      | null;
    this.maxPointSize =
      pointRange && pointRange.length > 1 ? Number(pointRange[1]) : 255;
  }

  dispose(gl: WebGL2RenderingContext): void {
    gl.deleteProgram(this.progScene);
    gl.deleteProgram(this.progEdge);
    gl.deleteProgram(this.progArrows);
    gl.deleteProgram(this.progPick);
  }
}
