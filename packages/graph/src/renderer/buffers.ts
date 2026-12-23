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

export class BufferSet {
  readonly gl: WebGL2RenderingContext;
  readonly edgeTexelFetch: boolean;
  readonly arrowTexelFetch: boolean;
  readonly sceneTexelFetch: boolean;

  nodeCornerBuf: WebGLBuffer;
  posBuf: WebGLBuffer;
  colorBuf: WebGLBuffer;
  flagBuf: WebGLBuffer;
  sizeBuf: WebGLBuffer;
  alphaBuf: WebGLBuffer;
  edgeEndpointsBuf: WebGLBuffer;
  edgeCornerBuf: WebGLBuffer;
  edgeFlagBuf!: WebGLBuffer;
  edgeFolderBuf!: WebGLBuffer;
  edgeRevealBuf!: WebGLBuffer;
  edgeDupBuf!: WebGLBuffer;
  arrowBuf: WebGLBuffer;

  arrowMeshBuf: WebGLBuffer | null = null;

  spotEdgeBuf!: WebGLBuffer;
  spotFlagBuf!: WebGLBuffer;
  spotFolderBuf!: WebGLBuffer;
  spotRevealBuf!: WebGLBuffer;
  spotDupBuf!: WebGLBuffer;

  spotNodePosBuf!: WebGLBuffer;
  spotNodeColorBuf!: WebGLBuffer;
  spotNodeFlagBuf!: WebGLBuffer;
  spotNodeSizeBuf!: WebGLBuffer;
  spotNodeAlphaBuf!: WebGLBuffer;

  vaoScene: WebGLVertexArrayObject;
  vaoEdges: WebGLVertexArrayObject;
  vaoArrows: WebGLVertexArrayObject;
  vaoSpotEdges: WebGLVertexArrayObject;
  vaoSpotNodes: WebGLVertexArrayObject;
  vaoSpotArrows: WebGLVertexArrayObject | null = null;

  edgePairs: Uint32Array = new Uint32Array(0);
  edgeEndpoints: Float32Array = new Float32Array(0);
  // TexelFetch path: static per-edge node index pairs (uploaded once at
  // setEdges; never refreshed per frame).
  edgeNodes: Float32Array = new Float32Array(0);

  private spotEdgePairs: Uint32Array = new Uint32Array(0);
  private spotEdgeNodes: Float32Array = new Float32Array(0);
  private spotEdgeEndpoints: Float32Array = new Float32Array(0);
  private lastPositions: Float32Array | null = null;
  private lastColors: Float32Array | null = null;
  private lastSizes: Float32Array | null = null;
  private lastAlphas: Float32Array | null = null;

  private spotNodeIndices: Uint32Array = new Uint32Array(0);
  private spotNodePos: Float32Array = new Float32Array(0);
  private spotNodeColor: Float32Array = new Float32Array(0);
  private spotNodeFlag: Float32Array = new Float32Array(0);
  private spotNodeSize: Float32Array = new Float32Array(0);
  private spotNodeAlpha: Float32Array = new Float32Array(0);

  nodeCount = 0;
  edgeCount = 0;
  uniqueEdgeCount = 0;
  spotEdgeCount = 0;
  spotNodeCount = 0;
  arrowVertCount = 0;

  // TexelFetch path: RG32F positions texture + scratch padded to texture dims.
  positionsTex: WebGLTexture | null = null;
  positionsTexW = 0;
  positionsTexH = 0;
  private positionsScratch: Float32Array = new Float32Array(0);
  private positionsTexNodes = 0;

  // GPU buffer byte capacities (grow-only) backing the bufferSubData calls.
  private posCap = 0;
  private flagCap = 0;
  private sizeCap = 0;
  private alphaCap = 0;
  private edgeEndpointsCap = 0;
  private edgeFlagCap = 0;
  private edgeRevealCap = 0;
  private edgeDupCap = 0;
  private arrowCap = 0;
  private spotEdgeCap = 0;
  private spotFlagCap = 0;
  private spotFolderCap = 0;
  private spotRevealCap = 0;
  private spotDupCap = 0;
  private spotAttrCount = 0;
  private spotNodePosCap = 0;
  private spotNodeColorCap = 0;
  private spotNodeFlagCap = 0;
  private spotNodeSizeCap = 0;
  private spotNodeAlphaCap = 0;

  constructor(
    gl: WebGL2RenderingContext,
    edgeTexelFetch: boolean,
    arrowTexelFetch = false,
    sceneTexelFetch = false,
  ) {
    this.gl = gl;
    this.edgeTexelFetch = edgeTexelFetch;
    this.arrowTexelFetch = arrowTexelFetch;
    this.sceneTexelFetch = sceneTexelFetch;
    this.nodeCornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeCornerBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.posBuf = gl.createBuffer()!;
    this.colorBuf = gl.createBuffer()!;
    this.flagBuf = gl.createBuffer()!;
    this.sizeBuf = gl.createBuffer()!;
    this.alphaBuf = gl.createBuffer()!;
    this.edgeEndpointsBuf = gl.createBuffer()!;
    this.edgeCornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.arrowBuf = gl.createBuffer()!;

    if (edgeTexelFetch || sceneTexelFetch || arrowTexelFetch) {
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

      // Per-instance timelapse reveal, shared with the edge pass.
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeRevealBuf);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(2, 1);

      // Per-instance hover flag, shared with the edge pass so arrowheads lift on hover.
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFlagBuf);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(3, 1);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);

    this.vaoSpotEdges = this.buildSpotEdgeVao();
    this.vaoSpotNodes = this.buildSpotNodeVao();
    if (arrowTexelFetch) {
      this.vaoSpotArrows = this.buildSpotArrowVao();
    }
  }

  private buildSceneVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    // Static 4-vertex quad strip corners (divisor 0).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeCornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // Per-instance node attributes (divisor 1).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.alphaBuf);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  private buildEdgeVao(): WebGLVertexArrayObject {
    this.edgeFlagBuf = this.gl.createBuffer()!;
    this.edgeFolderBuf = this.gl.createBuffer()!;
    this.edgeRevealBuf = this.gl.createBuffer()!;
    this.edgeDupBuf = this.gl.createBuffer()!;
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
    // Per-instance timelapse reveal alpha (1 at rest).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeRevealBuf);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(5, 1);
    // Per-instance duplicate reverse edge flag (1 = cull line quad for A<->B pair).
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeDupBuf);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(6, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  private buildSpotEdgeVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    this.spotEdgeBuf = gl.createBuffer()!;
    this.spotFlagBuf = gl.createBuffer()!;
    this.spotFolderBuf = gl.createBuffer()!;
    this.spotRevealBuf = gl.createBuffer()!;
    this.spotDupBuf = gl.createBuffer()!;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotEdgeBuf);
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
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotFlagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotFolderBuf);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotRevealBuf);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotDupBuf);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(6, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  private buildSpotNodeVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    this.spotNodePosBuf = gl.createBuffer()!;
    this.spotNodeColorBuf = gl.createBuffer()!;
    this.spotNodeFlagBuf = gl.createBuffer()!;
    this.spotNodeSizeBuf = gl.createBuffer()!;
    this.spotNodeAlphaBuf = gl.createBuffer()!;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeCornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodePosBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeColorBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeFlagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeSizeBuf);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeAlphaBuf);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  private buildSpotArrowVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowMeshBuf!);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotEdgeBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotRevealBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotFlagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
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
    this.lastPositions = positions;
    if (!this.sceneTexelFetch) {
      this.ensureCapacity(
        this.posBuf,
        positions.byteLength,
        () => this.posCap,
        (v) => (this.posCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    }
    if (this.edgeTexelFetch || this.sceneTexelFetch || this.arrowTexelFetch) {
      this.updatePositionsTex(positions);
    }
    if (!this.edgeTexelFetch) {
      if (this.edgeCount > 0) {
        this.updateEdgeEndpoints(positions);
      }
      if (this.spotEdgeCount > 0) {
        this.updateSpotEdgeEndpoints(positions);
      }
    }
    if (this.spotNodeCount > 0) {
      this.updateSpotNodePositions(positions);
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
    this.lastColors = colors;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
    if (this.spotNodeCount > 0) {
      this.updateSpotNodeColors(colors);
    }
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

  /** Per-edge animation alpha; 1 at rest. Uploaded once per timelapse tick. */
  setEdgeReveal(reveals: Float32Array): void {
    const gl = this.gl;
    this.ensureCapacity(
      this.edgeRevealBuf,
      reveals.byteLength,
      () => this.edgeRevealCap,
      (v) => (this.edgeRevealCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeRevealBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, reveals);
  }

  /** Per-edge duplicate reverse flag (1 = reverse of bidirectional A<->B pair). */
  setEdgeDuplicates(flags: Float32Array): void {
    let leadingZeros = 0;
    let seenOne = false;
    let unsorted = false;
    for (let i = 0; i < flags.length; i++) {
      if (flags[i] < 0.5) {
        if (seenOne) {
          unsorted = true;
          break;
        }
        leadingZeros++;
      } else {
        seenOne = true;
      }
    }
    this.uniqueEdgeCount = unsorted ? this.edgeCount : leadingZeros;

    const gl = this.gl;
    this.ensureCapacity(
      this.edgeDupBuf,
      flags.byteLength,
      () => this.edgeDupCap,
      (v) => (this.edgeDupCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeDupBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flags);
  }

  setSizes(sizes: Float32Array): void {
    const gl = this.gl;
    this.lastSizes = sizes;
    this.ensureCapacity(
      this.sizeBuf,
      sizes.byteLength,
      () => this.sizeCap,
      (v) => (this.sizeCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sizes);
    if (this.spotNodeCount > 0) {
      this.updateSpotNodeSizes(sizes);
    }
  }

  /** Per-node type alpha (unresolved links draw at 0.5, everything else 1). */
  setNodeAlphas(alphas: Float32Array): void {
    const gl = this.gl;
    this.lastAlphas = alphas;
    this.ensureCapacity(
      this.alphaBuf,
      alphas.byteLength,
      () => this.alphaCap,
      (v) => (this.alphaCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.alphaBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, alphas);
    if (this.spotNodeCount > 0) {
      this.updateSpotNodeAlphas(alphas);
    }
  }

  setEdges(edges: Uint32Array, edgeCount: number): void {
    this.edgePairs = edges;
    this.edgeCount = edgeCount;
    this.uniqueEdgeCount = edgeCount;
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
    if (edgeCount > 0) {
      const reveals = new Float32Array(edgeCount);
      reveals.fill(1);
      this.setEdgeReveal(reveals);
      this.setEdgeDuplicates(new Float32Array(edgeCount));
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

  /** Upload only the hovered node's incident edge pairs for fast Pass 2 drawing. */
  setHoverSpotlight(incidentEdgePairs: Uint32Array): void {
    const count = incidentEdgePairs.length >> 1;
    this.spotEdgeCount = count;
    if (count === 0) {
      this.spotEdgePairs = new Uint32Array(0);
      return;
    }
    this.spotEdgePairs = incidentEdgePairs;
    const gl = this.gl;

    if (count > this.spotAttrCount) {
      const nextCount = Math.ceil(count * 1.5);
      const ones = new Float32Array(nextCount);
      ones.fill(1);
      const zeros = new Float32Array(nextCount);
      const bytes = nextCount * 4;

      this.ensureCapacity(
        this.spotFlagBuf,
        bytes,
        () => this.spotFlagCap,
        (v) => (this.spotFlagCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spotFlagBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ones);

      this.ensureCapacity(
        this.spotFolderBuf,
        bytes,
        () => this.spotFolderCap,
        (v) => (this.spotFolderCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spotFolderBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, zeros);

      this.ensureCapacity(
        this.spotRevealBuf,
        bytes,
        () => this.spotRevealCap,
        (v) => (this.spotRevealCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spotRevealBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ones);

      this.ensureCapacity(
        this.spotDupBuf,
        bytes,
        () => this.spotDupCap,
        (v) => (this.spotDupCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spotDupBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, zeros);

      this.spotAttrCount = nextCount;
    }

    if (this.edgeTexelFetch) {
      if (this.spotEdgeNodes.length < count * 2) {
        this.spotEdgeNodes = new Float32Array(Math.ceil(count * 1.5) * 2);
      }
      for (let e = 0; e < count; e++) {
        this.spotEdgeNodes[e * 2] = incidentEdgePairs[e * 2];
        this.spotEdgeNodes[e * 2 + 1] = incidentEdgePairs[e * 2 + 1];
      }
      this.ensureCapacity(
        this.spotEdgeBuf,
        count * 8,
        () => this.spotEdgeCap,
        (v) => (this.spotEdgeCap = v),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spotEdgeBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.spotEdgeNodes.subarray(0, count * 2),
      );
    } else if (this.lastPositions) {
      this.updateSpotEdgeEndpoints(this.lastPositions);
    }
  }

  private updateSpotEdgeEndpoints(positions: Float32Array): void {
    const n = this.spotEdgeCount;
    if (n === 0) return;
    if (this.spotEdgeEndpoints.length < n * 4) {
      this.spotEdgeEndpoints = new Float32Array(Math.ceil(n * 1.5) * 4);
    }
    const buf = this.spotEdgeEndpoints;
    const pairs = this.spotEdgePairs;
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
      this.spotEdgeBuf,
      n * 16,
      () => this.spotEdgeCap,
      (v) => (this.spotEdgeCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotEdgeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, n * 4));
  }

  /**
   * Populate the lightweight spotlight node VAO with neighbors first (flag=2)
   * and the hovered node last (flag=1) so a single draw call with uPass=-1
   * lifts them in exact Z-order without sweeping all nodes.
   */
  setNodeSpotlight(
    hoverIndex: number,
    neighbors: readonly number[] | Uint32Array | null,
  ): void {
    if (
      hoverIndex < 0 ||
      (this.nodeCount > 0 && hoverIndex >= this.nodeCount)
    ) {
      this.spotNodeCount = 0;
      return;
    }
    const maxCount = 1 + (neighbors ? neighbors.length : 0);
    if (this.spotNodeIndices.length < maxCount) {
      const cap = Math.ceil(maxCount * 1.5);
      this.spotNodeIndices = new Uint32Array(cap);
      this.spotNodeFlag = new Float32Array(cap);
    }
    let count = 0;
    if (neighbors) {
      for (let i = 0; i < neighbors.length; i++) {
        const idx = neighbors[i];
        if (
          idx === hoverIndex ||
          idx < 0 ||
          (this.nodeCount > 0 && idx >= this.nodeCount)
        ) {
          continue;
        }
        this.spotNodeIndices[count] = idx;
        this.spotNodeFlag[count] = 2;
        count++;
      }
    }
    this.spotNodeIndices[count] = hoverIndex;
    this.spotNodeFlag[count] = 1;
    count++;
    this.spotNodeCount = count;

    const gl = this.gl;
    this.ensureCapacity(
      this.spotNodeFlagBuf,
      count * 4,
      () => this.spotNodeFlagCap,
      (v) => (this.spotNodeFlagCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeFlagBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.spotNodeFlag.subarray(0, count));

    if (this.lastPositions) this.updateSpotNodePositions(this.lastPositions);
    if (this.lastColors) this.updateSpotNodeColors(this.lastColors);
    if (this.lastSizes) this.updateSpotNodeSizes(this.lastSizes);
    if (this.lastAlphas) this.updateSpotNodeAlphas(this.lastAlphas);
  }

  private updateSpotNodePositions(positions: Float32Array): void {
    const n = this.spotNodeCount;
    if (n === 0) return;
    if (this.spotNodePos.length < n * 2) {
      this.spotNodePos = new Float32Array(Math.ceil(n * 1.5) * 2);
    }
    const indices = this.spotNodeIndices;
    const out = this.spotNodePos;
    for (let i = 0; i < n; i++) {
      const idx = indices[i];
      out[i * 2] = positions[idx * 2];
      out[i * 2 + 1] = positions[idx * 2 + 1];
    }
    const gl = this.gl;
    this.ensureCapacity(
      this.spotNodePosBuf,
      n * 8,
      () => this.spotNodePosCap,
      (v) => (this.spotNodePosCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodePosBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, n * 2));
  }

  private updateSpotNodeColors(colors: Float32Array): void {
    const n = this.spotNodeCount;
    if (n === 0) return;
    if (this.spotNodeColor.length < n * 3) {
      this.spotNodeColor = new Float32Array(Math.ceil(n * 1.5) * 3);
    }
    const indices = this.spotNodeIndices;
    const out = this.spotNodeColor;
    for (let i = 0; i < n; i++) {
      const idx = indices[i];
      out[i * 3] = colors[idx * 3];
      out[i * 3 + 1] = colors[idx * 3 + 1];
      out[i * 3 + 2] = colors[idx * 3 + 2];
    }
    const gl = this.gl;
    this.ensureCapacity(
      this.spotNodeColorBuf,
      n * 12,
      () => this.spotNodeColorCap,
      (v) => (this.spotNodeColorCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeColorBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, n * 3));
  }

  private updateSpotNodeSizes(sizes: Float32Array): void {
    const n = this.spotNodeCount;
    if (n === 0) return;
    if (this.spotNodeSize.length < n) {
      this.spotNodeSize = new Float32Array(Math.ceil(n * 1.5));
    }
    const indices = this.spotNodeIndices;
    const out = this.spotNodeSize;
    for (let i = 0; i < n; i++) {
      out[i] = sizes[indices[i]];
    }
    const gl = this.gl;
    this.ensureCapacity(
      this.spotNodeSizeBuf,
      n * 4,
      () => this.spotNodeSizeCap,
      (v) => (this.spotNodeSizeCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeSizeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, n));
  }

  private updateSpotNodeAlphas(alphas: Float32Array): void {
    const n = this.spotNodeCount;
    if (n === 0) return;
    if (this.spotNodeAlpha.length < n) {
      this.spotNodeAlpha = new Float32Array(Math.ceil(n * 1.5));
    }
    const indices = this.spotNodeIndices;
    const out = this.spotNodeAlpha;
    for (let i = 0; i < n; i++) {
      out[i] = alphas[indices[i]];
    }
    const gl = this.gl;
    this.ensureCapacity(
      this.spotNodeAlphaBuf,
      n * 4,
      () => this.spotNodeAlphaCap,
      (v) => (this.spotNodeAlphaCap = v),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spotNodeAlphaBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, n));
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
    const gl = this.gl;
    gl.deleteBuffer(this.nodeCornerBuf);
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.colorBuf);
    gl.deleteBuffer(this.flagBuf);
    gl.deleteBuffer(this.sizeBuf);
    gl.deleteBuffer(this.alphaBuf);
    gl.deleteBuffer(this.edgeEndpointsBuf);
    gl.deleteBuffer(this.edgeCornerBuf);
    gl.deleteBuffer(this.edgeFlagBuf);
    gl.deleteBuffer(this.edgeFolderBuf);
    gl.deleteBuffer(this.edgeRevealBuf);
    gl.deleteBuffer(this.edgeDupBuf);
    gl.deleteBuffer(this.arrowBuf);
    if (this.arrowMeshBuf) gl.deleteBuffer(this.arrowMeshBuf);
    gl.deleteBuffer(this.spotEdgeBuf);
    gl.deleteBuffer(this.spotFlagBuf);
    gl.deleteBuffer(this.spotFolderBuf);
    gl.deleteBuffer(this.spotRevealBuf);
    gl.deleteBuffer(this.spotDupBuf);
    gl.deleteBuffer(this.spotNodePosBuf);
    gl.deleteBuffer(this.spotNodeColorBuf);
    gl.deleteBuffer(this.spotNodeFlagBuf);
    gl.deleteBuffer(this.spotNodeSizeBuf);
    gl.deleteBuffer(this.spotNodeAlphaBuf);
    if (this.positionsTex) gl.deleteTexture(this.positionsTex);
    gl.deleteVertexArray(this.vaoScene);
    gl.deleteVertexArray(this.vaoEdges);
    gl.deleteVertexArray(this.vaoArrows);
    gl.deleteVertexArray(this.vaoSpotEdges);
    gl.deleteVertexArray(this.vaoSpotNodes);
    if (this.vaoSpotArrows) gl.deleteVertexArray(this.vaoSpotArrows);
  }
}
