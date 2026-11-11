// Per-frame draw (the hot path), camera/color state, resize handling, and GPU
// node picking (ID-in-color FBO pass). Kept separate from uploads and setup so
// the per-frame state is contiguous. Split out of renderer.ts per the 200-line
// module budget.

import type { GraphTransform, GraphRenderStats } from "./types";
import type { ContextTracker } from "./context";
import type { ProgramSet } from "./setup";
import type { BufferSet } from "./buffers";
import type { GpuTimer } from "./timings";

/** Full-detail scale. Below it a camera gesture subsamples the links. */
const GESTURE_LOD_FULL_SCALE = 0.2;
/** Share of edges drawn at the bottom of the gesture range. */
const GESTURE_LOD_MIN_KEEP = 0.35;

/**
 * Share of edges to draw during a camera gesture at `scale` (1 = all). The
 * resting frame always draws every link (Obsidian's look); only a live pan or
 * zoom pays the fill rate, and a deterministic per-instance hash keeps the
 * surviving subset stable so nothing flickers.
 */
export function gestureEdgeKeep(scale: number): number {
  if (scale >= GESTURE_LOD_FULL_SCALE) return 1;
  return Math.min(1, Math.max(GESTURE_LOD_MIN_KEEP, scale / GESTURE_LOD_FULL_SCALE));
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
  /** True while the camera is moving (wheel, held key, released pan). */
  private interacting = false;
  /** Backing-store scale (1 = native). Reduced while the layout converges: the
   *  frame is fill-bound there, so 0.5 linear costs a quarter of the pixels for
   *  a transient blur the user is not reading through anyway. */
  private resolutionScale = 1;
  private showArrows = false;
  private showEdges = true;
  private hasHover = false;
  private view: GraphTransform = { scale: 1, ox: 0, oy: 0 };
  private nodeSizeMult = 1;
  private lineSizeMult = 1;

  private edgeColor: [number, number, number] = [0.5, 0.6, 0.78];
  /** Hover-highlight ink: 1 on a dark canvas, less on a light one. */
  private hoverInk = 1;
  private hoverAccent: [number, number, number] = [0.3, 0.76, 1];
  private hoverRing: [number, number, number] = [0.9, 0.93, 0.95];

  // GPU picking: offscreen RGBA8 FBO holding node-id colors; 1px readback.
  // pickW/pickH track the FBO's device-pixel size so it is rebuilt on
  // window resize or dpr change (readPixels against a stale-size FBO reads
  // the wrong pixels — hover/drag silently break after a resize).
  private pickFbo: WebGLFramebuffer | null = null;
  private pickTex: WebGLTexture | null = null;
  private pickBuf: Uint8Array = new Uint8Array(16);
  private pickW = 0;
  private pickH = 0;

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

  /**
   * Set the backing-store scale (1 = native pixels). Used to trade resolution
   * for frame rate while the layout is still converging; geometry is expressed
   * in CSS pixels and mapped to NDC, so only sharpness changes, never the view.
   */
  setResolutionScale(scale: number): void {
    const next = Math.min(1, Math.max(0.25, scale));
    if (next === this.resolutionScale) return;
    this.resolutionScale = next;
    this.applyBackingStore();
  }

  private applyBackingStore(): void {
    // Size the drawing buffer to the CSS box x DPR (x the resolution scale) and
    // match the viewport. Without this the canvas keeps its default 300x150
    // backing store, CSS-stretched to the panel: every node/edge misaligns and
    // blurs. (Resizing the buffer also resets the viewport, keeping the pick
    // pass consistent.)
    const canvas = this.gl.canvas as HTMLCanvasElement;
    const scale = this.dpr * this.resolutionScale;
    canvas.width = Math.max(1, Math.round(this.cssW * scale));
    canvas.height = Math.max(1, Math.round(this.cssH * scale));
    // Setting canvas.width/.height resets ALL WebGL state, including the
    // viewport. Without an explicit restore the context stays at the default
    // 300x150 after any double-init (which renders the whole scene into a
    // tiny corner — the magic-corner-blob bug of 2026-10).
    this.gl.viewport(0, 0, canvas.width, canvas.height);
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

  /** Camera gesture in flight: the only time links are subsampled. */
  setInteracting(v: boolean): void {
    this.interacting = v;
  }
  setLineSizeMult(v: number): void {
    this.lineSizeMult = v;
  }

  /**
   * GPU pick: render nodes (id-as-color) into an offscreen FBO, read the 1px
   * under the cursor, decode the node index. O(1) readback replaces the CPU
   * spatial-grid hit test — no per-frame rebuild, no per-move O(local) scan.
   */
  pickNode(cssX: number, cssY: number): number {
    const gl = this.gl;
    if (this.buffers.nodeCount === 0) return -1;
    if (cssX < 0 || cssX >= this.cssW || cssY < 0 || cssY >= this.cssH)
      return -1;
    const W = Math.max(1, Math.round(this.cssW * this.dpr));
    const H = Math.max(1, Math.round(this.cssH * this.dpr));
    // (GL origin is bottom-left; the canvas overlay reports top-left.)
    const px = Math.min(W - 1, Math.max(0, Math.round(cssX * this.dpr)));
    const py = Math.min(
      H - 1,
      Math.max(0, Math.round((this.cssH - cssY) * this.dpr)),
    );

    // Allocate/reallocate the pick FBO at device size (dpr, resize).
    if (
      !this.pickFbo ||
      !this.pickTex ||
      this.pickW !== W ||
      this.pickH !== H
    ) {
      if (this.pickFbo) gl.deleteFramebuffer(this.pickFbo);
      if (this.pickTex) gl.deleteTexture(this.pickTex);
      this.pickFbo = this.createPickFbo(W, H, gl);
      this.pickW = W;
      this.pickH = H;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const v = this.view;
    gl.useProgram(this.progs.progPick);
    // CSS px, matching the scene pass (aPos*uScale+uOffset is CSS px; the
    // viewport maps NDC onto the device-size FBO). Passing device px here
    // mis-scales the pick render by dpr, so readPixels at cssX*dpr misses.
    gl.uniform2f(this.progs.uPickRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uPickScale, v.scale);
    gl.uniform2f(this.progs.uPickOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uPickDpr, this.dpr);
    if (this.progs.uPickMaxPoint)
      gl.uniform1f(
        this.progs.uPickMaxPoint,
        Math.max(1, this.progs.maxPointSize / this.dpr - 6),
      );
    if (this.progs.uPickNodeSizeMult)
      gl.uniform1f(this.progs.uPickNodeSizeMult, this.nodeSizeMult);
    this.buffers.refreshSimTexture();
    const pickPosTex = this.buffers.simTexture ?? this.buffers.positionsTex;
    const pickPosTexW = this.buffers.simSource
      ? this.buffers.simTextureW
      : this.buffers.positionsTexW;
    if (this.progs.pickTexelFetch && pickPosTex && pickPosTexW > 0) {
      gl.uniform1i(this.progs.uPickPositions, 0);
      gl.uniform1f(this.progs.uPickPositionsW, pickPosTexW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pickPosTex);
    }
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArrays(gl.POINTS, 0, this.buffers.nodeCount);

    if (this.pickBuf.length < 4) this.pickBuf = new Uint8Array(4);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pickBuf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    // Restore the main viewport: pickNode changes it for the FBO pass and
    // the later scene/edge/arrow draws in the same frame depend on it.
    gl.viewport(0, 0, this.gl.drawingBufferWidth, this.gl.drawingBufferHeight);

    const [r, g, b] = this.pickBuf;
    if (r === 0 && g === 0 && b === 0) return -1; // cleared = no node
    const raw = (r | (g << 8) | (b << 16)) >>> 0;
    return raw > 0 ? raw - 1 : -1;
  }

  private createPickFbo(
    W: number,
    H: number,
    gl: WebGL2RenderingContext,
  ): WebGLFramebuffer {
    this.pickTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.pickTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      W,
      H,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.pickTex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  /** Attach a GPU timer so scene passes are measured. `null` detaches. */
  attachTimer(timer: GpuTimer | null): void {
    this.timer = timer;
  }

  getLastRenderStats(): GraphRenderStats | null {
    return this.lastStats;
  }

  render(): void {
    if (this.ctx.lost) return;
    const gl = this.gl;
    this.timer?.poll();
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.buffers.nodeCount === 0) return;
    this.buffers.refreshSimTexture();

    const t0 = performance.now();
    const v = this.view;
    const timer = this.timer;

    // Edges (instanced variable-width quads; weight drives thickness). Drawn
    // first so nodes sit on top of their connections. TexelFetch path binds
    // the positions texture the vertex shader samples for endpoints.
    if (this.showEdges && this.buffers.edgeCount > 0) {
      timer?.begin("scene.edges");
      gl.useProgram(this.progs.progEdge);
      gl.uniform2f(this.progs.uEdgeRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uEdgeScale, v.scale);
      gl.uniform2f(this.progs.uEdgeOffset, v.ox, v.oy);
      gl.uniform1f(this.progs.uEdgeDpr, this.dpr);
      gl.uniform1f(this.progs.uEdgeHasHover, this.hasHover ? 1 : 0);
      gl.uniform3fv(this.progs.uEdgeColor, this.edgeColor);
      gl.uniform3fv(this.progs.uEdgeAccent, this.hoverAccent);
      gl.uniform1f(this.progs.uEdgeHoverInk, this.hoverInk);
      if (this.progs.uEdgeLineSizeMult)
        gl.uniform1f(this.progs.uEdgeLineSizeMult, this.lineSizeMult);
      gl.uniform1f(
        this.progs.uEdgeKeep,
        this.interacting ? gestureEdgeKeep(v.scale) : 1,
      );
      const edgePosTex = this.buffers.simTexture ?? this.buffers.positionsTex;
      const edgePosTexW = this.buffers.simSource
        ? this.buffers.simTextureW
        : this.buffers.positionsTexW;
      if (this.progs.edgeTexelFetch && edgePosTex && edgePosTexW > 0) {
        gl.uniform1i(this.progs.uEdgePositions, 0);
        gl.uniform1f(this.progs.uEdgePositionsW, edgePosTexW);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, edgePosTex);
      }
      gl.bindVertexArray(this.buffers.vaoEdges);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.buffers.edgeCount);
    }
    timer?.end();
    const t1 = performance.now();

    // Nodes (points) + hover highlight. The point quad carries no texture:
    // the fragment builds the disc analytically from the point size.
    timer?.begin("scene.nodes");
    gl.useProgram(this.progs.progScene);
    gl.uniform2f(this.progs.uSceneRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uSceneScale, v.scale);
    gl.uniform2f(this.progs.uSceneOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uSceneDpr, this.dpr);
    if (this.progs.uSceneMaxPoint)
      gl.uniform1f(
        this.progs.uSceneMaxPoint,
        this.progs.maxPointSize / this.dpr,
      );
    gl.uniform1f(this.progs.uSceneHasHover, this.hasHover ? 1 : 0);
    gl.uniform3fv(this.progs.uSceneAccent, this.hoverAccent);
    gl.uniform3fv(this.progs.uSceneRing, this.hoverRing);
    if (this.progs.uSceneNodeSizeMult)
      gl.uniform1f(this.progs.uSceneNodeSizeMult, this.nodeSizeMult);
    const scenePosTex = this.buffers.simTexture ?? this.buffers.positionsTex;
    const scenePosTexW = this.buffers.simSource
      ? this.buffers.simTextureW
      : this.buffers.positionsTexW;
    if (this.progs.sceneTexelFetch && scenePosTex && scenePosTexW > 0) {
      gl.uniform1i(this.progs.uScenePositions, 0);
      gl.uniform1f(this.progs.uScenePositionsW, scenePosTexW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scenePosTex);
    }
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArrays(gl.POINTS, 0, this.buffers.nodeCount);
    timer?.end();
    const t2 = performance.now();

    // Directional arrowheads. Obsidian fades arrows (only arrows — links stay
    // at full alpha) across 0.3..0.8 camera scale, so the overview is a clean
    // web instead of a field of specks.
    const arrowAlpha =
      this.hasHover ? 0.85 : 0.5 * Math.min(1, Math.max(0, 2 * (v.scale - 0.3)));
    const hasArrowsToDraw =
      this.showArrows &&
      arrowAlpha > 0.001 &&
      (this.progs.arrowTexelFetch
        ? this.buffers.edgeCount > 0
        : this.buffers.arrowVertCount > 0);
    if (hasArrowsToDraw) {
      timer?.begin("scene.arrows");
      gl.useProgram(this.progs.progArrows);
      gl.uniform2f(this.progs.uArrowRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uArrowScale, v.scale);
      gl.uniform2f(this.progs.uArrowOffset, v.ox, v.oy);
      // Arrowheads share the link hue: Obsidian has a separate `color-arrow`
      // token, but ours is the same theme input until that token exists.
      gl.uniform4f(
        this.progs.uArrowColor,
        this.edgeColor[0],
        this.edgeColor[1],
        this.edgeColor[2],
        arrowAlpha,
      );
      if (this.progs.arrowTexelFetch) {
        if (this.progs.uArrowDpr) gl.uniform1f(this.progs.uArrowDpr, this.dpr);
        if (this.progs.uArrowNodeSizeMult)
          gl.uniform1f(this.progs.uArrowNodeSizeMult, this.nodeSizeMult);
        const arrowPosTex =
          this.buffers.simTexture ?? this.buffers.positionsTex;
        const arrowPosTexW = this.buffers.simSource
          ? this.buffers.simTextureW
          : this.buffers.positionsTexW;
        if (arrowPosTex && arrowPosTexW > 0) {
          gl.uniform1i(this.progs.uArrowPositions, 0);
          gl.uniform1f(this.progs.uArrowPositionsW, arrowPosTexW);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, arrowPosTex);
        }
        gl.bindVertexArray(this.buffers.vaoArrows);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, this.buffers.edgeCount);
      } else {
        gl.bindVertexArray(this.buffers.vaoArrows);
        gl.drawArrays(gl.TRIANGLES, 0, this.buffers.arrowVertCount);
      }
    }
    timer?.end();
    const t3 = performance.now();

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
    const gl = this.gl;
    if (this.pickFbo) gl.deleteFramebuffer(this.pickFbo);
    if (this.pickTex) gl.deleteTexture(this.pickTex);
    this.pickFbo = null;
    this.pickTex = null;
    this.pickW = 0;
    this.pickH = 0;
  }
}
