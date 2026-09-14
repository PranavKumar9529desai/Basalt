// Shader program linking and uniform-location lookup for the note-link graph
// renderer. Locations are per-program, so each program has its own set.
// Split out of renderer.ts per the 200-line module budget.

import {
  VERT_SCENE,
  FRAG_POINTS,
  VERT_EDGE,
  FRAG_EDGE,
  VERT_ARROW,
  FRAG_ARROW,
} from "../shaders";
import { link } from "../programs";

export class ProgramSet {
  readonly progScene: WebGLProgram;
  readonly progEdge: WebGLProgram;
  readonly progArrows: WebGLProgram;

  // Uniform locations (locations are per-program, so each program has its own set).
  readonly uSceneRes: WebGLUniformLocation | null;
  readonly uSceneScale: WebGLUniformLocation | null;
  readonly uSceneOffset: WebGLUniformLocation | null;
  readonly uSceneDpr: WebGLUniformLocation | null;
  readonly uSceneHasHover: WebGLUniformLocation | null;
  readonly uSceneAccent: WebGLUniformLocation | null;
  readonly uSceneRing: WebGLUniformLocation | null;
  readonly uEdgeRes: WebGLUniformLocation | null;
  readonly uEdgeScale: WebGLUniformLocation | null;
  readonly uEdgeOffset: WebGLUniformLocation | null;
  readonly uEdgeDpr: WebGLUniformLocation | null;
  readonly uEdgeColor: WebGLUniformLocation | null;
  readonly uEdgeHasHover: WebGLUniformLocation | null;
  readonly uEdgeAccent: WebGLUniformLocation | null;
  readonly uArrowRes: WebGLUniformLocation | null;
  readonly uArrowScale: WebGLUniformLocation | null;
  readonly uArrowOffset: WebGLUniformLocation | null;
  readonly uArrowColor: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    this.progScene = link(gl, VERT_SCENE, FRAG_POINTS);
    // Re-link the LINE fragment variant against the same scene vertex shader;
    // attribute locations (0,1,2) are identical so the VAOs are shared.
    this.progEdge = link(gl, VERT_EDGE, FRAG_EDGE);
    this.progArrows = link(gl, VERT_ARROW, FRAG_ARROW);

    this.uSceneRes = gl.getUniformLocation(this.progScene, "uResolution");
    this.uSceneScale = gl.getUniformLocation(this.progScene, "uScale");
    this.uSceneOffset = gl.getUniformLocation(this.progScene, "uOffset");
    this.uSceneDpr = gl.getUniformLocation(this.progScene, "uDpr");
    this.uSceneHasHover = gl.getUniformLocation(this.progScene, "uHasHover");
    this.uSceneAccent = gl.getUniformLocation(this.progScene, "uAccent");
    this.uSceneRing = gl.getUniformLocation(this.progScene, "uRing");
    this.uEdgeRes = gl.getUniformLocation(this.progEdge, "uResolution");
    this.uEdgeScale = gl.getUniformLocation(this.progEdge, "uScale");
    this.uEdgeOffset = gl.getUniformLocation(this.progEdge, "uOffset");
    this.uEdgeDpr = gl.getUniformLocation(this.progEdge, "uDpr");
    this.uEdgeColor = gl.getUniformLocation(this.progEdge, "uEdgeColor");
    this.uEdgeHasHover = gl.getUniformLocation(this.progEdge, "uHasHover");
    this.uEdgeAccent = gl.getUniformLocation(this.progEdge, "uEdgeAccent");
    this.uArrowRes = gl.getUniformLocation(this.progArrows, "uResolution");
    this.uArrowScale = gl.getUniformLocation(this.progArrows, "uScale");
    this.uArrowOffset = gl.getUniformLocation(this.progArrows, "uOffset");
    this.uArrowColor = gl.getUniformLocation(this.progArrows, "uArrowColor");
  }

  dispose(gl: WebGL2RenderingContext): void {
    gl.deleteProgram(this.progScene);
    gl.deleteProgram(this.progEdge);
    gl.deleteProgram(this.progArrows);
  }
}