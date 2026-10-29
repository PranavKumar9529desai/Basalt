// Geometry buffers, vertex-array objects, and the upload paths that fill them.
// The simulation positions are uploaded every frame; colors/edges on rebuild;
// flags on hover. Split out of renderer.ts per the 200-line module budget.
//
// Hot paths upload via bufferSubData into grow-only GPU allocations:
// gl.bufferData on every frame reallocates GPU memory and churns the driver.
// The buffers grow with headroom and are reused until the graph outgrows them.
//
// Edge endpoints have two paths, chosen once (with the shader) at construction:
//   - texelFetch (default): edges carry static (nodeA, nodeB) index pairs;
//     the vertex shader fetches endpoint positions from an RG32F positions
//     texture. No per-frame endpoint gather or upload — only the positions
//     texture is refreshed.
//   - CPU gather (fallback): per-frame gather of endpoint positions into a
//     vec4 attribute (the driver rejected texelFetch in a vertex shader).

// Pre-rendered node sprite: solid disc with a short AA ramp at the rim
// (Pixi/Obsidian technique). Generated once on the CPU, bilinear-filtered
// on the GPU. A full-width gaussian (exp(-4d²)) left alpha ~0.14 at the
// point-quad corners — every node read as a blurry star with lit diagonal
// corners. A solid core + ~0.2-radius smoothstep rim reads as a crisp
// circle that stays round at 2px minimum sizes.
import type { GraphSim } from "./sim";

const SPRITE_SIZE = 64;

function makeGlowTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()!;
  const data = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);
  const c = (SPRITE_SIZE - 1) / 2;
  for (let y = 0; y < SPRITE_SIZE; y++) {
    for (let x = 0; x < SPRITE_SIZE; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const d = Math.sqrt(dx * dx + dy * dy);
      // Solid core, smoothstep AA ramp across the outer 10% of radius
      // (cosmograph: 1 - smoothstep(0.9, 1.0, r2); sigma: 2px border fade).
      // Alpha is 1.0 across the whole disc — a crisp round node at every
      // size, with the rim softening only the last texel.
      const t = Math.min(1, Math.max(0, (d - 0.9) / 0.1));
      data[y * SPRITE_SIZE + x] = Math.round(255 * (1 - t * t * (3 - 2 * t)));
    }
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    SPRITE_SIZE,
    SPRITE_SIZE,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    data,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

export class BufferSet {
  readonly gl: WebGL2RenderingContext;
  readonly edgeTexelFetch: boolean;

  posBuf: WebGLBuffer;
  colorBuf: WebGLBuffer;
  flagBuf: WebGLBuffer;
  sizeBuf: WebGLBuffer;
  shapeBuf: WebGLBuffer;
  edgeEndpointsBuf: WebGLBuffer;
  edgeWeightBuf: WebGLBuffer;
  edgeCornerBuf: WebGLBuffer;
  edgeFlagBuf!: WebGLBuffer;
  edgeFolderBuf!: WebGLBuffer;
  arrowBuf: WebGLBuffer;

  arrowMeshBuf: WebGLBuffer | null = null;
  // Node sprite texture (radial gradient) shared by the scene program.
  readonly spriteTex: WebGLTexture;

  vaoScene: WebGLVertexArrayObject;
  vaoEdges: WebGLVertexArrayObject;
  vaoArrows: WebGLVertexArrayObject;

  edgePairs: Uint32Array = new Uint32Array(0);
  edgeEndpoints: Float32Array = new Float32Array(0);
  // TexelFetch path: static per-edge node index pairs (uploaded once at
  // setEdges; never refreshed per frame).
  edgeNodes: Float32Array = new Float32Array(0);

  nodeCount = 0;
  edgeCount = 0;
  arrowVertCount = 0;

  // TexelFetch path: RG32F positions texture + scratch padded to texture dims.
  positionsTex: WebGLTexture | null = null;
  positionsTexW = 0;
  positionsTexH = 0;
  private positionsScratch: Float32Array = new Float32Array(0);
  private positionsTexNodes = 0;
  // When the GPU sim feeds the vertex shaders directly, its front state
  // texture is sampled every frame — no CPU mirror, no per-frame upload.
  simSource: GraphSim | null = null;
  simTexture: WebGLTexture | null = null;
  simTextureW = 0;
  // Invariant: when simSource is set, `positionsTex`/`positionsTexW` are NOT
  // refreshed on setPositions — every render path samples `simTexture` instead.

  /** Refresh the sampled texture; the sim's front alternates A/B each step. */
  refreshSimTexture(): void {
    if (this.simSource) {
      this.simTexture = this.simSource.frontStateTexture;
      this.simTextureW = this.simSource.textureWidth;
    }
  }

  // GPU buffer byte capacities (grow-only) backing the bufferSubData calls.
  private posCap = 0;
  private flagCap = 0;
  private sizeCap = 0;
  private shapeCap = 0;
  private edgeEndpointsCap = 0;
  private edgeFlagCap = 0;
  private arrowCap = 0;

  constructor(
    gl: WebGL2RenderingContext,
    edgeTexelFetch: boolean,
    arrowTexelFetch = false,
  ) {
    this.gl = gl;
    this.edgeTexelFetch = edgeTexelFetch;
    this.posBuf = gl.createBuffer()!;
    this.colorBuf = gl.createBuffer()!;
    this.flagBuf = gl.createBuffer()!;
    this.sizeBuf = gl.createBuffer()!;
    this.shapeBuf = gl.createBuffer()!;
    this.edgeEndpointsBuf = gl.createBuffer()!;
    this.edgeWeightBuf = gl.createBuffer()!;
    this.edgeCornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW,
    );
    this.arrowBuf = gl.createBuffer()!;

    this.spriteTex = makeGlowTexture(gl);

    if (edgeTexelFetch) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.positionsTex = tex;
    }

    this.vaoScene = this.buildSceneVao();
    this.vaoEdges = this.buildEdgeVao();
    this.vaoArrows = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoArrows);
    if (arrowTexelFetch) {
      this.arrowMeshBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowMeshBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([0.0, 0.0, -1.6, 1.0, -1.6, -1.0]),
        gl.STATIC_DRAW,
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(1, 1);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
  }

  private buildSceneVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flagBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuf);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  private buildEdgeVao(): WebGLVertexArrayObject {
    this.edgeFlagBuf = this.gl.createBuffer()!;
    this.edgeFolderBuf = this.gl.createBuffer()!;
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    // Per-vertex corner of the rectangle (-1..1 on each axis).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // Per-instance edge geometry: node index pairs (texelFetch path, 2
    // floats, static) or endpoint positions (gather path, 4 floats,
    // refreshed each frame).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(
      1,
      this.edgeTexelFetch ? 2 : 4,
      gl.FLOAT,
      false,
      0,
      0,
    );
    gl.vertexAttribDivisor(1, 1);
    // Per-instance connection weight (drives thickness + opacity).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeWeightBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    // Per-instance hover flag: 1 when this edge touches the hovered node.
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFlagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    // Per-instance hierarchy flag: 1 when either endpoint is a folder node
    // (static; uploaded once with the edges in setEdgeFolders).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFolderBuf);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  /**
   * Ensure `buf` holds at least `needed` bytes, growing with 1.5x headroom so
   * steady-state bufferSubData calls never hit the GPU allocator.
   */
  private ensureCapacity(
    buf: WebGLBuffer,
    needed: number,
    cap: () => number,
    setCap: (v: number) => void,
  ): void {
    if (needed > cap()) {
      setCap(Math.ceil(needed * 1.5));
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, cap(), gl.DYNAMIC_DRAW);
    }
  }

  setPositions(positions: Float32Array): void {
    const gl = this.gl;
    this.nodeCount = positions.length >> 1;
    this.ensureCapacity(
      this.posBuf,
      positions.byteLength,
      () => this.posCap,
      (v) => (this.posCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    // Sim-texture path: vertex shaders sample sim state directly — the
    // per-frame positions texture / edge endpoint upload is obsolete.
    if (this.simSource && this.edgeTexelFetch) return;
    if (this.edgeTexelFetch) {
      this.updatePositionsTex(positions);
    } else if (this.edgeCount > 0) {
      this.updateEdgeEndpoints(positions);
    }
  }

  /**
   * TexelFetch path: refresh the RG32F positions texture the edge shader
   * samples. Rows are padded to a square-ish width so node counts > the
   * driver max texture width still fit (width = ceil(sqrt(n)) keeps every
   * layout under MAX_TEXTURE_SIZE at any vault scale).
   */
  private updatePositionsTex(positions: Float32Array): void {
    const n = this.nodeCount;
    if (n === 0) return;
    const gl = this.gl;
    if (n !== this.positionsTexNodes) {
      this.positionsTexNodes = n;
      this.positionsTexW = Math.ceil(Math.sqrt(n));
      this.positionsTexH = Math.ceil(n / this.positionsTexW);
      this.positionsScratch = new Float32Array(
        this.positionsTexW * this.positionsTexH * 2,
      );
      gl.bindTexture(gl.TEXTURE_2D, this.positionsTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG32F,
        this.positionsTexW,
        this.positionsTexH,
        0,
        gl.RG,
        gl.FLOAT,
        null,
      );
    }
    this.positionsScratch.set(positions);
    gl.bindTexture(gl.TEXTURE_2D, this.positionsTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.positionsTexW,
      this.positionsTexH,
      gl.RG,
      gl.FLOAT,
      this.positionsScratch,
    );
  }

  setColors(colors: Float32Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
  }

  setFlags(flags: Float32Array): void {
    const gl = this.gl;
    this.ensureCapacity(
      this.flagBuf,
      flags.byteLength,
      () => this.flagCap,
      (v) => (this.flagCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flagBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flags);
  }
  setEdgeFlags(flags: Float32Array): void {
    const gl = this.gl;
    this.ensureCapacity(
      this.edgeFlagBuf,
      flags.byteLength,
      () => this.edgeFlagCap,
      (v) => (this.edgeFlagCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFlagBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flags);
  }

  /** Static per-edge folder flag (1 = hierarchy edge); set on rebuild. */
  setEdgeFolders(flags: Float32Array): void {
    if (this.edgeCount > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFolderBuf);
      gl.bufferData(gl.ARRAY_BUFFER, flags, gl.STATIC_DRAW);
    }
  }

  setSizes(sizes: Float32Array): void {
    const gl = this.gl;
    this.ensureCapacity(
      this.sizeBuf,
      sizes.byteLength,
      () => this.sizeCap,
      (v) => (this.sizeCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sizes);
  }

  setShapes(shapes: Float32Array): void {
    const gl = this.gl;
    this.ensureCapacity(
      this.shapeBuf,
      shapes.byteLength,
      () => this.shapeCap,
      (v) => (this.shapeCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, shapes);
  }

  setEdges(edges: Uint32Array, edgeCount: number): void {
    this.edgePairs = edges;
    this.edgeCount = edgeCount;
    if (this.edgeTexelFetch) {
      // Static index pairs; uploaded once here, never per frame.
      if (this.edgeNodes.length !== edgeCount * 2) {
        this.edgeNodes = new Float32Array(edgeCount * 2);
      }
      for (let e = 0; e < edgeCount; e++) {
        this.edgeNodes[e * 2] = edges[e * 2];
        this.edgeNodes[e * 2 + 1] = edges[e * 2 + 1];
      }
      if (edgeCount > 0) {
        const gl = this.gl;
        this.ensureCapacity(
          this.edgeEndpointsBuf,
          edgeCount * 8,
          () => this.edgeEndpointsCap,
          (v) => (this.edgeEndpointsCap = v),
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.edgeNodes);
      }
    } else if (this.edgeEndpoints.length !== edgeCount * 4) {
      this.edgeEndpoints = new Float32Array(edgeCount * 4);
    }
  }

  setEdgeWeights(weights: Float32Array): void {
    if (this.edgeCount > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeWeightBuf);
      gl.bufferData(gl.ARRAY_BUFFER, weights, gl.STATIC_DRAW);
    }
  }

  /** CPU-gather fallback: expand edge pairs into endpoint positions each frame. */
  private updateEdgeEndpoints(positions: Float32Array): void {
    const n = this.edgeCount;
    if (n === 0) return;
    const buf = this.edgeEndpoints;
    const pairs = this.edgePairs;
    for (let e = 0; e < n; e++) {
      const u = pairs[e * 2];
      const v = pairs[e * 2 + 1];
      buf[e * 4] = positions[u * 2];
      buf[e * 4 + 1] = positions[u * 2 + 1];
      buf[e * 4 + 2] = positions[v * 2];
      buf[e * 4 + 3] = positions[v * 2 + 1];
    }
    const gl = this.gl;
    this.ensureCapacity(
      this.edgeEndpointsBuf,
      n * 16,
      () => this.edgeEndpointsCap,
      (v) => (this.edgeEndpointsCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf);
  }

  setArrows(arrows: Float32Array): void {
    const gl = this.gl;
    this.arrowVertCount = arrows.length / 2;
    this.ensureCapacity(
      this.arrowBuf,
      arrows.byteLength,
      () => this.arrowCap,
      (v) => (this.arrowCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, arrows);
  }

  dispose(): void {
    this.simSource = null;
    this.simTexture = null;
    this.simTextureW = 0;
    const gl = this.gl;
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.colorBuf);
    gl.deleteBuffer(this.flagBuf);
    gl.deleteBuffer(this.sizeBuf);
    gl.deleteBuffer(this.shapeBuf);
    gl.deleteBuffer(this.edgeEndpointsBuf);
    gl.deleteBuffer(this.edgeWeightBuf);
    gl.deleteBuffer(this.edgeCornerBuf);
    gl.deleteBuffer(this.edgeFlagBuf);
    gl.deleteBuffer(this.edgeFolderBuf);
    gl.deleteBuffer(this.arrowBuf);
    if (this.arrowMeshBuf) gl.deleteBuffer(this.arrowMeshBuf);
    gl.deleteTexture(this.spriteTex);
    if (this.positionsTex) gl.deleteTexture(this.positionsTex);
    gl.deleteVertexArray(this.vaoScene);
    gl.deleteVertexArray(this.vaoEdges);
    gl.deleteVertexArray(this.vaoArrows);
  }
}
