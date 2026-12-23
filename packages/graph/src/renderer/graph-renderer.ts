// WebGL2 renderer for the note-link graph.
//
// Framework-agnostic: given a canvas + typed-array scene buffers it draws
// nodes (gl.POINTS), edges (instanced gl.TRIANGLES quads) and directional
// arrowheads (cpu-built triangle fans) and is expected to sustain >=60fps at
// >=25k nodes. No React, no host runtime, no business state — it renders purely from
// position buffers (the packages/ litmus). The simulation positions are
// uploaded every frame; colors/edges on rebuild; flags on hover.
//
// Coordinate convention matches the old Canvas2D proof: the camera is
// { scale, ox, oy } where screen_px = world * scale + offset, with the offset in
// CSS pixels. The clip-space transform divides by the CSS resolution, so DPR
// only affects point size (device pixels).
//
// Hover hit-testing is GPU picking (sigma PICKING_MODE): nodes are drawn into
// an offscreen FBO with their index encoded in the fragment color, and a 1px
// readPixels under the cursor decodes the node — O(1) per query, no CPU
// spatial structure to rebuild when the camera moves.

import { ContextTracker } from "./context";
import { ProgramSet } from "./setup";
import { BufferSet } from "./buffers";
import { FrameRenderer } from "./render";
import type { GraphTransform, GraphRenderStats } from "./types";
import type { PixiGraphRenderer } from "./pixi-graph-renderer";
import { GpuTimer, type GpuPassTimings } from "./timings";

export class GraphRenderer {
  private readonly ctx: ContextTracker;
  private progs: ProgramSet;
  private buffers: BufferSet;
  private frame: FrameRenderer;
  private timer: GpuTimer | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = new ContextTracker(canvas);
    const gl = this.ctx.gl;
    this.progs = new ProgramSet(gl);
    this.buffers = new BufferSet(
      gl,
      this.progs.edgeTexelFetch,
      this.progs.arrowTexelFetch,
      this.progs.sceneTexelFetch,
    );
    this.frame = new FrameRenderer(this.ctx, gl, this.progs, this.buffers);
  }

  /**
   * Turn on per-pass GPU timing (`EXT_disjoint_timer_query_webgl2`). Dev/bench
   * only: it adds a query pair per pass per frame. Safe to call twice.
   */
  enableGpuTimings(): void {
    if (this.timer) return;
    const timer = new GpuTimer(this.ctx.gl);
    if (!timer.supported) {
      console.info("[graph] GPU timer queries unavailable; pass timings disabled");
      return;
    }
    this.timer = timer;
    this.frame.attachTimer(timer);
  }

  /** Rolling per-pass GPU milliseconds, or `null` when timing is off. */
  getGpuTimings(): GpuPassTimings | null {
    return this.timer?.result() ?? null;
  }

  needsResourceRebuild(): boolean {
    return this.ctx.resourcesNeedRebuild;
  }

  /** True while the GL context is lost (rendering/uploads are wasted work). */
  isContextLost(): boolean {
    return this.ctx.lost;
  }

  /**
   * Rebuild every GL resource on the restored context after a context loss,
   * in place — the canvas, JS-side setters, and owner state are untouched, so
   * the owning leaf does not remount. Programs, buffers/VAOs, and the frame
   * renderer are recreated fresh; the caller re-uploads its scene buffers
   * (sizes/colors/edges/flags/positions/…) and recreate any GPU sim, whose
   * textures died with the old context. No-op when no restore is pending.
   */
  rebuildResources(): void {
    if (!this.ctx.resourcesNeedRebuild) return;
    const gl = this.ctx.gl;
    this.frame.dispose();
    this.progs.dispose(gl);
    this.buffers.dispose();
    this.progs = new ProgramSet(gl);
    this.buffers = new BufferSet(
      gl,
      this.progs.edgeTexelFetch,
      this.progs.arrowTexelFetch,
      this.progs.sceneTexelFetch,
    );
    this.frame = new FrameRenderer(this.ctx, gl, this.progs, this.buffers);
    if (this.timer) this.frame.attachTimer(this.timer);
    this.ctx.clearResourcesNeedRebuild();
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.frame.resize(cssW, cssH, dpr);
  }

  setPositions(positions: Float32Array): void {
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

  setEdgeFolders(flags: Float32Array): void {
    this.buffers.setEdgeFolders(flags);
  }

  /** Per-edge timelapse alpha; 1 at rest. */
  setEdgeReveal(reveals: Float32Array): void {
    this.buffers.setEdgeReveal(reveals);
  }

  /** Per-edge duplicate reverse flag (1 = reverse of bidirectional A<->B pair). */
  setEdgeDuplicates(flags: Float32Array): void {
    this.buffers.setEdgeDuplicates(flags);
  }

  setSizes(sizes: Float32Array): void {
    this.buffers.setSizes(sizes);
  }

  setNodeAlphas(alphas: Float32Array): void {
    this.buffers.setNodeAlphas(alphas);
  }

  setEdges(edges: Uint32Array, edgeCount: number): void {
    this.buffers.setEdges(edges, edgeCount);
  }

  /** Upload only the hovered node's incident edge pairs for fast Pass 2 drawing. */
  setHoverSpotlight(incidentEdgePairs: Uint32Array): void {
    this.buffers.setHoverSpotlight(incidentEdgePairs);
  }

  /** Upload only the hovered node and its neighbors for fast Pass 2 Z-lift drawing. */
  setNodeSpotlight(
    hoverIndex: number,
    neighbors: readonly number[] | Uint32Array | null,
  ): void {
    this.buffers.setNodeSpotlight(hoverIndex, neighbors);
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

  setHoverFade(t: number): void {
    this.frame.setHoverFade(t);
  }

  setInteracting(v: boolean): void {
    this.frame.setInteracting(v);
  }

  setShowEdges(v: boolean): void {
    this.frame.setShowEdges(v);
  }
  setShowArrows(v: boolean): void {
    this.frame.setShowArrows(v);
  }
  setEdgeColor(c: [number, number, number]): void {
    this.frame.setEdgeColor(c);
  }

  setHoverInk(v: number): void {
    this.frame.setHoverInk(v);
  }
  setNodeSizeMult(v: number): void {
    this.frame.setNodeSizeMult(v);
  }
  setLineSizeMult(v: number): void {
    this.frame.setLineSizeMult(v);
  }

  setHoverColors(
    accent: [number, number, number],
    ring: [number, number, number],
  ): void {
    this.frame.setHoverColors(accent, ring);
  }

  get arrowTexelFetch(): boolean {
    return this.progs.arrowTexelFetch;
  }

  getLastRenderStats(): GraphRenderStats | null {
    return this.frame.getLastRenderStats();
  }

  render(): void {
    this.frame.render();
  }

  dispose(): void {
    this.ctx.dispose();
    this.frame.dispose();
    this.progs.dispose(this.ctx.gl);
    this.buffers.dispose();
  }
}

/** Common scene surface used by the dev parity A/B for both renderers. */
export interface GraphSceneRenderer {
  resize(cssW: number, cssH: number, dpr: number): void;
  setView(transform: GraphTransform): void;
  setEdgeColor(color: [number, number, number]): void;
  render(): void;
  dispose(): void;
}

export type GraphSceneRendererKind = "webgl" | "pixi";

/**
 * Construct a scene renderer behind one seam. PIXI is a dev-only oracle; the
 * dynamic import keeps its ~487 KB runtime out of the app chunk.
 */
export function createGraphSceneRenderer(
  kind: "webgl",
  canvas: HTMLCanvasElement,
): Promise<GraphRenderer>;
export function createGraphSceneRenderer(
  kind: "pixi",
  canvas: HTMLCanvasElement,
): Promise<PixiGraphRenderer>;
export function createGraphSceneRenderer(
  kind: GraphSceneRendererKind,
  canvas: HTMLCanvasElement,
): Promise<GraphSceneRenderer>;
export async function createGraphSceneRenderer(
  kind: GraphSceneRendererKind,
  canvas: HTMLCanvasElement,
): Promise<GraphSceneRenderer> {
  if (kind === "pixi") {
    const { PixiGraphRenderer } = await import("./pixi-graph-renderer");
    return PixiGraphRenderer.create(canvas);
  }
  return new GraphRenderer(canvas);
}
