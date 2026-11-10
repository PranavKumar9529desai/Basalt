// GPU force simulation — a port of `basalt_graph::ForceGraph`, not a different
// physics model. The CPU engine (Rust, off-thread WASM worker) is the
// reference: same forces, same constants, same order of operations, same
// stopping rule. See `sim-params.ts` for the pinned constants and
// `tests/sim-params.test.ts` for the drift gate.
//
// The only thing that cannot be shared is the acceleration structure. WebGL2
// has no compute shaders, SSBOs, or atomics, so the CPU side's data-dependent
// quadtree is replaced by a uniform cell hierarchy:
//
//   level 0   256x256 cells over the graph's bounding box, holding
//             (mass, sumX, sumY) accumulated by additive blending
//   level k   sum of the 2x2 children of level k-1, down to 2x2 cells
//
// The integrate pass walks one ring of cells per level (coarsest first), so a
// body is covered exactly once — at the level where it leaves the body's own
// cell — which is the partition a Barnes-Hut traversal produces. Bodies that
// fall in the coarsest ring are aggregated by a cell whose size is comparable
// to its distance (theta ~ 1), i.e. *more* accurate than the CPU engine's
// theta = 2.0.
//
// Springs and the local separation term are exact: springs come from the CSR
// neighbour list, and separation (`quadtree.rs`: bodies closer than 60 world
// units) is a linear kernel, so an additive world-space field reproduces the
// sum over every close neighbour.

import { link } from "../programs";
import {
  VERT_SIM_CELL,
  FRAG_SIM_CELL,
  FRAG_SIM_PYRAMID,
  VERT_SIM_COLLIDE,
  FRAG_SIM_COLLIDE,
  FRAG_SIM_INTEGRATE,
  FRAG_SIM_REDUCE,
  FRAG_SIM_BBOX,
  VERT_SIM_QUAD,
} from "../shaders";
import {
  ALPHA_DECAY,
  ALPHA_MIN,
  COLLISION_RADIUS,
  COLLISION_SIZE,
  DEFAULT_SIM_PARAMS,
  GRID_WIDTH,
  THETA_SQUARED,
  PYRAMID_LEVELS,
  STOP_ALPHA,
  WARMUP_STEPS,
  type GraphSimParams,
} from "./sim-params";
import { csrNeighbors, goldenSpiralSeed, nodeDegrees } from "./sim-build";
import type { GpuTimer } from "./timings";

const FLOATS_PER_NODE = 4;

/** `frontStateTexture` contract for callers that render from the sim. */
export class GraphSim {
  private readonly gl: WebGL2RenderingContext;
  private readonly params: GraphSimParams;
  /** Optional per-pass GPU timing (dev/bench only; see `timings.ts`). */
  private timer: GpuTimer | null = null;
  private nodeCount = 0;
  private tw = 0;
  private th = 0;
  private alpha = 1;
  /** Steps left before the sim calls itself settled (see `build`). `Infinity`
   *  means "cool all the way down", which is the cold-layout behaviour. */
  private stepsRemaining = Number.POSITIVE_INFINITY;
  private pinIndex = -1;
  private pinPos: [number, number] = [0, 0];
  private readonly setPosBuf = new Float32Array(4);
  private stateA: WebGLTexture | null = null;
  private stateB: WebGLTexture | null = null;
  private front = 0; // 0 = stateA is the latest state
  private metaTex: WebGLTexture | null = null;
  private nbrTex: WebGLTexture | null = null;
  private offTex: WebGLTexture | null = null;
  private pyramidA: WebGLTexture | null = null;
  private pyramidB: WebGLTexture | null = null;
  private collideTex: WebGLTexture | null = null;
  /** Reduction chain from the state texture down to one texel of bounds. */
  private reduceChain: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[] = [];

  private fboA: WebGLFramebuffer | null = null;
  private fboStateB: WebGLFramebuffer | null = null;
  private fboPyramid: (WebGLFramebuffer | null)[] = [];
  private fboCollide: WebGLFramebuffer | null = null;

  private quadVao: WebGLVertexArrayObject | null = null;
  private cellVao: WebGLVertexArrayObject | null = null;
  private collideVao: WebGLVertexArrayObject | null = null;
  private quadBuf: WebGLBuffer | null = null;

  private reduceProg!: WebGLProgram;
  private bboxProg!: WebGLProgram;
  private cellProg!: WebGLProgram;
  private pyramidProg!: WebGLProgram;
  private collideProg!: WebGLProgram;
  private integrateProg!: WebGLProgram;

  private nbrW = 0;
  private offW = 0;
  private positionBuffers = [new Float32Array(0), new Float32Array(0)];
  private positionTurn = 0;

  /** Attach a GPU timer so each step pass is measured. `null` detaches. */
  attachTimer(timer: GpuTimer | null): void {
    this.timer = timer;
  }

  constructor(gl: WebGL2RenderingContext, params?: Partial<GraphSimParams>) {
    this.gl = gl;
    this.params = { ...DEFAULT_SIM_PARAMS, ...params };
    this.compilePrograms();
  }

  /**
   * Float render targets (+ additive blending into them) are mandatory.
   * Software rasterizers (SwiftShader / llvmpipe) are rejected because
   * iterative pyramid passes on CPU software rasterizers freeze the main thread.
   */
  static isSupported(gl: WebGL2RenderingContext | null | undefined): boolean {
    if (!gl) return false;
    try {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";
      const renderer = String(gl.getParameter(gl.RENDERER) || "");
      if (/swiftshader|llvmpipe|softpipe|software/i.test(`${renderer} ${unmasked}`)) {
        return false;
      }

      if (!gl.getExtension("EXT_color_buffer_float")) return false;
      if (!gl.getExtension("EXT_float_blend")) return false;

      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return false;

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 4, 0, gl.RGBA, gl.FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const ok2d = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

      // Also verify TEXTURE_2D_ARRAY layer attachment (required by pyramid pass)
      let okArr = false;
      const arrTex = gl.createTexture();
      if (arrTex) {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, arrTex);
        gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA32F, 4, 4, 2, 0, gl.RGBA, gl.FLOAT, null);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arrTex, 0, 0);
        okArr = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.deleteTexture(arrTex);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);

      return ok2d && okArr;
    } catch {
      return false;
    }
  }

  /**
   * Rebuild the sim for a (possibly filtered) node set.
   *
   * `seedPositions` restores a previously settled layout — interleaved
   * `[x0,y0,x1,y1,…]` for exactly these `nodeCount` nodes, in this order. When
   * it is supplied the warmup ticks are skipped and the sim starts `settled`,
   * because the layout it would have converged to is already in hand
   * (`lib/layoutCache.ts`). A mismatched or absent seed falls back to the
   * reference seed spiral + warmup, i.e. today's behaviour.
   *
   * `options` tunes a *seeded* build:
   *   - `startAlpha` seeds the cooling schedule instead of `ALPHA_MIN` (which
   *     means "already settled"). An incremental rebuild uses a low value so
   *     the placed nodes barely move while the new ones relax into place.
   *   - `stepBudget` bounds the run: after that many steps the sim reports
   *     `settled` even though `alpha` is still above `STOP_ALPHA`. That is how
   *     an incremental rebuild pays for the nodes that moved, not for a full
   *     convergence of a graph that is already laid out.
   * Omit both for a cold layout, which must cool all the way down to match the
   * CPU engine.
   */
  build(
    nodeCount: number,
    edges: Uint32Array,
    seedPositions?: Float32Array | null,
    options: { startAlpha?: number; stepBudget?: number } = {},
  ): void {
    this.nodeCount = nodeCount;
    this.tw = Math.max(1, Math.ceil(Math.sqrt(nodeCount)));
    this.th = Math.max(1, Math.ceil(nodeCount / this.tw));
    this.alpha = 1;
    this.stepsRemaining = options.stepBudget ?? Number.POSITIVE_INFINITY;
    this.pinIndex = -1;
    const gl = this.gl;

    this.disposeResources();
    this.stateA = this.stateTexture();
    this.stateB = this.stateTexture();
    this.metaTex = this.stateTexture();
    this.fboA = this.mkFbo2d(this.stateA);
    this.fboStateB = this.mkFbo2d(this.stateB);
    this.positionBuffers = [
      new Float32Array(nodeCount * 2),
      new Float32Array(nodeCount * 2),
    ];

    // Same seed as `ForceGraph::new`: phyllotaxis spiral, zero velocity — or
    // the cached settled layout when one was supplied. Either way the array
    // must cover the full padded texture (tw * th), not just the node count:
    // the texture is square-ish, so any count that is not a perfect padding
    // multiple would otherwise be rejected by texImage2D and silently leave
    // the state at zero.
    const state = new Float32Array(this.tw * this.th * FLOATS_PER_NODE);
    const seed =
      nodeCount > 0 && seedPositions && seedPositions.length >= nodeCount * 2
        ? seedPositions
        : null;
    if (seed) {
      for (let i = 0; i < nodeCount; i++) {
        const at = i * FLOATS_PER_NODE;
        state[at] = seed[i * 2];
        state[at + 1] = seed[i * 2 + 1];
      }
    } else {
      state.set(goldenSpiralSeed(nodeCount, this.params.center));
    }
    gl.bindTexture(gl.TEXTURE_2D, this.stateA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, state);
    gl.bindTexture(gl.TEXTURE_2D, this.stateB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, state);

    // Per-node degree drives the spring split (`edge_bias`/`edge_strength`).
    const degree = nodeDegrees(edges, nodeCount);
    const meta = new Float32Array(this.tw * this.th * FLOATS_PER_NODE);
    for (let i = 0; i < nodeCount; i++) meta[i * FLOATS_PER_NODE] = degree[i];
    gl.bindTexture(gl.TEXTURE_2D, this.metaTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, meta);

    const { offsets, nbr, nbrW } = csrNeighbors(edges, nodeCount);
    this.nbrW = nbrW;
    const nbrH = Math.ceil(nbr.length / this.nbrW) || 1;
    const nbrTex = new Float32Array(this.nbrW * nbrH * FLOATS_PER_NODE);
    for (let i = 0; i < nbr.length; i++) nbrTex[i * FLOATS_PER_NODE] = nbr[i];
    this.nbrTex = this.makeTex2d(this.nbrW, nbrH);
    gl.bindTexture(gl.TEXTURE_2D, this.nbrTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.nbrW, nbrH, 0, gl.RGBA, gl.FLOAT, nbrTex);

    this.offW = Math.ceil(Math.sqrt(nodeCount + 1));
    const offH = Math.ceil((nodeCount + 1) / this.offW);
    const offTex = new Float32Array(this.offW * offH * FLOATS_PER_NODE);
    for (let i = 0; i <= nodeCount; i++) offTex[i * FLOATS_PER_NODE] = offsets[i];
    this.offTex = this.makeTex2d(this.offW, offH);
    gl.bindTexture(gl.TEXTURE_2D, this.offTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.offW, offH, 0, gl.RGBA, gl.FLOAT, offTex);

    // Two arrays, alternating by level: a level must never be sampled and
    // written in the same draw (WebGL2 rejects that as a feedback loop), so
    // even levels live in `pyramidA` and odd levels in `pyramidB`.
    this.pyramidA = this.makeArrayTex(GRID_WIDTH, GRID_WIDTH, PYRAMID_LEVELS);
    this.pyramidB = this.makeArrayTex(GRID_WIDTH, GRID_WIDTH, PYRAMID_LEVELS);
    this.fboPyramid = [];
    for (let level = 0; level < PYRAMID_LEVELS; level++) {
      const target = level % 2 === 0 ? this.pyramidA : this.pyramidB;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, target, 0, level);
      this.fboPyramid.push(fbo);
    }
    this.collideTex = this.makeTex2d(COLLISION_SIZE, COLLISION_SIZE, true);
    this.fboCollide = this.mkFbo2d(this.collideTex);

    // Bounds reduction chain: (tw, th) -> ... -> 1x1 holding (min, size).
    this.reduceChain = [];
    let rw = this.tw;
    let rh = this.th;
    // Always at least one level, so the sim always has a bounds texel to read.
    while (this.reduceChain.length === 0 || rw > 1 || rh > 1) {
      rw = Math.max(1, Math.ceil(rw / 2));
      rh = Math.max(1, Math.ceil(rh / 2));
      const tex = this.makeTex2d(rw, rh);
      this.reduceChain.push({ tex, fbo: this.mkFbo2d(tex), w: rw, h: rh });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.quadBuf ??= this.createQuadBuffer();
    this.cellVao = this.makeVao(this.quadBuf, false);
    this.collideVao = this.makeVao(this.quadBuf, true);
    this.quadVao = this.makeVao(this.quadBuf, true);

    // Seed the bounding box, then run the same 15 warmup ticks the CPU worker
    // runs before its first post, so both engines paint the same first frame.
    // A cached layout is already converged: starting `settled` keeps the open
    // at zero sim work instead of replaying ~255 steps.
    if (nodeCount > 0) {
      this.readPositions();
      if (seed) {
        this.alpha = options.startAlpha ?? ALPHA_MIN;
      } else {
        for (let i = 0; i < WARMUP_STEPS; i++) this.step();
      }
      this.readPositions();
    }
  }

  step(): boolean {
    if (this.settled || this.nodeCount === 0) return false;
    const gl = this.gl;
    const p = this.params;
    const timer = this.timer;
    timer?.begin("sim.bounds");
    const bboxTex = this.reduceBounds();
    timer?.end();

    // 1. Base cell grid: additive splat of (1, x, y) per body.
    timer?.begin("sim.cells");
    const gw = GRID_WIDTH;
    const gh = GRID_WIDTH;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboPyramid[0]);
    gl.viewport(0, 0, gw, gh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.cellProg);
    gl.uniform1i(this.uloc(this.cellProg, "uState"), 0);
    gl.uniform1i(this.uloc(this.cellProg, "uBBox"), 1);
    gl.uniform1f(this.uloc(this.cellProg, "uTW"), this.tw);
    gl.uniform2f(this.uloc(this.cellProg, "uGrid"), gw, gh);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frontStateTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bboxTex);
    gl.bindVertexArray(this.quadVao);
    gl.drawArraysInstanced(gl.POINTS, 0, 1, this.nodeCount);

    timer?.end();

    // 2. Pyramid: sum 2x2 children per level. Full overwrite (no blending) —
    // levels are rebuilt from scratch each step.
    timer?.begin("sim.pyramid");
    gl.disable(gl.BLEND);
    gl.useProgram(this.pyramidProg);
    gl.uniform1i(this.uloc(this.pyramidProg, "uPyr"), 0);
    for (let level = 1; level < PYRAMID_LEVELS; level++) {
      const src = (level - 1) % 2 === 0 ? this.pyramidA : this.pyramidB;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, src);
      const srcW = Math.max(1, gw >> (level - 1));
      const srcH = Math.max(1, gh >> (level - 1));
      const dstW = Math.max(1, srcW >> 1);
      const dstH = Math.max(1, srcH >> 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboPyramid[level]);
      gl.viewport(0, 0, dstW, dstH);
      gl.uniform1i(this.uloc(this.pyramidProg, "uSrcLevel"), level - 1);
      gl.uniform2i(this.uloc(this.pyramidProg, "uSrcSize"), srcW, srcH);
      gl.bindVertexArray(this.quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (dstW <= 1 && dstH <= 1) break;
    }

    timer?.end();

    // 3. Local separation field (additive, exact for the linear kernel).
    timer?.begin("sim.collide");
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboCollide);
    gl.viewport(0, 0, COLLISION_SIZE, COLLISION_SIZE);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.collideProg);
    gl.uniform1i(this.uloc(this.collideProg, "uState"), 0);
    gl.uniform1i(this.uloc(this.collideProg, "uBBox"), 1);
    gl.uniform1f(this.uloc(this.collideProg, "uTW"), this.tw);
    gl.uniform1f(this.uloc(this.collideProg, "uRadius"), COLLISION_RADIUS);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frontStateTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bboxTex);
    gl.bindVertexArray(this.collideVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nodeCount);

    timer?.end();

    // 4. Integrate into the back state texture.
    timer?.begin("sim.integrate");
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.front === 0 ? this.fboStateB : this.fboA);
    gl.viewport(0, 0, this.tw, this.th);
    gl.disable(gl.BLEND);
    gl.useProgram(this.integrateProg);
    const u = (name: string) => this.uloc(this.integrateProg, name);
    gl.uniform1i(u("uState"), 0);
    gl.uniform1i(u("uMeta"), 1);
    gl.uniform1i(u("uNbr"), 2);
    gl.uniform1i(u("uOff"), 3);
    gl.uniform1i(u("uPyrA"), 4);
    gl.uniform1i(u("uPyrB"), 6);
    gl.uniform1i(u("uCollide"), 5);
    gl.uniform1i(u("uBBox"), 7);
    gl.uniform1f(u("uNbrTW"), this.nbrW);
    gl.uniform1f(u("uOffTW"), this.offW);
    gl.uniform1f(u("uTW"), this.tw);
    gl.uniform2f(u("uGrid"), gw, gh);
    gl.uniform1i(u("uLevels"), this.levelCount(gw, gh));
    gl.uniform1f(u("uRepulsion"), p.repulsion);
    gl.uniform1f(u("uTheta2"), THETA_SQUARED);
    gl.uniform1f(u("uSpringLength"), p.springLength);
    gl.uniform1f(u("uSpringStrength"), p.springStrength);
    gl.uniform1f(u("uGravity"), p.gravity);
    gl.uniform1f(u("uDamping"), p.damping);
    gl.uniform1f(u("uMaxV"), p.maxVelocity);
    gl.uniform1f(u("uDt"), p.dt);
    gl.uniform1f(u("uAlpha"), this.alpha);
    gl.uniform2f(u("uCenter"), p.center[0], p.center[1]);
    gl.uniform1i(u("uPinIndex"), this.pinIndex);
    gl.uniform2f(u("uPinPos"), this.pinPos[0], this.pinPos[1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frontStateTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.metaTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.nbrTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.offTex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.pyramidA);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.pyramidB);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, bboxTex);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.collideTex);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    timer?.end();

    // Restore the scene renderer's blend state.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.front = 1 - this.front;
    this.alpha = Math.max(this.alpha * ALPHA_DECAY, ALPHA_MIN);
    if (Number.isFinite(this.stepsRemaining)) this.stepsRemaining--;
    return true;
  }

  /** Current (front) state texture — sampling it tracks sim steps without a
   *  CPU readback. Positions at .xy, node i at texel (i % tw, i / tw). */
  get frontStateTexture(): WebGLTexture | null {
    return this.front === 0 ? this.stateA : this.stateB;
  }

  /** Width of the state texture's padded 2D layout (ceil(sqrt(n))). */
  get textureWidth(): number {
    return this.tw;
  }

  /** CPU mirror of the state texture: deinterleaved [x0,y0,x1,y1,...]. */
  readPositions(): Float32Array {
    const gl = this.gl;
    const buf = this.readBuf(this.tw * this.th * FLOATS_PER_NODE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.front === 0 ? this.fboA : this.fboStateB);
    gl.readPixels(0, 0, this.tw, this.th, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.positionTurn = 1 - this.positionTurn;
    const out = this.positionBuffers[this.positionTurn];
    for (let i = 0; i < this.nodeCount; i++) {
      out[i * 2] = buf[i * FLOATS_PER_NODE];
      out[i * 2 + 1] = buf[i * FLOATS_PER_NODE + 1];
    }
    return out;
  }

  reheat(): void {
    this.alpha = 1;
    // A reheat is an explicit request to run the physics — the incremental
    // budget from the last build must not cut it short.
    this.stepsRemaining = Number.POSITIVE_INFINITY;
  }

  updateParams(params: Partial<GraphSimParams>): void {
    Object.assign(this.params, params);
    this.alpha = Math.min(1.0, this.alpha + 0.35);
    this.stepsRemaining = Number.POSITIVE_INFINITY;
  }

  get alphaValue(): number {
    return this.alpha;
  }

  get settled(): boolean {
    return this.alpha < STOP_ALPHA || this.stepsRemaining <= 0;
  }

  get ready(): boolean {
    return this.nodeCount > 0;
  }

  setPosition(index: number, x: number, y: number): void {
    const gl = this.gl;
    this.setPosBuf[0] = x;
    this.setPosBuf[1] = y;
    this.setPosBuf[2] = 0;
    this.setPosBuf[3] = 0;
    const ix = index % this.tw;
    const iy = Math.floor(index / this.tw);
    for (const tex of [this.stateA, this.stateB]) {
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, ix, iy, 1, 1, gl.RGBA, gl.FLOAT, this.setPosBuf);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  pin(index: number, x: number, y: number): void {
    this.pinIndex = index;
    this.pinPos[0] = x;
    this.pinPos[1] = y;
  }

  unpin(): void {
    if (this.pinIndex >= 0) {
      this.setPosition(this.pinIndex, this.pinPos[0], this.pinPos[1]);
      this.pinIndex = -1;
    }
  }
  dispose(): void {
    this.disposeResources();
    const gl = this.gl;
    for (const prog of [
      this.reduceProg,
      this.bboxProg,
      this.cellProg,
      this.pyramidProg,
      this.collideProg,
      this.integrateProg,
    ]) {
      if (prog) gl.deleteProgram(prog);
    }
    this.reduceProg = this.bboxProg = this.cellProg = undefined!;
    this.pyramidProg = this.collideProg = this.integrateProg = undefined!;
  }

  // --- internals -----------------------------------------------------------

  private compilePrograms(): void {
    const gl = this.gl;
    this.reduceProg = link(gl, VERT_SIM_QUAD, FRAG_SIM_REDUCE);
    this.bboxProg = link(gl, VERT_SIM_QUAD, FRAG_SIM_BBOX);
    this.cellProg = link(gl, VERT_SIM_CELL, FRAG_SIM_CELL);
    this.pyramidProg = link(gl, VERT_SIM_QUAD, FRAG_SIM_PYRAMID);
    this.collideProg = link(gl, VERT_SIM_COLLIDE, FRAG_SIM_COLLIDE);
    this.integrateProg = link(gl, VERT_SIM_QUAD, FRAG_SIM_INTEGRATE);
  }

  /** Levels to walk: stop once a ring covers the whole grid (2x2 or 1x1). */
  private levelCount(gw: number, gh: number): number {
    let levels = 1;
    let w = gw;
    let h = gh;
    while ((w > 2 || h > 2) && levels < PYRAMID_LEVELS) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      levels++;
    }
    return levels;
  }

  private uloc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(prog, name);
  }

  private makeTex2d(w: number, h: number, linear = false): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    return tex;
  }

  private makeArrayTex(w: number, h: number, layers: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA32F,
      w,
      h,
      layers,
      0,
      gl.RGBA,
      gl.FLOAT,
      null,
    );
    return tex;
  }

  private stateTexture(): WebGLTexture {
    return this.makeTex2d(this.tw, this.th);
  }

  private mkFbo2d(tex: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  private createQuadBuffer(): WebGLBuffer {
    const gl = this.gl;
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return buf;
  }

  private makeVao(quad: WebGLBuffer, withCorner: boolean): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    if (withCorner) {
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return vao;
  }

  private readBufCache: Float32Array | null = null;
  private readBuf(n: number): Float32Array {
    if (!this.readBufCache || this.readBufCache.length < n) {
      this.readBufCache = new Float32Array(n);
    }
    return this.readBufCache;
  }

  /**
   * Collapse the current state texture to one texel of (min.xy, size.zw).
   * Returns the texture the sim shaders sample for their world bounds.
   */
  private reduceBounds(): WebGLTexture {
    const gl = this.gl;
    let src = this.frontStateTexture;
    let sw = this.tw;
    let sh = this.th;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    for (let i = 0; i < this.reduceChain.length; i++) {
      const step = this.reduceChain[i];
      const last = i === this.reduceChain.length - 1;
      const prog = last ? this.bboxProg : this.reduceProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, step.fbo);
      gl.viewport(0, 0, step.w, step.h);
      gl.useProgram(prog);
      gl.uniform1i(this.uloc(prog, "uSrc"), 0);
      gl.uniform2i(this.uloc(prog, "uSrcSize"), sw, sh);
      if (last) gl.uniform1f(this.uloc(prog, "uPad"), COLLISION_RADIUS);
      gl.uniform1i(this.uloc(prog, "uFirst"), i === 0 ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      src = step.tex;
      sw = step.w;
      sh = step.h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return src!;
  }

  private disposeResources(): void {
    const gl = this.gl;
    for (const t of [
      this.stateA,
      this.stateB,
      this.metaTex,
      this.nbrTex,
      this.offTex,
      this.pyramidA,
      this.pyramidB,
      this.collideTex,
      ...this.reduceChain.map((r) => r.tex),
    ]) {
      if (t) gl.deleteTexture(t);
    }
    const fbos = [this.fboA, this.fboStateB, this.fboCollide, ...this.fboPyramid];
    for (const f of fbos) if (f) gl.deleteFramebuffer(f);
    for (const r of this.reduceChain) gl.deleteFramebuffer(r.fbo);
    for (const v of [this.quadVao, this.cellVao, this.collideVao]) {
      if (v) gl.deleteVertexArray(v);
    }
    if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
    this.stateA = this.stateB = this.metaTex = this.nbrTex = this.offTex = null;
    this.pyramidA = this.pyramidB = this.collideTex = null;
    this.reduceChain = [];
    this.fboA = this.fboStateB = this.fboCollide = null;
    this.fboPyramid = [];
    this.quadVao = this.cellVao = this.collideVao = null;
    this.quadBuf = null;
    this.readBufCache = null;
    this.pinIndex = -1;
  }
}
