// packages/graph/src/renderer/context.ts
class ContextTracker {
  gl;
  canvas;
  lost = false;
  onContextLost = (e) => {
    e.preventDefault();
    this.lost = true;
  };
  onContextRestored = () => {
    this.lost = false;
    this.resourcesNeedRebuild = true;
  };
  resourcesNeedRebuild = false;
  constructor(canvas) {
    const gl = canvas.getContext("webgl2");
    if (!gl)
      throw new Error("GraphRenderer: WebGL2 is not available");
    this.gl = gl;
    this.canvas = canvas;
    const isWebGL2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    console.debug("[graph] WebGL2 context probe", {
      isWebGL2,
      version: String(gl.getParameter(gl.VERSION)),
      shadingLanguage: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
      renderer: String(gl.getParameter(gl.RENDERER)),
      vendor: String(gl.getParameter(gl.VENDOR)),
      contextLost: gl.isContextLost()
    });
    this.lost = gl.isContextLost();
    canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }
  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
  }
}

// packages/graph/src/shaders.ts
var CULL_POS = "vec4(2.0, 2.0, 0.0, 1.0)";
var VERT_SCENE = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
layout(location = 3) in float aSize;
out vec3 vColor;
out float vFlag;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Cull nodes whose glyph cannot touch the viewport. Margin = max node
  // glyph extent in clip units (22 * dpr device px -> 22 / uResolution).
  vec2 hull = 1.0 + 22.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  gl_PointSize = clamp(aSize * uScale, 2.0, 22.0) * uDpr;
  vColor = aColor;
  vFlag = aFlag;
}`;
var FRAG_POINTS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vFlag;
uniform float uHasHover;
uniform vec3 uAccent;
uniform vec3 uRing;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Node glow from a pre-rendered radial-gradient sprite (Pixi/Obsidian
  // technique): bilinear sampling gives the soft falloff Obsidian's nodes
  // have at every size, instead of a hard-step circle.
  float mask = texture(uSprite, gl_PointCoord).r;
  float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
  float a = mask;
  vec3 col = vColor;
  if (uHasHover > 0.5) {
    if (vFlag < 0.5) {
      // Unrelated nodes recede (Obsidian fades the rest of the vault).
      a = mask * 0.08;
    } else if (vFlag > 1.5) {
      // Hovered node: accent fill + a bright ring hugging the node edge.
      bool ring = r > 0.84;
      col = ring ? uRing : uAccent;
    }
  }
  frag = vec4(col * a, a);
}`;
var VERT_EDGE = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEndpoints; // ax, ay, bx, by (world space)
layout(location = 2) in float aWeight;
layout(location = 3) in float aEdgeFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHasHover;
out float vWeight;
out float vEdgeFlag;
out float vEdgeAlpha;
void main() {
  vec2 sA = aEndpoints.xy * uScale + uOffset;
  vec2 sB = aEndpoints.zw * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  float wpx = clamp(1.0 + 0.35 * aWeight, 1.0, 2.2) * uDpr;
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (hovered) wpx *= 1.7;
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Smooth opacity fade for sub-pixel edges: fades 0->1 over 0.5-4px screen
  // length (cosmograph linkVisibilityDistanceRange approach). Edges at overview
  // zoom fade gracefully instead of spiky starburst.
  float edgeAlpha = smoothstep(0.5, 4.0, len);
  vec2 hull = 1.0 + 4.0 / uResolution;
  if (!hovered && edgeAlpha <= 0.0) {
    gl_Position = ${CULL_POS};
  } else if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vWeight = aWeight;
  vEdgeFlag = aEdgeFlag;
  vEdgeAlpha = edgeAlpha;
}`;
var VERT_EDGE_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aEdgeNodes; // nodeA, nodeB indices (instance)
layout(location = 2) in float aWeight;
layout(location = 3) in float aEdgeFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHasHover;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vWeight;
out float vEdgeFlag;
out float vEdgeAlpha;
void main() {
  // Padded 2D texel layout: node i lives at texel (i % w, i / w).
  int w = int(uPositionsW);
  int ia = int(aEdgeNodes.x);
  int ib = int(aEdgeNodes.y);
  vec2 axy = texelFetch(uPositions, ivec2(ia % w, ia / w), 0).xy;
  vec2 bxy = texelFetch(uPositions, ivec2(ib % w, ib / w), 0).xy;
  vec2 sA = axy * uScale + uOffset;
  vec2 sB = bxy * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  float wpx = clamp(1.0 + 0.35 * aWeight, 1.0, 2.2) * uDpr;
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (hovered) wpx *= 1.7;
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  float edgeAlpha = smoothstep(0.5, 4.0, len);
  vec2 hull = 1.0 + 4.0 / uResolution;
  if (!hovered && edgeAlpha <= 0.0) {
    gl_Position = ${CULL_POS};
  } else if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vWeight = aWeight;
  vEdgeFlag = aEdgeFlag;
  vEdgeAlpha = edgeAlpha;
}`;
var FRAG_EDGE = `#version 300 es
precision highp float;
in float vWeight;
in float vEdgeFlag;
in float vEdgeAlpha;
uniform float uHasHover;
uniform vec3 uEdgeColor;
uniform vec3 uEdgeAccent;
out vec4 frag;
void main() {
  // When a node is hovered, only its connections stay bright; every other
  // edge recedes so the focused node's neighborhood stands out.
  float a = clamp(0.14 + 0.07 * vWeight, 0.14, 0.38);
  vec3 col = uEdgeColor;
  if (uHasHover > 0.5) {
    if (vEdgeFlag > 0.5) {
      a = clamp(0.3 + 0.15 * vWeight, 0.3, 0.6);
      col = mix(uEdgeColor, uEdgeAccent, 0.55);
    } else {
      a = 0.08;
    }
  }
  // Multiply by smooth edge fade from vertex shader.
  frag = vec4(col * a * vEdgeAlpha, a * vEdgeAlpha);
}`;
var VERT_ARROW = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Arrowheads are ~10px at most; margin in clip units keeps a triangle
  // that grazes the viewport fully visible.
  vec2 hull = 1.0 + 12.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
}`;
var FRAG_ARROW = `#version 300 es
precision mediump float;
uniform vec4 uArrowColor;
out vec4 frag;
void main() {
  frag = vec4(uArrowColor.rgb * uArrowColor.a, uArrowColor.a);
}`;
var VERT_PICK = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
layout(location = 3) in float aSize;
out float vId;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  vec2 hull = 1.0 + 22.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  // +5px hit padding (cosmograph's picking mode adds the same) so hover is
  // forgiving on small nodes.
  gl_PointSize = (clamp(aSize * uScale, 2.0, 22.0) + 5.0) * uDpr;
  vId = float(gl_VertexID);
}`;
var FRAG_PICK = `#version 300 es
precision highp float;
in float vId;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Only the drawn disc picks — the sprite's outer fringe (alpha < 0.5)
  // doesn't grab hover, matching the visible node radius.
  if (texture(uSprite, gl_PointCoord).r < 0.5) discard;
  int id = int(vId);
  frag = vec4(
    float((id      ) & 0xff) / 255.0,
    float((id >> 8 ) & 0xff) / 255.0,
    float((id >> 16) & 0xff) / 255.0,
    1.0
  );
}`;

// packages/graph/src/programs.ts
function compile(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) {
    throw new Error("GraphRenderer: createShader returned null — WebGL2 context is lost (StrictMode remount on a reused canvas?)");
  }
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    const err = gl.getError();
    const lost = gl.isContextLost();
    const firstLine = src.split(`
`)[0];
    const detail = [
      "GraphRenderer shader compile failed",
      `  firstLine: ${firstLine}`,
      `  infoLog: ${log ?? "<null>"}`,
      `  glError: ${err}`,
      `  contextLost: ${lost}`,
      `  source:
${src}`
    ].join(`
`);
    console.error(detail);
    gl.deleteShader(sh);
    throw new Error(detail);
  }
  return sh;
}
function link(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    const err = gl.getError();
    const detail = [
      "GraphRenderer program link failed",
      `  infoLog: ${log ?? "<null>"}`,
      `  glError: ${err}`
    ].join(`
`);
    console.error(detail);
    gl.deleteProgram(p);
    throw new Error(detail);
  }
  return p;
}

// packages/graph/src/renderer/setup.ts
class ProgramSet {
  progScene;
  progEdge;
  progArrows;
  progPick;
  edgeTexelFetch;
  uSceneRes;
  uSceneScale;
  uSceneOffset;
  uSceneDpr;
  uSceneHasHover;
  uSceneAccent;
  uSceneRing;
  uSceneSprite;
  uEdgeRes;
  uEdgeScale;
  uEdgeOffset;
  uEdgeDpr;
  uEdgeColor;
  uEdgeHasHover;
  uEdgeAccent;
  uEdgePositions;
  uEdgePositionsW;
  uPickRes;
  uPickScale;
  uPickOffset;
  uPickDpr;
  uPickSprite;
  uArrowRes;
  uArrowScale;
  uArrowOffset;
  uArrowColor;
  constructor(gl) {
    this.progScene = link(gl, VERT_SCENE, FRAG_POINTS);
    let progEdge;
    let edgeTexelFetch = true;
    try {
      progEdge = link(gl, VERT_EDGE_TEX, FRAG_EDGE);
    } catch (err) {
      console.warn("GraphRenderer: texelFetch edge shader rejected by this GL driver — falling back to CPU endpoint gather.", err);
      progEdge = link(gl, VERT_EDGE, FRAG_EDGE);
      edgeTexelFetch = false;
    }
    this.progEdge = progEdge;
    this.edgeTexelFetch = edgeTexelFetch;
    this.progArrows = link(gl, VERT_ARROW, FRAG_ARROW);
    this.progPick = link(gl, VERT_PICK, FRAG_PICK);
    this.uSceneRes = gl.getUniformLocation(this.progScene, "uResolution");
    this.uSceneScale = gl.getUniformLocation(this.progScene, "uScale");
    this.uSceneOffset = gl.getUniformLocation(this.progScene, "uOffset");
    this.uSceneDpr = gl.getUniformLocation(this.progScene, "uDpr");
    this.uSceneHasHover = gl.getUniformLocation(this.progScene, "uHasHover");
    this.uSceneAccent = gl.getUniformLocation(this.progScene, "uAccent");
    this.uSceneRing = gl.getUniformLocation(this.progScene, "uRing");
    this.uSceneSprite = gl.getUniformLocation(this.progScene, "uSprite");
    this.uEdgeRes = gl.getUniformLocation(this.progEdge, "uResolution");
    this.uEdgeScale = gl.getUniformLocation(this.progEdge, "uScale");
    this.uEdgeOffset = gl.getUniformLocation(this.progEdge, "uOffset");
    this.uEdgeDpr = gl.getUniformLocation(this.progEdge, "uDpr");
    this.uEdgeColor = gl.getUniformLocation(this.progEdge, "uEdgeColor");
    this.uEdgeHasHover = gl.getUniformLocation(this.progEdge, "uHasHover");
    this.uEdgeAccent = gl.getUniformLocation(this.progEdge, "uEdgeAccent");
    this.uEdgePositions = gl.getUniformLocation(this.progEdge, "uPositions");
    this.uEdgePositionsW = gl.getUniformLocation(this.progEdge, "uPositionsW");
    this.uPickRes = gl.getUniformLocation(this.progPick, "uResolution");
    this.uPickScale = gl.getUniformLocation(this.progPick, "uScale");
    this.uPickOffset = gl.getUniformLocation(this.progPick, "uOffset");
    this.uPickDpr = gl.getUniformLocation(this.progPick, "uDpr");
    this.uPickSprite = gl.getUniformLocation(this.progPick, "uSprite");
    this.uArrowRes = gl.getUniformLocation(this.progArrows, "uResolution");
    this.uArrowScale = gl.getUniformLocation(this.progArrows, "uScale");
    this.uArrowOffset = gl.getUniformLocation(this.progArrows, "uOffset");
    this.uArrowColor = gl.getUniformLocation(this.progArrows, "uArrowColor");
  }
  dispose(gl) {
    gl.deleteProgram(this.progScene);
    gl.deleteProgram(this.progEdge);
    gl.deleteProgram(this.progArrows);
    gl.deleteProgram(this.progPick);
  }
}

// packages/graph/src/renderer/buffers.ts
var SPRITE_SIZE = 64;
function makeGlowTexture(gl) {
  const tex = gl.createTexture();
  const data = new Uint8Array(SPRITE_SIZE * SPRITE_SIZE);
  const c = (SPRITE_SIZE - 1) / 2;
  for (let y = 0;y < SPRITE_SIZE; y++) {
    for (let x = 0;x < SPRITE_SIZE; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const d = Math.sqrt(dx * dx + dy * dy);
      data[y * SPRITE_SIZE + x] = Math.round(255 * Math.exp(-4 * d * d));
    }
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, SPRITE_SIZE, SPRITE_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

class BufferSet {
  gl;
  edgeTexelFetch;
  posBuf;
  colorBuf;
  flagBuf;
  sizeBuf;
  edgeEndpointsBuf;
  edgeWeightBuf;
  edgeCornerBuf;
  edgeFlagBuf;
  arrowBuf;
  spriteTex;
  vaoScene;
  vaoEdges;
  vaoArrows;
  edgePairs = new Uint32Array(0);
  edgeEndpoints = new Float32Array(0);
  edgeNodes = new Float32Array(0);
  nodeCount = 0;
  edgeCount = 0;
  arrowVertCount = 0;
  positionsTex = null;
  positionsTexW = 0;
  positionsTexH = 0;
  positionsScratch = new Float32Array(0);
  positionsTexNodes = 0;
  posCap = 0;
  flagCap = 0;
  sizeCap = 0;
  edgeEndpointsCap = 0;
  edgeFlagCap = 0;
  arrowCap = 0;
  constructor(gl, edgeTexelFetch) {
    this.gl = gl;
    this.edgeTexelFetch = edgeTexelFetch;
    this.posBuf = gl.createBuffer();
    this.colorBuf = gl.createBuffer();
    this.flagBuf = gl.createBuffer();
    this.sizeBuf = gl.createBuffer();
    this.edgeEndpointsBuf = gl.createBuffer();
    this.edgeWeightBuf = gl.createBuffer();
    this.edgeCornerBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    this.arrowBuf = gl.createBuffer();
    this.spriteTex = makeGlowTexture(gl);
    if (edgeTexelFetch) {
      const tex = gl.createTexture();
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
    this.vaoArrows = gl.createVertexArray();
    gl.bindVertexArray(this.vaoArrows);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }
  buildSceneVao() {
    const gl = this.gl;
    const vao = gl.createVertexArray();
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
    gl.bindVertexArray(null);
    return vao;
  }
  buildEdgeVao() {
    this.edgeFlagBuf = this.gl.createBuffer();
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeCornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, this.edgeTexelFetch ? 2 : 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeWeightBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFlagBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    return vao;
  }
  ensureCapacity(buf, needed, cap, setCap) {
    if (needed > cap()) {
      setCap(Math.ceil(needed * 1.5));
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, cap(), gl.DYNAMIC_DRAW);
    }
  }
  setPositions(positions) {
    const gl = this.gl;
    this.nodeCount = positions.length >> 1;
    this.ensureCapacity(this.posBuf, positions.byteLength, () => this.posCap, (v) => this.posCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    if (this.edgeTexelFetch) {
      this.updatePositionsTex(positions);
    } else if (this.edgeCount > 0) {
      this.updateEdgeEndpoints(positions);
    }
  }
  updatePositionsTex(positions) {
    const n = this.nodeCount;
    if (n === 0)
      return;
    const gl = this.gl;
    if (n !== this.positionsTexNodes) {
      this.positionsTexNodes = n;
      this.positionsTexW = Math.ceil(Math.sqrt(n));
      this.positionsTexH = Math.ceil(n / this.positionsTexW);
      this.positionsScratch = new Float32Array(this.positionsTexW * this.positionsTexH * 2);
      gl.bindTexture(gl.TEXTURE_2D, this.positionsTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, this.positionsTexW, this.positionsTexH, 0, gl.RG, gl.FLOAT, null);
    }
    this.positionsScratch.set(positions);
    gl.bindTexture(gl.TEXTURE_2D, this.positionsTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.positionsTexW, this.positionsTexH, gl.RG, gl.FLOAT, this.positionsScratch);
  }
  setColors(colors) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
  }
  setFlags(flags) {
    const gl = this.gl;
    this.ensureCapacity(this.flagBuf, flags.byteLength, () => this.flagCap, (v) => this.flagCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flagBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flags);
  }
  setEdgeFlags(flags) {
    const gl = this.gl;
    this.ensureCapacity(this.edgeFlagBuf, flags.byteLength, () => this.edgeFlagCap, (v) => this.edgeFlagCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeFlagBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, flags);
  }
  setSizes(sizes) {
    const gl = this.gl;
    this.ensureCapacity(this.sizeBuf, sizes.byteLength, () => this.sizeCap, (v) => this.sizeCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sizes);
  }
  setEdges(edges, edgeCount) {
    this.edgePairs = edges;
    this.edgeCount = edgeCount;
    if (this.edgeTexelFetch) {
      if (this.edgeNodes.length !== edgeCount * 2) {
        this.edgeNodes = new Float32Array(edgeCount * 2);
      }
      for (let e = 0;e < edgeCount; e++) {
        this.edgeNodes[e * 2] = edges[e * 2];
        this.edgeNodes[e * 2 + 1] = edges[e * 2 + 1];
      }
      if (edgeCount > 0) {
        const gl = this.gl;
        this.ensureCapacity(this.edgeEndpointsBuf, edgeCount * 8, () => this.edgeEndpointsCap, (v) => this.edgeEndpointsCap = v);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.edgeNodes);
      }
    } else if (this.edgeEndpoints.length !== edgeCount * 4) {
      this.edgeEndpoints = new Float32Array(edgeCount * 4);
    }
  }
  setEdgeWeights(weights) {
    if (this.edgeCount > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeWeightBuf);
      gl.bufferData(gl.ARRAY_BUFFER, weights, gl.STATIC_DRAW);
    }
  }
  updateEdgeEndpoints(positions) {
    const n = this.edgeCount;
    if (n === 0)
      return;
    const buf = this.edgeEndpoints;
    const pairs = this.edgePairs;
    for (let e = 0;e < n; e++) {
      const u = pairs[e * 2];
      const v = pairs[e * 2 + 1];
      buf[e * 4] = positions[u * 2];
      buf[e * 4 + 1] = positions[u * 2 + 1];
      buf[e * 4 + 2] = positions[v * 2];
      buf[e * 4 + 3] = positions[v * 2 + 1];
    }
    const gl = this.gl;
    this.ensureCapacity(this.edgeEndpointsBuf, n * 16, () => this.edgeEndpointsCap, (v) => this.edgeEndpointsCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeEndpointsBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf);
  }
  setArrows(arrows) {
    const gl = this.gl;
    this.arrowVertCount = arrows.length / 2;
    this.ensureCapacity(this.arrowBuf, arrows.byteLength, () => this.arrowCap, (v) => this.arrowCap = v);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.arrowBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, arrows);
  }
  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.colorBuf);
    gl.deleteBuffer(this.flagBuf);
    gl.deleteBuffer(this.sizeBuf);
    gl.deleteBuffer(this.edgeEndpointsBuf);
    gl.deleteBuffer(this.edgeWeightBuf);
    gl.deleteBuffer(this.edgeCornerBuf);
    gl.deleteBuffer(this.edgeFlagBuf);
    gl.deleteBuffer(this.arrowBuf);
    gl.deleteTexture(this.spriteTex);
    if (this.positionsTex)
      gl.deleteTexture(this.positionsTex);
    gl.deleteVertexArray(this.vaoScene);
    gl.deleteVertexArray(this.vaoEdges);
    gl.deleteVertexArray(this.vaoArrows);
  }
}

// packages/graph/src/renderer/render.ts
class FrameRenderer {
  ctx;
  gl;
  progs;
  buffers;
  cssW = 800;
  cssH = 600;
  dpr = 1;
  showArrows = true;
  hasHover = false;
  view = { scale: 1, ox: 0, oy: 0 };
  edgeColor = [0.5, 0.6, 0.78];
  hoverAccent = [0.3, 0.76, 1];
  hoverRing = [0.9, 0.93, 0.95];
  pickFbo = null;
  pickTex = null;
  pickBuf = new Uint8Array(16);
  constructor(ctx, gl, progs, buffers) {
    this.ctx = ctx;
    this.gl = gl;
    this.progs = progs;
    this.buffers = buffers;
  }
  resize(cssW, cssH, dpr) {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
  }
  setView(t) {
    this.view = t;
  }
  setHasHover(v) {
    this.hasHover = v;
  }
  setShowArrows(v) {
    this.showArrows = v;
  }
  setEdgeColor(c) {
    this.edgeColor = c;
  }
  setHoverColors(accent, ring) {
    this.hoverAccent = accent;
    this.hoverRing = ring;
  }
  pickNode(cssX, cssY) {
    const gl = this.gl;
    if (this.buffers.nodeCount === 0)
      return -1;
    const W = Math.max(1, Math.round(this.cssW * this.dpr));
    const H = Math.max(1, Math.round(this.cssH * this.dpr));
    const px = Math.min(W - 1, Math.max(0, Math.round(cssX * this.dpr)));
    const py = Math.min(H - 1, Math.max(0, Math.round((this.cssH - cssY) * this.dpr)));
    if (!this.pickFbo || !this.pickTex) {
      this.pickFbo = this.createPickFbo(W, H, gl);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const v = this.view;
    gl.useProgram(this.progs.progPick);
    gl.uniform2f(this.progs.uPickRes, W, H);
    gl.uniform1f(this.progs.uPickScale, v.scale);
    gl.uniform2f(this.progs.uPickOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uPickDpr, this.dpr);
    gl.uniform1i(this.progs.uPickSprite, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.buffers.spriteTex);
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArrays(gl.POINTS, 0, this.buffers.nodeCount);
    if (this.pickBuf.length < 4)
      this.pickBuf = new Uint8Array(4);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pickBuf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    const [r, g, b] = this.pickBuf;
    if (r === 0 && g === 0 && b === 0)
      return -1;
    return (r | g << 8 | b << 16) >>> 0;
  }
  createPickFbo(W, H, gl) {
    this.pickTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.pickTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pickTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }
  render() {
    if (this.ctx.lost)
      return;
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.buffers.nodeCount === 0)
      return;
    const v = this.view;
    if (this.buffers.edgeCount > 0) {
      gl.useProgram(this.progs.progEdge);
      gl.uniform2f(this.progs.uEdgeRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uEdgeScale, v.scale);
      gl.uniform2f(this.progs.uEdgeOffset, v.ox, v.oy);
      gl.uniform1f(this.progs.uEdgeDpr, this.dpr);
      gl.uniform1f(this.progs.uEdgeHasHover, this.hasHover ? 1 : 0);
      gl.uniform3fv(this.progs.uEdgeColor, this.edgeColor);
      gl.uniform3fv(this.progs.uEdgeAccent, this.hoverAccent);
      if (this.progs.edgeTexelFetch && this.buffers.positionsTex) {
        gl.uniform1i(this.progs.uEdgePositions, 0);
        gl.uniform1f(this.progs.uEdgePositionsW, this.buffers.positionsTexW);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.buffers.positionsTex);
      }
      gl.bindVertexArray(this.buffers.vaoEdges);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.buffers.edgeCount);
    }
    gl.useProgram(this.progs.progScene);
    gl.uniform2f(this.progs.uSceneRes, this.cssW, this.cssH);
    gl.uniform1f(this.progs.uSceneScale, v.scale);
    gl.uniform2f(this.progs.uSceneOffset, v.ox, v.oy);
    gl.uniform1f(this.progs.uSceneDpr, this.dpr);
    gl.uniform1f(this.progs.uSceneHasHover, this.hasHover ? 1 : 0);
    gl.uniform3fv(this.progs.uSceneAccent, this.hoverAccent);
    gl.uniform3fv(this.progs.uSceneRing, this.hoverRing);
    gl.uniform1i(this.progs.uSceneSprite, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.buffers.spriteTex);
    gl.bindVertexArray(this.buffers.vaoScene);
    gl.drawArrays(gl.POINTS, 0, this.buffers.nodeCount);
    if (this.showArrows && this.buffers.arrowVertCount > 0) {
      gl.useProgram(this.progs.progArrows);
      gl.uniform2f(this.progs.uArrowRes, this.cssW, this.cssH);
      gl.uniform1f(this.progs.uArrowScale, v.scale);
      gl.uniform2f(this.progs.uArrowOffset, v.ox, v.oy);
      gl.uniform4f(this.progs.uArrowColor, 0.47, this.hasHover ? 0.78 : 0.55, this.hasHover ? 1 : 0.67, this.hasHover ? 0.85 : 0.5);
      gl.bindVertexArray(this.buffers.vaoArrows);
      gl.drawArrays(gl.TRIANGLES, 0, this.buffers.arrowVertCount);
    }
  }
  dispose() {
    const gl = this.gl;
    if (this.pickFbo)
      gl.deleteFramebuffer(this.pickFbo);
    if (this.pickTex)
      gl.deleteTexture(this.pickTex);
    this.pickFbo = null;
    this.pickTex = null;
  }
}

// packages/graph/src/renderer/graph-renderer.ts
class GraphRenderer {
  ctx;
  progs;
  buffers;
  frame;
  constructor(canvas) {
    this.ctx = new ContextTracker(canvas);
    const gl = this.ctx.gl;
    this.progs = new ProgramSet(gl);
    this.buffers = new BufferSet(gl, this.progs.edgeTexelFetch);
    this.frame = new FrameRenderer(this.ctx, gl, this.progs, this.buffers);
  }
  needsResourceRebuild() {
    return this.ctx.resourcesNeedRebuild;
  }
  resize(cssW, cssH, dpr) {
    this.frame.resize(cssW, cssH, dpr);
  }
  setPositions(positions) {
    this.buffers.setPositions(positions);
  }
  setColors(colors) {
    this.buffers.setColors(colors);
  }
  setFlags(flags) {
    this.buffers.setFlags(flags);
  }
  setEdgeFlags(flags) {
    this.buffers.setEdgeFlags(flags);
  }
  setSizes(sizes) {
    this.buffers.setSizes(sizes);
  }
  setEdges(edges, edgeCount) {
    this.buffers.setEdges(edges, edgeCount);
  }
  setEdgeWeights(weights) {
    this.buffers.setEdgeWeights(weights);
  }
  setArrows(arrows) {
    this.buffers.setArrows(arrows);
  }
  setView(t) {
    this.frame.setView(t);
  }
  setHasHover(v) {
    this.frame.setHasHover(v);
  }
  setShowArrows(v) {
    this.frame.setShowArrows(v);
  }
  setEdgeColor(c) {
    this.frame.setEdgeColor(c);
  }
  setHoverColors(accent, ring) {
    this.frame.setHoverColors(accent, ring);
  }
  pickNode(cssX, cssY) {
    return this.frame.pickNode(cssX, cssY);
  }
  render() {
    this.frame.render();
  }
  dispose() {
    this.ctx.dispose();
    this.frame.dispose();
    this.progs.dispose(this.ctx.gl);
    this.buffers.dispose();
  }
}
// hacks/graph-bench/bench.ts
var W = 1200;
var H = 800;
var N = 25000;
var E = 1e5;
var positions = new Float32Array(N * 2);
var colors = new Float32Array(N * 3);
var sizes = new Float32Array(N);
var flags = new Float32Array(N);
var edges = new Uint32Array(E * 2);
var weights = new Float32Array(E);
var edgeFlags = new Float32Array(E);
for (let i = 0;i < N; i++) {
  const r = 100 * Math.sqrt(i);
  const theta = i * Math.PI * (3 - Math.sqrt(5));
  positions[i * 2] = r * Math.cos(theta);
  positions[i * 2 + 1] = r * Math.sin(theta);
  colors[i * 3] = i % 7 / 6;
  colors[i * 3 + 1] = i * 3 % 5 / 4;
  colors[i * 3 + 2] = i * 7 % 3 / 2;
  sizes[i] = 2.6 + Math.min(20, Math.sqrt(i % 50 / 50) * 18);
}
for (let e = 0;e < E; e++) {
  const u = e < E / 2 ? Math.floor(Math.random() * N) : Math.floor(Math.pow(Math.random(), 1.8) * N);
  let v = Math.floor(Math.random() * N);
  if (v === u)
    v = (v + 1) % N;
  edges[e * 2] = u;
  edges[e * 2 + 1] = v;
  weights[e] = Math.random() * 3 + 0.5;
}
var canvas = document.getElementById("c");
canvas.width = W * devicePixelRatio;
canvas.height = H * devicePixelRatio;
canvas.style.width = W + "px";
canvas.style.height = H + "px";
var renderer = new GraphRenderer(canvas);
renderer.resize(W, H, devicePixelRatio);
renderer.setPositions(positions);
renderer.setColors(colors);
renderer.setSizes(sizes);
renderer.setEdges(edges, E);
renderer.setEdgeWeights(weights);
renderer.setFlags(flags);
renderer.setEdgeFlags(edgeFlags);
renderer.render();
var FRAMES = 50;
var times = [];
var frame = 0;
function tick() {
  for (let i = 0;i < N; i++) {
    positions[i * 2] += (Math.random() - 0.5) * 0.1;
    positions[i * 2 + 1] += (Math.random() - 0.5) * 0.1;
  }
  const t0 = performance.now();
  renderer.setPositions(positions);
  renderer.render();
  const dt = performance.now() - t0;
  times.push(dt);
  frame++;
  if (frame < FRAMES) {
    requestAnimationFrame(tick);
  } else {
    times.sort((a, b) => a - b);
    const avg = times.reduce((s, v) => s + v, 0) / times.length;
    const p50 = times[Math.floor(times.length * 0.5)];
    const p95 = times[Math.floor(times.length * 0.95)];
    const p99 = times[Math.floor(times.length * 0.99)];
    const max = times[times.length - 1];
    const fps = 1000 / avg;
    const out = [
      `N=${N}  E=${E}  frames=${FRAMES}`,
      `avg=${avg.toFixed(2)}ms  fps=${fps.toFixed(1)}`,
      `p50=${p50.toFixed(2)}  p95=${p95.toFixed(2)}  p99=${p99.toFixed(2)}  max=${max.toFixed(2)}`
    ].join(`
`);
    console.log(out);
    const el = document.getElementById("out");
    if (el)
      el.textContent = out;
    renderer.dispose();
  }
}
requestAnimationFrame(tick);
