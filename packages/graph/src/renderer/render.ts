// Per-frame draw (the hot path), camera/color state, and resize handling.
// Kept separate from uploads and setup so the per-frame state is contiguous.
// Split out of renderer.ts per the 200-line module budget.

import type { GraphTransform, GraphRenderStats } from "./types";
import type { ContextTracker } from "./context";
import type { ProgramSet } from "./setup";
import type { BufferSet } from "./buffers";
import type { GpuTimer } from "./timings";

/**
 * Zoom- and density-adaptive resting edge opacity. Returns exact `1.0` for
 * graphs up to 8,000 edges (Obsidian parity on typical vaults). Above 8,000
 * edges, attenuates at overview zoom to prevent an opaque hairball while
 * smoothly restoring full opacity on zoom-in.
 */
export function computeEdgeRestAlpha(edgeCount: number, scale: number): number {
  if (edgeCount <= 8_000) return 1.0;
  const densityFloor = Math.max(
    0.035,
    Math.min(1.0, 4_500 / edgeCount),
  );
  const zoomT = Math.min(1, Math.max(0, (scale - 0.12) / 0.65));
  const s = zoomT * zoomT * (3 - 2 * zoomT);
  return densityFloor + (1 - densityFloor) * s;
}

/**
 * Importance-ordered edge prefix draw count. Returns exact `edgeCount` up to
 * 12,000 edges (full Obsidian parity on typical vaults). Above 12,000 edges,
 * draws a bounded prefix at overview zoom (smaller while a camera gesture is
 * in flight) and smoothly restores all edges as the camera zooms in.
 */
export function computeEdgeDrawCount(
  edgeCount: number,
  scale: number,
  interacting: boolean,
): number {
  if (edgeCount <= 12_000) return edgeCount;
  if (interacting) {
    if (scale < 0.35) return Math.min(edgeCount, 6_000);
    if (scale < 0.65) return Math.min(edgeCount, 18_000);
    return edgeCount;
  }
  if (scale <= 0.3) return Math.min(edgeCount, 18_000);
  if (scale >= 0.75) return edgeCount;
  const t = (scale - 0.3) / 0.45;
  const s = t * t * (3 - 2 * t);
  return Math.min(edgeCount, Math.round(18_000 + (edgeCount - 18_000) * s));
}

/**
 * Density- and zoom-aware overview starfield factor in `[0, 1]`. Returns exact
 * `0.0` up to 4,000 nodes; ramps smoothly up as both node count (4k -> 18k+)
 * and zoom-out (0.28 -> 0.08) increase.
 */
export function computeOverviewDensity(
  nodeCount: number,
  scale: number,
): number {
  if (nodeCount <= 4_000) return 0.0;
  const countT = Math.min(1, Math.max(0, (nodeCount - 4_000) / 14_000));
  const zoomT = Math.min(1, Math.max(0, (0.28 - scale) / 0.2));
  const s = zoomT * zoomT * (3 - 2 * zoomT);
  return countT * s;
}

/**
 * Opacity multiplier for off-screen-to-off-screen "transiting" edges (both
 * endpoints outside ±1.15 clip space). Returns exact `1.0` up to 12,000 edges
 * or at overview zoom (`scale <= 0.12`), smoothsteps to `0.0` across
 * `scale = 0.12..0.32`, and hard-culls in the vertex shader at `scale >= 0.32`
 * to eliminate dense zoomed-in steel-wool overdraw while keeping 100% of edges
 * attached to on-screen nodes crisp.
 */
export function computeTransitingEdgeAlpha(
  edgeCount: number,
  scale: number,
): number {
  if (edgeCount <= 12_000) return 1.0;
  const t = Math.min(1, Math.max(0, (scale - 0.12) / 0.2));
  const s = t * t * (3 - 2 * t);
  return 1.0 - s;
}

export class FrameRenderer {
  private readonly ctx: ContextTracker;
  private readonly gl: WebGL2RenderingContext;
  private readonly progs: ProgramSet;
  private readonly buffers: BufferSet;
  private lastStats: GraphRenderStats | null = null;
  /** Optional per-pass GPU timing (dev/bench only; see `timings.ts`). */
  private timer: GpuTimer | null = null;

  private cssW = 800;
  private cssH = 600;
  private dpr = 1;
  private showArrows = false;
  private showEdges = true;
  private hoverFade = 0;
  private interacting = false;
  private view: GraphTransform = { scale: 1, ox: 0, oy: 0 };
  private nodeSizeMult = 1;
  private lineSizeMult = 1;

  private edgeColor: [number, number, number] = [0.5, 0.6, 0.78];
  /** Hover-highlight ink: 1 on a dark canvas, less on a light one. */
  private hoverInk = 1;
  private hoverAccent: [number, number, number] = [0.3, 0.76, 1];
  private hoverRing: [number, number, number] = [0.9, 0.93, 0.95];

  constructor(
    ctx: ContextTracker,
    gl: WebGL2RenderingContext,
    progs: ProgramSet,
    buffers: BufferSet,
  ) {
    this.ctx = ctx;
    this.gl = gl;
    this.progs = progs;
    this.buffers = buffers;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.applyBackingStore();
  }

  private applyBackingStore(): void {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    canvas.width = Math.max(1, Math.round(this.cssW * this.dpr));
    canvas.height = Math.max(1, Math.round(this.cssH * this.dpr));
    // Setting canvas.width/.height resets ALL WebGL state, including the
    // viewport. Restore explicitly so double-init never renders into a corner.
    this.gl.viewport(0, 0, canvas.width, canvas.height);
  }

  setView(t: GraphTransform): void {
    this.view = t;
  }

  setHasHover(v: boolean): void {
    this.hoverFade = v ? Math.max(this.hoverFade, 1) : 0;
  }

  setHoverFade(t: number): void {
    this.hoverFade = Math.min(1, Math.max(0, t));
  }

  setInteracting(v: boolean): void {
    this.interacting = v;
  }

  setShowArrows(v: boolean): void {
    this.showArrows = v;
  }
  setShowEdges(v: boolean): void {
    this.showEdges = v;
  }
  setEdgeColor(c: [number, number, number]): void {
    this.edgeColor = c;
  }

  setHoverInk(v: number): void {
    this.hoverInk = Math.min(1, Math.max(0, v));
  }

  setHoverColors(
    accent: [number, number, number],
    ring: [number, number, number],
  ): void {
    this.hoverAccent = accent;
    this.hoverRing = ring;
  }

  setNodeSizeMult(v: number): void {
    this.nodeSizeMult = v;
  }

  setLineSizeMult(v: number): void {
    this.lineSizeMult = v;
  }

  /** Attach a GPU timer so scene passes are measured. `null` detaches. */
  attachTimer(timer: GpuTimer | null): void {
    this.timer = timer;
  }

  getLastRenderStats(): GraphRenderStats | null {
    return this.lastStats;
  }

  private bindEdgeUniforms(
    pass: number,
    restAlpha: number,
    lineSizeMult: number,
    transitingAlpha: number,
  ): void {
    const gl = this.gl;
    const v = this.view;
    gl.useProgram(this.progs.progEdge);
    gl.uniform2f(this.progs.uEdgeRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uEdgeScale, v.scale);
    gl.uniform2f(this.progs.uEdgeOffset, v.ox, v.oy);
    if (this.progs.uEdgeDpr) gl.uniform1f(this.progs.uEdgeDpr, this.dpr);
    gl.uniform1f(this.progs.uEdgeHoverFade, this.hoverFade);
    gl.uniform1f(this.progs.uEdgeRestAlpha, restAlpha);
    if (this.progs.uEdgeTransitingAlpha)
      gl.uniform1f(this.progs.uEdgeTransitingAlpha, transitingAlpha);
    gl.uniform1f(this.progs.uEdgePass, pass);
    gl.uniform3fv(this.progs.uEdgeColor, this.edgeColor);
    gl.uniform3fv(this.progs.uEdgeAccent, this.hoverAccent);
    gl.uniform1f(this.progs.uEdgeHoverInk, this.hoverInk);
    if (this.progs.uEdgeLineSizeMult)
      gl.uniform1f(this.progs.uEdgeLineSizeMult, lineSizeMult);
    const edgePosTex = this.buffers.positionsTex;
    const edgePosTexW = this.buffers.positionsTexW;
    if (this.progs.edgeTexelFetch && edgePosTex && edgePosTexW > 0) {
      gl.uniform1i(this.progs.uEdgePositions, 0);
      gl.uniform1f(this.progs.uEdgePositionsW, edgePosTexW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, edgePosTex);
    }
  }

  private drawEdges(
    pass: number,
    restAlpha: number,
    drawCount: number,
    transitingAlpha: number,
  ): void {
    if (drawCount <= 0) return;
    const gl = this.gl;
    const v = this.view;
    const lineSizeMult =
      this.buffers.edgeCount > 15_000 && v.scale < 0.25
        ? Math.min(this.lineSizeMult, 1.0)
        : this.lineSizeMult;
    this.bindEdgeUniforms(pass, restAlpha, lineSizeMult, transitingAlpha);
    gl.bindVertexArray(this.buffers.vaoEdges);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, drawCount);
  }

  private drawSpotEdges(restAlpha: number): void {
    const count = this.buffers.spotEdgeCount;
    if (count <= 0) return;
    const gl = this.gl;
    this.bindEdgeUniforms(1, restAlpha, this.lineSizeMult, 1.0);
    gl.bindVertexArray(this.buffers.vaoSpotEdges);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  private drawNodes(pass: number, overviewDensity: number): void {
    const gl = this.gl;
    const v = this.view;
    gl.useProgram(this.progs.progScene);
    gl.uniform2f(this.progs.uSceneRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uSceneScale, v.scale);
    gl.uniform2f(this.progs.uSceneOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uSceneDpr, this.dpr);
    gl.uniform1f(this.progs.uSceneHoverFade, this.hoverFade);
    gl.uniform1f(this.progs.uScenePass, pass);
    gl.uniform3fv(this.progs.uSceneAccent, this.hoverAccent);
    gl.uniform3fv(this.progs.uSceneRing, this.hoverRing);
    if (this.progs.uSceneNodeSizeMult)
      gl.uniform1f(this.progs.uSceneNodeSizeMult, this.nodeSizeMult);
    if (this.progs.uSceneOverviewDensity)
      gl.uniform1f(this.progs.uSceneOverviewDensity, overviewDensity);
    const scenePosTex = this.buffers.positionsTex;
    const scenePosTexW = this.buffers.positionsTexW;
    if (this.progs.sceneTexelFetch && scenePosTex && scenePosTexW > 0) {
      gl.uniform1i(this.progs.uScenePositions, 0);
      gl.uniform1f(this.progs.uScenePositionsW, scenePosTexW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scenePosTex);
    }
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.buffers.nodeCount);
  }

  private drawSpotNodes(overviewDensity: number): void {
    const count = this.buffers.spotNodeCount;
    if (count <= 0) return;
    const gl = this.gl;
    const v = this.view;
    const u = this.progs.spotSceneUniforms;
    gl.useProgram(this.progs.progSceneSpot);
    gl.uniform2f(u.res, this.cssW, this.cssH);
    gl.uniform1f(u.scale, v.scale);
    gl.uniform2f(u.offset, v.ox, v.oy);
    gl.uniform1f(u.dpr, this.dpr);
    gl.uniform1f(u.hoverFade, this.hoverFade);
    gl.uniform1f(u.pass, -1);
    gl.uniform3fv(u.accent, this.hoverAccent);
    gl.uniform3fv(u.ring, this.hoverRing);
    if (u.nodeSizeMult) gl.uniform1f(u.nodeSizeMult, this.nodeSizeMult);
    if (u.overviewDensity) gl.uniform1f(u.overviewDensity, overviewDensity);
    gl.bindVertexArray(this.buffers.vaoSpotNodes);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  private bindArrowUniforms(pass: number, arrowBaseAlpha: number): void {
    const gl = this.gl;
    const v = this.view;
    gl.useProgram(this.progs.progArrows);
    gl.uniform2f(this.progs.uArrowRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uArrowScale, v.scale);
    gl.uniform2f(this.progs.uArrowOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uArrowBaseAlpha, arrowBaseAlpha);
    gl.uniform1f(this.progs.uArrowHoverFade, this.hoverFade);
    gl.uniform1f(this.progs.uArrowHoverInk, this.hoverInk);
    gl.uniform3fv(this.progs.uArrowEdgeColor, this.edgeColor);
    gl.uniform3fv(this.progs.uArrowEdgeAccent, this.hoverAccent);
    if (this.progs.arrowTexelFetch) {
      if (this.progs.uArrowDpr) gl.uniform1f(this.progs.uArrowDpr, this.dpr);
      if (this.progs.uArrowNodeSizeMult)
        gl.uniform1f(this.progs.uArrowNodeSizeMult, this.nodeSizeMult);
      if (this.progs.uArrowPass) gl.uniform1f(this.progs.uArrowPass, pass);
      const arrowPosTex = this.buffers.positionsTex;
      const arrowPosTexW = this.buffers.positionsTexW;
      if (arrowPosTex && arrowPosTexW > 0) {
        gl.uniform1i(this.progs.uArrowPositions, 0);
        gl.uniform1f(this.progs.uArrowPositionsW, arrowPosTexW);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, arrowPosTex);
      }
    }
  }

  private drawArrows(
    pass: number,
    arrowBaseAlpha: number,
    drawCount: number,
  ): void {
    const gl = this.gl;
    this.bindArrowUniforms(pass, arrowBaseAlpha);
    if (this.progs.arrowTexelFetch) {
      if (drawCount <= 0) return;
      gl.bindVertexArray(this.buffers.vaoArrows);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, drawCount);
    } else {
      gl.bindVertexArray(this.buffers.vaoArrows);
      gl.drawArrays(gl.TRIANGLES, 0, this.buffers.arrowVertCount);
    }
  }

  private drawSpotArrows(arrowBaseAlpha: number): void {
    const count = this.buffers.spotEdgeCount;
    if (count <= 0 || !this.buffers.vaoSpotArrows) return;
    const gl = this.gl;
    this.bindArrowUniforms(1, arrowBaseAlpha);
    gl.bindVertexArray(this.buffers.vaoSpotArrows);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, count);
  }

  render(): void {
    if (this.ctx.lost) return;
    const gl = this.gl;
    this.timer?.poll();
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.buffers.nodeCount === 0) return;

    const t0 = performance.now();
    const v = this.view;
    const timer = this.timer;

    const hasEdgesToDraw = this.showEdges && this.buffers.edgeCount > 0;
    const uniqueEdges =
      this.buffers.uniqueEdgeCount ?? this.buffers.edgeCount;
    const bgEdgeCount = Math.min(
      uniqueEdges,
      computeEdgeDrawCount(uniqueEdges, v.scale, this.interacting),
    );
    const overviewDensity = computeOverviewDensity(
      this.buffers.nodeCount,
      v.scale,
    );
    const edgeRestAlpha = computeEdgeRestAlpha(this.buffers.edgeCount, v.scale);
    const transitingAlpha = computeTransitingEdgeAlpha(
      this.buffers.edgeCount,
      v.scale,
    );
    const arrowBaseAlpha = 0.5 * Math.min(1, Math.max(0, 2 * (v.scale - 0.3)));
    const hasArrowsToDraw =
      this.showArrows &&
      (arrowBaseAlpha > 0.001 || this.hoverFade > 0.001) &&
      (this.progs.arrowTexelFetch
        ? this.buffers.edgeCount > 0
        : this.buffers.arrowVertCount > 0);

    let t1 = t0;
    let t2 = t0;
    let t3 = t0;

    if (this.hoverFade <= 0.001) {
      // Rest mode: single pass, edges -> nodes -> arrows.
      if (hasEdgesToDraw) {
        timer?.begin("scene.edges");
        this.drawEdges(-1, edgeRestAlpha, bgEdgeCount, transitingAlpha);
        timer?.end();
      }
      t1 = performance.now();

      timer?.begin("scene.nodes");
      this.drawNodes(-1, overviewDensity);
      timer?.end();
      t2 = performance.now();

      if (hasArrowsToDraw) {
        timer?.begin("scene.arrows");
        this.drawArrows(-1, arrowBaseAlpha, bgEdgeCount);
        timer?.end();
      }
      t3 = performance.now();
    } else {
      // 2-pass hover Z-lift (exact premultiplied alpha, no depth-buffer AA halos):
      // 1. Dimmed background: edges(0) -> nodes(0) -> arrows(0)
      // 2. Spotlight foreground: incident edges(1) -> incident arrows(1) -> neighbors(1) -> hovered node + ring(2)
      timer?.begin("scene.edges");
      if (hasEdgesToDraw) {
        this.drawEdges(0, edgeRestAlpha, bgEdgeCount, transitingAlpha);
      }
      timer?.end();
      t1 = performance.now();

      timer?.begin("scene.nodes");
      this.drawNodes(0, overviewDensity);
      timer?.end();
      t2 = performance.now();

      timer?.begin("scene.arrows");
      if (hasArrowsToDraw) this.drawArrows(0, arrowBaseAlpha, bgEdgeCount);
      if (this.buffers.spotEdgeCount > 0) {
        if (this.showEdges) this.drawSpotEdges(edgeRestAlpha);
        if (hasArrowsToDraw && this.progs.arrowTexelFetch) {
          this.drawSpotArrows(arrowBaseAlpha);
        }
      } else {
        if (hasEdgesToDraw) {
          this.drawEdges(1, edgeRestAlpha, this.buffers.edgeCount, 1.0);
        }
        if (hasArrowsToDraw) {
          this.drawArrows(1, arrowBaseAlpha, this.buffers.edgeCount);
        }
      }
      if (this.buffers.spotNodeCount > 0 && this.progs.progSceneSpot) {
        this.drawSpotNodes(overviewDensity);
      } else {
        this.drawNodes(1, overviewDensity);
        this.drawNodes(2, overviewDensity);
      }
      timer?.end();
      t3 = performance.now();
    }

    this.lastStats = {
      edgeMs: t1 - t0,
      nodeMs: t2 - t1,
      arrowMs: t3 - t2,
      totalMs: t3 - t0,
      nodeCount: this.buffers.nodeCount,
      edgeCount: this.buffers.edgeCount,
    };
  }

  dispose(): void {
    // Pick FBO removed in Phase 3a; kept for lifecycle symmetry.
  }
}
