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
  FRAG_POINTS,
  VERT_EDGE,
  VERT_EDGE_TEX,
  FRAG_EDGE,
  VERT_ARROW,
  FRAG_ARROW,
  VERT_PICK,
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

  // Uniform locations (locations are per-program, so each program has its own set).
  readonly uSceneRes: WebGLUniformLocation | null;
  readonly uSceneScale: WebGLUniformLocation | null;
  readonly uSceneOffset: WebGLUniformLocation | null;
  readonly uSceneDpr: WebGLUniformLocation | null;
  readonly uSceneHasHover: WebGLUniformLocation | null;
  readonly uSceneAccent: WebGLUniformLocation | null;
  readonly uSceneRing: WebGLUniformLocation | null;
  readonly uSceneSprite: WebGLUniformLocation | null;
  readonly uEdgeRes: WebGLUniformLocation | null;
  readonly uEdgeScale: WebGLUniformLocation | null;
  readonly uEdgeOffset: WebGLUniformLocation | null;
  readonly uEdgeDpr: WebGLUniformLocation | null;
  readonly uEdgeColor: WebGLUniformLocation | null;
  readonly uEdgeHasHover: WebGLUniformLocation | null;
  readonly uEdgeAccent: WebGLUniformLocation | null;
  readonly uEdgePositions: WebGLUniformLocation | null;
  readonly uEdgePositionsW: WebGLUniformLocation | null;
  readonly uPickRes: WebGLUniformLocation | null;
  readonly uPickScale: WebGLUniformLocation | null;
  readonly uPickOffset: WebGLUniformLocation | null;
  readonly uPickDpr: WebGLUniformLocation | null;
  readonly uPickSprite: WebGLUniformLocation | null;
  readonly uArrowRes: WebGLUniformLocation | null;
  readonly uArrowScale: WebGLUniformLocation | null;
  readonly uArrowOffset: WebGLUniformLocation | null;
  readonly uArrowColor: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    this.progScene = link(gl, VERT_SCENE, FRAG_POINTS);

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

    this.progArrows = link(gl, VERT_ARROW, FRAG_ARROW);
    this.progPick = link(gl, VERT_PICK, FRAG_PICK);

    this.uSceneRes = gl.getUniformLocation(this.progScene, "uResolution");
    this.uSceneScale = gl.getUniformLocation(this.progScene, "uScale");
    this.uSceneOffset = gl.getUniformLocation(this.progScene, "uOffset");
    this.uSceneDpr = gl.getUniformLocation(this.progScene, "uDpr");
    this.uSceneHasHover = gl.getUniformLocation(this.progScene, "uHasHover");
    this.uSceneAccent = gl.getUniformLocation(this.progScene, "uAccent");
    this.uSceneRing = gl.getUniformLocation(this.progScene, "uRing");
    this.uSceneSprite = gl.getUniformLocation(this.progScene, "uSprite");
    this.uEdgeRes = gl.getUniformLocation(this.progEdge, "uResolution");
    this.uEdgeScale = gl.getUniformLocation(this.progEdge, "uScale");
    this.uEdgeOffset = gl.getUniformLocation(this.progEdge, "uOffset");
    this.uEdgeDpr = gl.getUniformLocation(this.progEdge, "uDpr");
    this.uEdgeColor = gl.getUniformLocation(this.progEdge, "uEdgeColor");
    this.uEdgeHasHover = gl.getUniformLocation(this.progEdge, "uHasHover");
    this.uEdgeAccent = gl.getUniformLocation(this.progEdge, "uEdgeAccent");
    // TexelFetch edge program only; null on the gather program (unused there).
    this.uEdgePositions = gl.getUniformLocation(this.progEdge, "uPositions");
    this.uEdgePositionsW = gl.getUniformLocation(this.progEdge, "uPositionsW");
    this.uPickRes = gl.getUniformLocation(this.progPick, "uResolution");
    this.uPickScale = gl.getUniformLocation(this.progPick, "uScale");
    this.uPickOffset = gl.getUniformLocation(this.progPick, "uOffset");
    this.uPickDpr = gl.getUniformLocation(this.progPick, "uDpr");
    this.uPickSprite = gl.getUniformLocation(this.progPick, "uSprite");
    this.uArrowRes = gl.getUniformLocation(this.progArrows, "uResolution");
    this.uArrowScale = gl.getUniformLocation(this.progArrows, "uScale");
    this.uArrowOffset = gl.getUniformLocation(this.progArrows, "uOffset");
    this.uArrowColor = gl.getUniformLocation(this.progArrows, "uArrowColor");
  }

  dispose(gl: WebGL2RenderingContext): void {
    gl.deleteProgram(this.progScene);
    gl.deleteProgram(this.progEdge);
    gl.deleteProgram(this.progArrows);
    gl.deleteProgram(this.progPick);
  }
}
