// WebGL2 renderer for the note-link graph.
//
// Framework-agnostic: given a canvas + typed-array scene buffers it draws
// nodes (gl.POINTS), edges (instanced gl.TRIANGLES quads) and directional arrowheads (gl.TRIANGLES)
// and is expected to sustain >=60fps at >=25k nodes. No React, no Tauri, no
// business state — it renders purely from position buffers (the packages/
// litmus). The simulation positions are uploaded every frame; colors/edges on
// rebuild; flags on hover.
//
// Coordinate convention matches the old Canvas2D proof: the camera is
// { scale, ox, oy } where screen_px = world * scale + offset, with the offset in
// CSS pixels. The clip-space transform divides by the CSS resolution, so DPR
// only affects point size (device pixels).

import { ContextTracker } from "./context";
import { ProgramSet } from "./setup";
import { BufferSet } from "./buffers";
import { FrameRenderer } from "./render";
import type { GraphTransform } from "./types";

export type { GraphTransform } from "./types";

export class GraphRenderer {
  private readonly ctx: ContextTracker;
  private readonly progs: ProgramSet;
  private readonly buffers: BufferSet;
  private readonly frame: FrameRenderer;

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = new ContextTracker(canvas);
    const gl = this.ctx.gl;
    this.progs = new ProgramSet(gl);
    this.buffers = new BufferSet(gl);
    this.frame = new FrameRenderer(
      this.ctx,
      gl,
      canvas,
      this.progs,
      this.buffers,
    );
  }

  needsResourceRebuild(): boolean {
    return this.ctx.resourcesNeedRebuild;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.frame.resize(cssW, cssH, dpr);
  }

  setPositions(positions: Float32Array): void {
    if (this.ctx.lost) return;
    this.buffers.setPositions(positions);
  }

  setColors(colors: Float32Array): void {
    this.buffers.setColors(colors);
  }

  setFlags(flags: Float32Array): void {
    this.buffers.setFlags(flags);
  }
  setEdgeFlags(flags: Float32Array): void {
    this.buffers.setEdgeFlags(flags);
  }

  setSizes(sizes: Float32Array): void {
    this.buffers.setSizes(sizes);
  }

  setEdges(edges: Uint32Array, edgeCount: number): void {
    this.buffers.setEdges(edges, edgeCount);
  }

  setEdgeWeights(weights: Float32Array): void {
    this.buffers.setEdgeWeights(weights);
  }

  setArrows(arrows: Float32Array): void {
    this.buffers.setArrows(arrows);
  }

  setView(t: GraphTransform): void {
    this.frame.setView(t);
  }

  setHasHover(v: boolean): void {
    this.frame.setHasHover(v);
  }

  setShowArrows(v: boolean): void {
    this.frame.setShowArrows(v);
  }
  setEdgeColor(c: [number, number, number]): void {
    this.frame.setEdgeColor(c);
  }

  setHoverColors(
    accent: [number, number, number],
    ring: [number, number, number],
  ): void {
    this.frame.setHoverColors(accent, ring);
  }

  render(): void {
    this.frame.render();
  }

  dispose(): void {
    this.ctx.dispose();
    this.buffers.dispose();
    this.progs.dispose(this.ctx.gl);
  }
}