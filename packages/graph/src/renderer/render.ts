// Per-frame draw (the hot path), camera/color state, and resize handling.
// Kept separate from uploads and setup so the per-frame state is contiguous.
// Split out of renderer.ts per the 200-line module budget.

import type { GraphTransform } from "./types";
import type { ContextTracker } from "./context";
import type { ProgramSet } from "./setup";
import type { BufferSet } from "./buffers";

export class FrameRenderer {
  private readonly ctx: ContextTracker;
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly progs: ProgramSet;
  private readonly buffers: BufferSet;

  private cssW = 800;
  private cssH = 600;
  private dpr = 1;
  private showArrows = true;
  private hasHover = false;
  private view: GraphTransform = { scale: 1, ox: 0, oy: 0 };

  private edgeColor: [number, number, number] = [0.5, 0.6, 0.78];
  private hoverAccent: [number, number, number] = [0.3, 0.76, 1];
  private hoverRing: [number, number, number] = [0.9, 0.93, 0.95];

  constructor(
    ctx: ContextTracker,
    gl: WebGL2RenderingContext,
    canvas: HTMLCanvasElement,
    progs: ProgramSet,
    buffers: BufferSet,
  ) {
    this.ctx = ctx;
    this.gl = gl;
    this.canvas = canvas;
    this.progs = progs;
    this.buffers = buffers;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    if (this.ctx.lost) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setView(t: GraphTransform): void {
    this.view = t;
  }

  setHasHover(v: boolean): void {
    this.hasHover = v;
  }

  setShowArrows(v: boolean): void {
    this.showArrows = v;
  }
  setEdgeColor(c: [number, number, number]): void {
    this.edgeColor = c;
  }

  setHoverColors(
    accent: [number, number, number],
    ring: [number, number, number],
  ): void {
    this.hoverAccent = accent;
    this.hoverRing = ring;
  }

  render(): void {
    if (this.ctx.lost) return;
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.buffers.nodeCount === 0) return;

    const v = this.view;

    // Edges (instanced variable-width quads; weight drives thickness). Drawn
    // first so nodes sit on top of their connections.
    if (this.buffers.edgeCount > 0) {
      gl.useProgram(this.progs.progEdge);
      gl.uniform2f(this.progs.uEdgeRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uEdgeScale, v.scale);
      gl.uniform2f(this.progs.uEdgeOffset, v.ox, v.oy);
      gl.uniform1f(this.progs.uEdgeDpr, this.dpr);
      gl.uniform1f(this.progs.uEdgeHasHover, this.hasHover ? 1 : 0);
      gl.uniform3fv(this.progs.uEdgeColor, this.edgeColor);
      gl.uniform3fv(this.progs.uEdgeAccent, this.hoverAccent);
      gl.bindVertexArray(this.buffers.vaoEdges);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.buffers.edgeCount);
    }

    // Nodes (points) + hover highlight.
    gl.useProgram(this.progs.progScene);
    gl.uniform2f(this.progs.uSceneRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uSceneScale, v.scale);
    gl.uniform2f(this.progs.uSceneOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uSceneDpr, this.dpr);
    gl.uniform1f(this.progs.uSceneHasHover, this.hasHover ? 1 : 0);
    gl.uniform3fv(this.progs.uSceneAccent, this.hoverAccent);
    gl.uniform3fv(this.progs.uSceneRing, this.hoverRing);
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArrays(gl.POINTS, 0, this.buffers.nodeCount);

    // Directional arrowheads.
    if (this.showArrows && this.buffers.arrowVertCount > 0) {
      gl.useProgram(this.progs.progArrows);
      gl.uniform2f(this.progs.uArrowRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uArrowScale, v.scale);
      gl.uniform2f(this.progs.uArrowOffset, v.ox, v.oy);
      gl.uniform4f(
        this.progs.uArrowColor,
        0.47,
        this.hasHover ? 0.78 : 0.55,
        this.hasHover ? 1.0 : 0.67,
        this.hasHover ? 0.85 : 0.5,
      );
      gl.bindVertexArray(this.buffers.vaoArrows);
      gl.drawArrays(gl.TRIANGLES, 0, this.buffers.arrowVertCount);
    }
  }
}