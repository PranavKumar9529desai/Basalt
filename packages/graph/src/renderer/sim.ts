// GPU force simulation (ADR-036-superseding experiment). Replaces the
// WASM/CPU worker when the GPU supports float color buffers + float blending;
// the engine falls back to the worker otherwise (see `createSim`).
//
// The kernel has no compute shaders, SSBOs, or atomics (WebGL2 limits that
// hurt on some drivers), so it uses the standard blending trick instead:
// per-node masses/velocities live in RGBA32F state textures, spring forces
// accumulate via additive-blended points, repulsion accumulates as an
// additive world-space force field, and a fullscreen integrate pass updates
// positions + velocities. CPU readback mirrors today's per-frame transferable
// buffer cost; consumers (labels, drag, meters) keep the same contract.

import { link } from "../programs";
import {
  VERT_SIM_FIELD,
  FRAG_SIM_FIELD,
  FRAG_SIM_INTEGRATE,
  VERT_SIM_QUAD,
} from "../shaders";

export interface GraphSimParams {
  repulsion: number;
  springLength: number;
  springStrength: number;
  gravity: number;
  damping: number;
  maxVelocity: number;
  dt: number;
  center: [number, number];
}

export const DEFAULT_SIM_PARAMS: GraphSimParams = {
  repulsion: 160.0,
  springLength: 50.0,
  springStrength: 0.04,
  gravity: 0.005,
  damping: 0.88,
  maxVelocity: 12.0,
  dt: 0.35,
  center: [0, 0],
};

// Golden-angle spiral seed, matching ForceGraph's initial scatter so the
// GPU and WASM sims start from the same layout family (T5 parity).
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const FIELD_SIZE = 256;
const REPULSION_RADIUS = 150;
const ALPHA_DECAY = 0.94;
const ALPHA_MIN = 0.015;
const STOP_ALPHA = 0.03;

export class GraphSim {
  private readonly gl: WebGL2RenderingContext;
  private readonly params: GraphSimParams;
  private nodeCount = 0;
  private tw = 0;
  private th = 0;
  private alpha = 1;

  private stateA: WebGLTexture | null = null;
  private stateB: WebGLTexture | null = null;
  private front = 0; // 0 = stateA is the latest state
  private metaTex: WebGLTexture | null = null;
  private forceTex: WebGLTexture | null = null;
  private fieldTex: WebGLTexture | null = null;
  private fboStateB: WebGLFramebuffer | null = null;
  private fboForce: WebGLFramebuffer | null = null;
  private fboField: WebGLFramebuffer | null = null;
  private fieldVao: WebGLVertexArrayObject | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private fieldProg!: WebGLProgram;
  private integrateProg!: WebGLProgram;
  private massBuf: WebGLBuffer | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private positionBuffers = [new Float32Array(0), new Float32Array(0)];
  private positionTurn = 0;
  private bboxMin: [number, number] = [0, 0];
  private bboxSize: [number, number] = [1, 1];

  constructor(gl: WebGL2RenderingContext, params?: Partial<GraphSimParams>) {
    this.gl = gl;
    this.params = { ...DEFAULT_SIM_PARAMS, ...params };
  }

  static isSupported(gl: WebGL2RenderingContext): boolean {
    if (!gl.getExtension("EXT_color_buffer_float")) return false;
    if (!gl.getExtension("EXT_float_blend")) return false;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return false;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 4, 0, gl.RGBA, gl.FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return ok;
  }

  build(nodeCount: number, edges: Uint32Array): void {
    this.nodeCount = nodeCount;
    this.tw = Math.ceil(Math.sqrt(nodeCount));
    this.th = Math.ceil(nodeCount / this.tw);
    this.alpha = 1;
    const gl = this.gl;
    this.disposeResources();
    this.stateA = this.stateTexture();
    this.stateB = this.stateTexture();
    this.metaTex = this.stateTexture();
    this.forceTex = this.makeTex(this.tw, this.th);
    this.fieldTex = this.makeTex(FIELD_SIZE, FIELD_SIZE);
    this.fboA = this.mkFbo(this.stateA);
    this.fboStateB = this.mkFbo(this.stateB);
    this.fboForce = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboForce);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.forceTex, 0);
    this.fboField = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboField);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.positionBuffers = [
      new Float32Array(nodeCount * 2),
      new Float32Array(nodeCount * 2),
    ];

    // Initial state: golden spiral, zero velocity; alpha=1.
    const state = new Float32Array(this.tw * this.th * 4);
    for (let i = 0; i < nodeCount; i++) {
      const r = 20 * Math.sqrt(i + 1);
      const a = i * GOLDEN;
      state[i * 4] = this.params.center[0] + r * Math.cos(a);
      state[i * 4 + 1] = this.params.center[1] + r * Math.sin(a);
      state[i * 4 + 2] = 0;
      state[i * 4 + 3] = 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.stateA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, state);
    gl.bindTexture(gl.TEXTURE_2D, this.stateB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, state);

    // Meta: per-node mass = 1 + incident edge count (matches ForceGraph).
    const degree = new Uint32Array(nodeCount);
    for (let e = 0; e < edges.length; e += 2) {
      degree[edges[e]]++;
      degree[edges[e + 1]]++;
    }
    const meta = new Float32Array(this.tw * this.th * 4);
    for (let i = 0; i < nodeCount; i++) meta[i * 4] = 1 + degree[i];
    gl.bindTexture(gl.TEXTURE_2D, this.metaTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.tw, this.th, 0, gl.RGBA, gl.FLOAT, meta);

    // CSR neighbor list (replaces the blend-accumulated spring buffers —
    // additive float blending over 2E points was the entire step cost).
    // Build offsets from per-node directed out-degree (each undirected edge
    // contributes one directed slot to both endpoints, same parity as before).
    const offsets = new Int32Array(nodeCount + 1);
    for (let e = 0; e < edges.length; e += 2) {
      offsets[edges[e] + 1]++;
      offsets[edges[e + 1] + 1]++;
    }
    for (let i = 1; i <= nodeCount; i++) offsets[i] += offsets[i - 1];
    const nbr = new Float32Array(edges.length * 2);
    const cursor = offsets.slice(0, nodeCount);
    for (let e = 0; e < edges.length; e += 2) {
      nbr[cursor[edges[e]]++] = edges[e + 1];
      nbr[cursor[edges[e + 1]]++] = edges[e];
    }
    this.nbrW = Math.ceil(Math.sqrt(Math.max(edges.length * 2, 1)));
    this.nbrH = Math.ceil((edges.length * 2) / this.nbrW);
    const nbrTex = new Float32Array(this.nbrW * this.nbrH * 4);
    for (let i = 0; i < edges.length * 2; i++) nbrTex[i * 4] = nbr[i];
    this.nbrTex = this.makeTex(this.nbrW, this.nbrH);
    gl.bindTexture(gl.TEXTURE_2D, this.nbrTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.nbrW, this.nbrH, 0, gl.RGBA, gl.FLOAT, nbrTex);
    this.offW = Math.ceil(Math.sqrt(nodeCount + 1));
    this.offH = Math.ceil((nodeCount + 1) / this.offW);
    const offTex = new Float32Array(this.offW * this.offH * 4);
    for (let i = 0; i <= nodeCount; i++) offTex[i * 4] = offsets[i];
    this.offTex = this.makeTex(this.offW, this.offH);
    gl.bindTexture(gl.TEXTURE_2D, this.offTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.offW, this.offH, 0, gl.RGBA, gl.FLOAT, offTex);
    this.massBuf = gl.createBuffer();

    const masses = new Float32Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) masses[i] = 1 + degree[i];
    gl.bindBuffer(gl.ARRAY_BUFFER, this.massBuf);
    gl.bufferData(gl.ARRAY_BUFFER, masses, gl.STATIC_DRAW);

    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.fieldProg = this.fieldProg ?? link(gl, VERT_SIM_FIELD, FRAG_SIM_FIELD);
    this.integrateProg = this.integrateProg ?? link(gl, VERT_SIM_QUAD, FRAG_SIM_INTEGRATE);

    this.fieldVao = gl.createVertexArray();
    gl.bindVertexArray(this.fieldVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.massBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  step(): boolean {
    if (this.alpha < STOP_ALPHA) return false;
    const gl = this.gl;
    const p = this.params;
    const srcTex = this.front === 0 ? this.stateA : this.stateB;
    const dstFbo = this.front === 0 ? this.fboStateB : this.fboA;


    // Repulsion field accumulation (world-space, additive splat per node).
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboField);
    gl.viewport(0, 0, FIELD_SIZE, FIELD_SIZE);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.fieldProg);
    gl.uniform1f(this.uloc(this.fieldProg, "uTW"), this.tw);
    gl.uniform1f(this.uloc(this.fieldProg, "uTH"), this.th);
    gl.uniform1i(this.uloc(this.fieldProg, "uState"), 0);
    gl.uniform2f(this.uloc(this.fieldProg, "uBBoxMin"), this.bboxMin[0], this.bboxMin[1]);
    gl.uniform2f(this.uloc(this.fieldProg, "uBBoxSize"), this.bboxSize[0], this.bboxSize[1]);
    gl.uniform1f(this.uloc(this.fieldProg, "uRadius"), REPULSION_RADIUS);
    gl.uniform1f(this.uloc(this.fieldProg, "uRepulsion"), p.repulsion);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.bindVertexArray(this.fieldVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nodeCount);

    // Integrate into stateB.
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
    gl.viewport(0, 0, this.tw, this.th);
    gl.disable(gl.BLEND);
    gl.useProgram(this.integrateProg);
    gl.uniform1i(this.uloc(this.integrateProg, "uState"), 0);
    gl.uniform1i(this.uloc(this.integrateProg, "uMeta"), 1);
    gl.uniform1i(this.uloc(this.integrateProg, "uNbr"), 2);
    gl.uniform1i(this.uloc(this.integrateProg, "uOff"), 3);
    gl.uniform1i(this.uloc(this.integrateProg, "uField"), 4);
    gl.uniform1f(this.uloc(this.integrateProg, "uSpringLength"), p.springLength);
    gl.uniform1f(this.uloc(this.integrateProg, "uSpringStrength"), p.springStrength);
    gl.uniform1f(this.uloc(this.integrateProg, "uNbrTW"), this.nbrW);
    gl.uniform1f(this.uloc(this.integrateProg, "uOffTW"), this.offW);
    gl.uniform1f(this.uloc(this.integrateProg, "uTW"), this.tw);
    gl.uniform1f(this.uloc(this.integrateProg, "uTH"), this.th);
    gl.uniform2f(this.uloc(this.integrateProg, "uBBoxMin"), this.bboxMin[0], this.bboxMin[1]);
    gl.uniform2f(this.uloc(this.integrateProg, "uBBoxSize"), this.bboxSize[0], this.bboxSize[1]);
    gl.uniform1f(this.uloc(this.integrateProg, "uGravity"), p.gravity);
    gl.uniform1f(this.uloc(this.integrateProg, "uDamping"), p.damping);
    gl.uniform1f(this.uloc(this.integrateProg, "uMaxV"), p.maxVelocity);
    gl.uniform1f(this.uloc(this.integrateProg, "uDt"), p.dt);
    gl.uniform1f(this.uloc(this.integrateProg, "uAlpha"), this.alpha);
    gl.uniform2f(this.uloc(this.integrateProg, "uCenter"), p.center[0], p.center[1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.metaTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.nbrTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.offTex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.BLEND);

    // restore blending for scene renders
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.front = 1 - this.front;

    this.alpha = Math.max(this.alpha * ALPHA_DECAY, ALPHA_MIN);
    return true;
  }

  private fboA: WebGLFramebuffer | null = null;
  private mkFbo(tex: WebGLTexture): WebGLFramebuffer {
    const fbo = this.gl.createFramebuffer()!;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, fbo);
    this.gl.framebufferTexture2D(this.gl.FRAMEBUFFER, this.gl.COLOR_ATTACHMENT0, this.gl.TEXTURE_2D, tex, 0);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    return fbo;
  }

  /** Current (front) state texture — sampling it tracks sim steps without
   *  a CPU readback. Positions at .xy, node i at texel (i % tw, i / tw). */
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
    const buf = this.readBuf(this.tw * this.th * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.front === 0 ? this.fboA : this.fboStateB);
    gl.readPixels(0, 0, this.tw, this.th, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.positionTurn = 1 - this.positionTurn;
    const out = this.positionBuffers[this.positionTurn];
    for (let i = 0; i < this.nodeCount; i++) {
      out[i * 2] = buf[i * 4];
      out[i * 2 + 1] = buf[i * 4 + 1];
    }
    this.updateBBox(out);
    return out;
  }

  private readBufCache: Float32Array | null = null;
  private readBuf(n: number): Float32Array {
    if (!this.readBufCache || this.readBufCache.length < n) {
      this.readBufCache = new Float32Array(n);
    }
    return this.readBufCache;
  }

  private updateBBox(pos: Float32Array): void {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.nodeCount; i++) {
      const x = pos[i * 2];
      const y = pos[i * 2 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (!isFinite(minX)) {
      minX = -100;
      maxX = 100;
      minY = -100;
      maxY = 100;
    }
    this.bboxMin = [minX - REPULSION_RADIUS, minY - REPULSION_RADIUS];
    this.bboxSize = [
      Math.max(maxX - minX + 2 * REPULSION_RADIUS, 1),
      Math.max(maxY - minY + 2 * REPULSION_RADIUS, 1),
    ];
  }

  reheat(): void {
    this.alpha = 1;
  }

  get alphaValue(): number {
    return this.alpha;
  }

  get settled(): boolean {
    return this.alpha < STOP_ALPHA;
  }

  get ready(): boolean {
    return this.nodeCount > 0;
  }

  setPosition(index: number, x: number, y: number): void {
    const gl = this.gl;
    const t = new Float32Array([x, y, 0, 0]);
    const ix = index % this.tw;
    const iy = Math.floor(index / this.tw);
    for (const tex of [this.stateA, this.stateB]) {
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, ix, iy, 1, 1, gl.RGBA, gl.FLOAT, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private uloc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(prog, name);
  }

  private nbrTex: WebGLTexture | null = null;
  private offTex: WebGLTexture | null = null;
  private nbrW = 0; private nbrH = 0; private offW = 0; private offH = 0;

  // node state textures: stateA (front) and stateB (back), RGBA32F.
  private makeTex(w: number, h: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    return tex;
  }

  private stateTexture(): WebGLTexture {
    return this.makeTex(this.tw, this.th);
  }

  private disposeResources(): void {
    const gl = this.gl;
    for (const t of [this.stateA, this.stateB, this.metaTex, this.forceTex, this.fieldTex, this.nbrTex, this.offTex]) {
      if (t) gl.deleteTexture(t);
    }
    for (const f of [this.fboStateB, this.fboForce, this.fboField, this.fboA]) {
      if (f) gl.deleteFramebuffer(f);
    }
    for (const v of [this.fieldVao, this.quadVao]) {
      if (v) gl.deleteVertexArray(v);
    }
    for (const b of [this.massBuf, this.quadBuf]) {
      if (b) gl.deleteBuffer(b);
    }
    this.stateA = this.stateB = this.metaTex = this.forceTex = this.fieldTex = this.nbrTex = this.offTex = null;
    this.fboStateB = this.fboForce = this.fboField = this.fboA = null;
    this.fieldVao = this.quadVao = null;
    this.massBuf = this.quadBuf = null;
  }

  dispose(): void {
    this.disposeResources();
    const gl = this.gl;
    if (this.fieldProg) gl.deleteProgram(this.fieldProg);
    if (this.integrateProg) gl.deleteProgram(this.integrateProg);
  }
}
