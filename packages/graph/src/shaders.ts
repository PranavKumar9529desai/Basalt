// GLSL source strings for the note-link graph renderer (WebGL2, GLSL ES 300).
//
// Pure data — no logic. Consumed by programs.ts (compilation/linking) and the
// GraphRenderer's per-program setup. Split out of renderer.ts per ADR-031.
//
// Frustum culling is done in clip space inside the vertex shaders: each
// vertex is already transformed to clip coordinates (uResolution = viewport),
// so a vertex whose center projects outside ±(1 + margin) is pushed to a
// fixed off-screen position and the rasterizer clips the whole primitive.
// Off-screen nodes/edges/arrows then cost one vertex shader invocation but no
// fragment work — the 25k-node zoomed-in case stops shading everything.

import {
  COLLISION_STRENGTH,
  DISTANCE_MIN_SQUARED,
} from "./renderer/sim-params";

// Push target for culled vertices (x,y outside clip, z inside, w=1 keeps NDC).
const CULL_POS = "vec4(2.0, 2.0, 0.0, 1.0)";

// Drawn node diameter in CSS px. Obsidian's `getSize()` is the circle **radius**
// (`drawCircle(100,100,100)` scaled by `c/100 * nodeScale`), so the screen
// diameter is `2 * c * sqrt(scale)` under `nodeScale = 1/sqrt(scale)`. There is
// no upper clamp in Obsidian: the 512 px ceiling only keeps the point sprite
// inside driver limits, and 0.75 px keeps overview nodes rasterizable.
function nodePsize(sizeExpr: string): string {
  return `clamp(2.0 * ${sizeExpr} * sqrt(max(uScale, 0.001)) * uNodeSizeMult, 0.75, 512.0)`;
}
const NODE_PSIZE = nodePsize("aSize");

const NODE_TO_CLIP = `
  int w = max(int(uPositionsW), 1);
  vec2 aPos = texelFetch(uPositions, ivec2(gl_VertexID % w, gl_VertexID / w), 0).xy;
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  vec2 hull = 1.0 + 512.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
`;

export const VERT_SCENE = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uMaxPointCss;
uniform float uHasHover;
layout(location = 3) in float aSize;
layout(location = 4) in float aAlpha;
out vec3 vColor;
out float vFlag;
out float vSize;
out float vRing;
out float vAlpha;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Cull nodes whose glyph cannot touch the viewport. Margin = max node
  // glyph extent in clip units (64 * dpr device px -> 64 / uResolution).
  vec2 hull = 1.0 + 512.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  float psize = min(${NODE_PSIZE}, uMaxPointCss);
  // Obsidian strokes the highlighted node's ring with lineStyle(E) on a path of
  // radius c + E/2, so the band runs from the disc edge (c) outward to c + E.
  // Grow the sprite by 2E plus 1 device px for the ring's own antialiasing.
  float ring = uHasHover > 0.5 && aFlag > 0.5 && aFlag < 1.5
    ? max(1.0, sqrt(uScale))
    : 0.0;
  gl_PointSize = (psize + 2.0 * ring) * uDpr + (ring > 0.0 ? 1.0 : 0.0);
  vColor = aColor;
  vFlag = aFlag;
  vSize = psize;
  vRing = ring;
  vAlpha = aAlpha;
}`;

export const FRAG_POINTS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vFlag;
in float vSize;
in float vRing;
in float vAlpha;
uniform float uDpr;
uniform float uHasHover;
uniform vec3 uAccent;
uniform vec3 uRing;
out vec4 frag;

void main() {
  // Analytic fills in device px. Obsidian draws a tessellated Pixi circle, so
  // its glyph stays round at any zoom; a point sprite cannot (a 64px texture
  // minified to 3 px only samples the core, and a sub-texel rim is no rim at
  // all). Geometry is rebuilt per fragment instead: distance is device px and
  // rPx follows the zoom-driven point size.
  float pointDev = (vSize + 2.0 * vRing) * uDpr + (vRing > 0.0 ? 1.0 : 0.0);
  float dist = length(gl_PointCoord - vec2(0.5)) * pointDev;
  float rPx = max(vSize * uDpr * 0.5, 0.5);
  float fillA = clamp(rPx - dist + 0.5, 0.0, 1.0);
  // Obsidian: lineStyle(E) on a path at radius c + E/2, so the highlighted
  // node's ring covers c..c+E — the disc edge outward, outside the fill.
  float ringHalf = vRing * uDpr * 0.5;
  float ringA = vRing > 0.0
    ? clamp(ringHalf - abs(dist - (rPx + ringHalf)) + 0.5, 0.0, 1.0)
    : 0.0;
  float shapeA = max(fillA, ringA);
  if (shapeA <= 0.0) discard;
  // Type alpha from the fill role (unresolved = color-fill-unresolved 0.5),
  // so links behind the node stay visible instead of being painted over.
  float a = shapeA * vAlpha;
  vec3 col = vColor;
  if (uHasHover > 0.5) {
    if (vFlag < 0.5) {
      // Unrelated nodes recede to Obsidian's e=0.2 fade floor.
      a *= 0.20;
    } else if (vFlag < 1.5) {
      // Highlighted node: interactive-accent fill (alpha 1), focused ink ring.
      a = shapeA;
      col = mix(uAccent, uRing, ringA);
    }
    // Neighbours keep their own fill; Obsidian only lifts the incident edges.
  }
  frag = vec4(col * a, a);
}`;

// CPU path: endpoint positions are gathered on the CPU each frame and
// uploaded as per-edge vec4 attributes.
export const VERT_EDGE = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEndpoints; // ax, ay, bx, by (world space)
layout(location = 3) in float aEdgeFlag;
layout(location = 4) in float aFolderEdge;
layout(location = 5) in float aReveal;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uHasHover;
uniform float uLineSizeMult;
// Share of edges to draw. 1.0 at rest (the full web, Obsidian's look); the
// leaf lowers it only while a camera gesture is live, where nobody reads
// individual links and 180k alpha-blended quads at fit zoom cost more than a
// whole simulation step.
uniform float uEdgeKeep;
out float vEdgeFlag;
out float vFolderEdge;
out float vEdgeReveal;
void main() {
  vec2 sA = aEndpoints.xy * uScale + uOffset;
  vec2 sB = aEndpoints.zw * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (!hovered && len < 0.6) {
    gl_Position = ${CULL_POS};
    return;
  }
  if (!hovered && uEdgeKeep < 0.999) {
    uint h = uint(gl_InstanceID) * 2654435761u;
    if (float(h & 0xFFFFu) * (1.0 / 65535.0) > uEdgeKeep) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  // Obsidian draws every link as one lineSizeMult-wide sprite in CSS px
  // (weight never changes thickness). The quad is built in CSS-space
  // coordinates, so uDpr must not multiply the width again.
  float wpx = max(0.5, uLineSizeMult);
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Trivial-reject the WHOLE edge, never single vertices: pushing one vertex
  // of a straddling edge to CULL_POS stretches the quad toward that corner
  // (the "oversized edges flying to the top-right" artifact). Only when both
  // endpoints sit outside the same hull side is the segment guaranteed
  // invisible; anything that may cross the viewport emits real clip coords
  // and the rasterizer clips the visible part.
  vec2 hull = 1.0 + 4.0 / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vEdgeFlag = aEdgeFlag;
  vFolderEdge = aFolderEdge;
  vEdgeReveal = aReveal;
}`;

// GPU path: edges carry only (nodeA, nodeB) indices; endpoint positions are
// fetched from the RG32F positions texture via texelFetch (core GLSL ES 3.00 —
// unlike EXT_texture_buffer/samplerBuffer, which not every GL backend we ship
// supports). This removes the O(E) CPU endpoint gather + 400KB/frame upload:
// the node-index buffer is static and the only per-frame change is the
// positions texture (uploaded from the same array the node path already sends).
export const VERT_EDGE_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aEdgeNodes; // nodeA, nodeB indices (instance)
layout(location = 3) in float aEdgeFlag;
layout(location = 4) in float aFolderEdge;
layout(location = 5) in float aReveal;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uHasHover;
uniform float uLineSizeMult;
uniform float uEdgeKeep;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vEdgeFlag;
out float vFolderEdge;
out float vEdgeReveal;
void main() {
  // Padded 2D texel layout: node i lives at texel (i % w, i / w).
  int w = max(int(uPositionsW), 1);
  int ia = int(aEdgeNodes.x);
  int ib = int(aEdgeNodes.y);
  vec2 axy = texelFetch(uPositions, ivec2(ia % w, ia / w), 0).xy;
  vec2 bxy = texelFetch(uPositions, ivec2(ib % w, ib / w), 0).xy;
  vec2 sA = axy * uScale + uOffset;
  vec2 sB = bxy * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (!hovered && len < 0.6) {
    gl_Position = ${CULL_POS};
    return;
  }
  if (!hovered && uEdgeKeep < 0.999) {
    uint h = uint(gl_InstanceID) * 2654435761u;
    if (float(h & 0xFFFFu) * (1.0 / 65535.0) > uEdgeKeep) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  // Obsidian draws every link as one lineSizeMult-wide sprite in CSS px
  // (weight never changes thickness). The quad is built in CSS-space
  // coordinates, so uDpr must not multiply the width again.
  float wpx = max(0.5, uLineSizeMult);
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Trivial-reject the WHOLE edge, never single vertices: pushing one vertex
  // of a straddling edge to CULL_POS stretches the quad toward that corner
  // (the "oversized edges flying to the top-right" artifact). Only when both
  // endpoints sit outside the same hull side is the segment guaranteed
  // invisible; anything that may cross the viewport emits real clip coords
  // and the rasterizer clips the visible part.
  vec2 hull = 1.0 + 4.0 / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vEdgeFlag = aEdgeFlag;
  vFolderEdge = aFolderEdge;
  vEdgeReveal = aReveal;
}`;

export const FRAG_EDGE = `#version 300 es
precision highp float;
in float vEdgeFlag;
in float vFolderEdge;
in float vEdgeReveal;
uniform float uHasHover;
uniform vec3 uEdgeColor;
uniform vec3 uEdgeAccent;
// Ink budget for the hover highlight. A light canvas needs far less: the same
// 0.85-alpha accent wash that reads as a glow on a dark background paints a
// couple hundred links as a solid dark starburst on white.
uniform float uHoverInk;
out vec4 frag;
void main() {
  // Obsidian: an edge stays at full line alpha at rest and when it touches the
  // highlighted node; only unrelated edges recede to the 0.2 fade floor.
  // Unrelated links recede to 0.2 while hovering; incident links use the accent.
  float a = 1.0;
  vec3 col = uEdgeColor;
  if (uHasHover > 0.5) {
    if (vEdgeFlag > 0.5) {
      a = uHoverInk;
      col = uEdgeAccent;
    } else {
      a = 0.2;
    }
  }
  // hovered folder edges brighten relative to their own baseline.
  a *= mix(1.0, 0.7, vFolderEdge);
  a *= clamp(vEdgeReveal, 0.0, 1.0);
  frag = vec4(col * a, a);
}`;

export const VERT_ARROW = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
out float vEdgeReveal;
void main() {
  // CPU-baked arrowheads already skip unrevealed edges at build time.
  vEdgeReveal = 1.0;
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Arrow triangles are ~10px; always emit real clip coords and let the
  // rasterizer clip — per-vertex culling would stretch a straddling arrow
  // toward the pushed corner.
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

export const VERT_ARROW_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aEdgeNodes;
layout(location = 2) in float aReveal;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vEdgeReveal;
void main() {
  vEdgeReveal = aReveal;
  int w = max(int(uPositionsW), 1);
  int ia = int(aEdgeNodes.x);
  int ib = int(aEdgeNodes.y);
  vec2 axy = texelFetch(uPositions, ivec2(ia % w, ia / w), 0).xy;
  vec2 bxy = texelFetch(uPositions, ivec2(ib % w, ib / w), 0).xy;
  vec2 sA = axy * uScale + uOffset;
  vec2 sB = bxy * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  if (len < 1.0) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 uDir = dir / len;
  vec2 n = vec2(-uDir.y, uDir.x);
  float screenR = ${nodePsize("8.0")} * 0.5;
  float arrowW = max(3.5, 3.5 * uDpr);
  float tipOffset = screenR + 1.0;
  if (len < tipOffset + arrowW * 1.6 + 2.0) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  if (abs(cB.x) > 1.2 || abs(cB.y) > 1.2) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 tipScreen = sB - uDir * tipOffset;
  vec2 screen = tipScreen + uDir * (aCorner.x * arrowW) + n * (aCorner.y * arrowW * 0.6);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

export const FRAG_ARROW = `#version 300 es
precision mediump float;
in float vEdgeReveal;
uniform vec4 uArrowColor;
out vec4 frag;
void main() {
  float a = uArrowColor.a * clamp(vEdgeReveal, 0.0, 1.0);
  frag = vec4(uArrowColor.rgb * a, a);
}`;

// GPU picking (sigma PICKING_MODE): nodes render to an offscreen FBO with the
// node index encoded in the fragment color; a 1px readPixels under the cursor
// decodes it. gl_VertexID (draw index) IS the node index in the POINTS draw,
// so no extra attribute or per-hover CPU structure is needed — this replaces
// the CPU spatial grid with an O(1) readback.
export const VERT_PICK = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uMaxPointCss;
layout(location = 3) in float aSize;
out float vId;
out float vSize;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  vec2 hull = 1.0 + 512.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  // +6px hit padding so hover is forgiving on nodes without excessive overlap.
  float psize = min(${NODE_PSIZE}, uMaxPointCss);
  gl_PointSize = (psize + 6.0) * uDpr;
  vId = float(gl_VertexID);
  vSize = psize + 6.0;
}`;

export const FRAG_PICK = `#version 300 es
precision highp float;
in float vId;
in float vSize;
uniform float uDpr;
out vec4 frag;
void main() {
  // Hit target is the full drawn disc (which carries the +6px forgiving pad),
  // not the square point quad: the corners must not pick a node.
  float rPx = vSize * uDpr * 0.5;
  float dPx = length(gl_PointCoord - vec2(0.5)) * vSize * uDpr;
  if (dPx > rPx) discard;
  // Encode 1-based node ID so node 0 is not (0,0,0) (which is cleared background).
  int id = int(vId) + 1;
  frag = vec4(
    float((id      ) & 0xff) / 255.0,
    float((id >> 8 ) & 0xff) / 255.0,
    float((id >> 16) & 0xff) / 255.0,
    1.0
  );
}`;

// --- GPU force-simulation passes (GraphSim) -------------------------------
// State texture: RGBA32F, node i at texel (i % tw, i / tw), RGBA = (x, y, vx, vy).
//
// Repulsion is Barnes-Hut over a uniform cell hierarchy, mirroring
// `crates/basalt-graph/src/graph_layout/quadtree.rs`: the base grid holds
// per-cell (mass, sumX, sumY), and each coarser level sums its 2x2 children.
// The integrate pass visits one ring of cells per level, so every body is
// covered exactly once at the level where it leaves the body's own cell —
// the same partition a quadtree traversal produces, without a tree walk.
//
// Additive blending into RGBA32F (EXT_float_blend) accumulates the base grid
// and the local collision field; encode a cell as (1, x, y, 0) so sums are
// mass-weighted positions.

// Base grid splat: one point per body into its level-0 cell.
export const VERT_SIM_CELL = `#version 300 es
uniform sampler2D uState;
uniform sampler2D uBBox;
uniform float uTW;
uniform vec2 uGrid;
out vec2 vPos;
void main() {
  int i = gl_InstanceID;
  ivec2 t = ivec2(i % int(uTW), i / int(uTW));
  vec2 p = texelFetch(uState, t, 0).xy;
  vec4 bb = texelFetch(uBBox, ivec2(0, 0), 0);
  vPos = p;
  vec2 cell = floor((p - bb.xy) / max(bb.zw, vec2(1.0)) * uGrid);
  cell = clamp(cell, vec2(0.0), uGrid - 1.0);
  gl_Position = vec4(((cell + 0.5) / uGrid) * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

// Bounds reduction: min/max of the stride-2 block, so a chain of passes
// collapses the whole state texture to one texel. The simulation's cell grid
// is derived from the live bounds, so this must run on the GPU: a CPU mirror
// is throttled to label/drag cadence and would leave the grid sized for a
// previous frame (at 25k nodes it never updates at all, because positions are
// sampled from the state texture rather than read back).
// Each texel is (minX, minY, maxX, maxY). The first pass reads raw positions
// out of the state texture; every later pass reads an already-packed texel, so
// its extremes live in .z/.w rather than .x/.y.
export const FRAG_SIM_REDUCE = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
uniform int uFirst;
out vec4 frag;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2;
  ivec2 hi = uSrcSize - 1;
  vec4 a = texelFetch(uSrc, clamp(base + ivec2(0, 0), ivec2(0), hi), 0);
  vec4 b = texelFetch(uSrc, clamp(base + ivec2(1, 0), ivec2(0), hi), 0);
  vec4 c = texelFetch(uSrc, clamp(base + ivec2(0, 1), ivec2(0), hi), 0);
  vec4 d = texelFetch(uSrc, clamp(base + ivec2(1, 1), ivec2(0), hi), 0);
  vec2 mn = vec2(
    min(min(a.x, b.x), min(c.x, d.x)),
    min(min(a.y, b.y), min(c.y, d.y)));
  vec2 mx;
  if (uFirst == 1) {
    mx = vec2(
      max(max(a.x, b.x), max(c.x, d.x)),
      max(max(a.y, b.y), max(c.y, d.y)));
  } else {
    mx = vec2(
      max(max(a.z, b.z), max(c.z, d.z)),
      max(max(a.w, b.w), max(c.w, d.w)));
  }
  frag = vec4(mn, mx);
}`;

// Final reduction step: (min.xy, size.zw) with the grid's padding applied.
export const FRAG_SIM_BBOX = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
uniform int uFirst;
uniform float uPad;
out vec4 frag;
void main() {
  ivec2 hi = uSrcSize - 1;
  vec4 a = texelFetch(uSrc, clamp(ivec2(0, 0), ivec2(0), hi), 0);
  vec4 b = texelFetch(uSrc, clamp(ivec2(1, 0), ivec2(0), hi), 0);
  vec4 c = texelFetch(uSrc, clamp(ivec2(0, 1), ivec2(0), hi), 0);
  vec4 d = texelFetch(uSrc, clamp(ivec2(1, 1), ivec2(0), hi), 0);
  vec2 mn = vec2(min(min(a.x, b.x), min(c.x, d.x)), min(min(a.y, b.y), min(c.y, d.y)));
  vec2 mx;
  if (uFirst == 1) {
    mx = vec2(max(max(a.x, b.x), max(c.x, d.x)), max(max(a.y, b.y), max(c.y, d.y)));
  } else {
    mx = vec2(max(max(a.z, b.z), max(c.z, d.z)), max(max(a.w, b.w), max(c.w, d.w)));
  }
  vec2 extent = max(mx - mn, vec2(0.0));
  vec2 pad = max(vec2(uPad), extent * 0.02);
  frag = vec4(mn - pad, max(extent + 2.0 * pad, vec2(2.0 * uPad)));
}`;

export const FRAG_SIM_CELL = `#version 300 es
precision highp float;
in vec2 vPos;
out vec4 frag;
void main() {
  frag = vec4(1.0, vPos.x, vPos.y, 0.0);
}`;

// One pyramid level: sum the 2x2 children of the next-finer layer.
export const FRAG_SIM_PYRAMID = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uPyr;
uniform int uSrcLevel;
uniform ivec2 uSrcSize;
out vec4 frag;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2;
  ivec2 hi = uSrcSize - 1;
  vec4 a = texelFetch(uPyr, ivec3(clamp(base, ivec2(0), hi), uSrcLevel), 0);
  vec4 b = texelFetch(uPyr, ivec3(clamp(base + ivec2(1, 0), ivec2(0), hi), uSrcLevel), 0);
  vec4 c = texelFetch(uPyr, ivec3(clamp(base + ivec2(0, 1), ivec2(0), hi), uSrcLevel), 0);
  vec4 d = texelFetch(uPyr, ivec3(clamp(base + ivec2(1, 1), ivec2(0), hi), uSrcLevel), 0);
  frag = a + b + c + d;
}`;

// Collision splat: `collision.rs`'s short-range term — for bodies closer than
// `uRadius`, add `delta * ((R - d) / d) * 0.25`. Linear in the neighbour set,
// so additive blending reproduces the exact sum.
export const VERT_SIM_COLLIDE = `#version 300 es
layout(location = 0) in vec2 aCorner;
uniform sampler2D uState;
uniform sampler2D uBBox;
uniform float uTW;
uniform float uRadius;
out vec2 vWorld;
out vec2 vCenter;
void main() {
  int i = gl_InstanceID;
  ivec2 t = ivec2(i % int(uTW), i / int(uTW));
  vec2 c = texelFetch(uState, t, 0).xy;
  vec4 bb = texelFetch(uBBox, ivec2(0, 0), 0);
  vCenter = c;
  vWorld = c + aCorner * uRadius;
  vec2 uv = (vWorld - bb.xy) / max(bb.zw, vec2(1.0));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FRAG_SIM_COLLIDE = `#version 300 es
precision highp float;
uniform float uRadius;
in vec2 vWorld;
in vec2 vCenter;
out vec4 frag;
void main() {
  vec2 delta = vWorld - vCenter;
  float dist = max(length(delta), 1.0);
  if (dist > uRadius) discard;
  float overlap = (uRadius - dist) / dist;
  frag = vec4(delta * overlap * ${COLLISION_STRENGTH.toFixed(2)}, 0.0, 1.0);
}`;

// Integrate pass, matching d3-force's tick: alpha-scaled repulsion and
// collision impulses, then link springs from predicted endpoint positions
// (`position + velocity`, alpha-scaled, degree split by the other endpoint's
// share), then velocity decay, the forceCenter position shift, and the
// position step. The CPU engine runs the link pass sequentially; this pass
// evaluates every incident edge from the same pre-link state, which is the
// parallel form of the same impulses.
export const FRAG_SIM_INTEGRATE = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2D uState;
uniform sampler2D uMeta;    // r = node degree
uniform sampler2D uNbr;     // CSR neighbour indices
uniform sampler2D uOff;     // CSR row offsets
uniform sampler2DArray uPyrA;
uniform sampler2DArray uPyrB;
uniform sampler2D uCollide;
uniform sampler2D uBBox;
uniform float uNbrTW;
uniform float uOffTW;
uniform float uTW;
uniform vec2 uGrid;
uniform int uLevels;
uniform float uRepulsion;
uniform float uTheta2;
uniform float uSpringLength;
uniform float uSpringStrength;
uniform float uGravity;
uniform float uVelocityDecay;
uniform float uDt;
uniform float uAlpha;
uniform vec2 uCenter;
uniform int uPinIndex;
uniform vec2 uPinPos;
out vec4 frag;

const int STACK_SIZE = 32;
const int MAX_NODES = 512;

void main() {
  ivec2 st = ivec2(gl_FragCoord.xy);
  int i = st.y * int(uTW) + st.x;
  if (i == uPinIndex) {
    frag = vec4(uPinPos, 0.0, 0.0);
    return;
  }
  vec4 s = texelFetch(uState, st, 0);
  vec2 p = s.xy;
  vec4 bb = texelFetch(uBBox, ivec2(0, 0), 0);
  vec2 bboxMin = bb.xy;
  vec2 bboxSize = max(bb.zw, vec2(1.0));
  float deg = max(texelFetch(uMeta, st, 0).r, 1.0);

  // Link impulse along every incident edge, weighted by the degree split and
  // measured from raw positions. The CPU reference uses predicted endpoints;
  // this parallel pass omits the velocity term so the explicit step is stable.
  vec2 force = vec2(0.0);
  int offA = int(texelFetch(uOff, ivec2(i % int(uOffTW), i / int(uOffTW)), 0).x);
  int i1 = i + 1;
  int offB = int(texelFetch(uOff, ivec2(i1 % int(uOffTW), i1 / int(uOffTW)), 0).x);
  for (int k = offA; k < offB; k++) {
    int d = int(texelFetch(uNbr, ivec2(k % int(uNbrTW), k / int(uNbrTW)), 0).x);
    ivec2 dt2 = ivec2(d % int(uTW), d / int(uTW));
    vec4 sn = texelFetch(uState, dt2, 0);
    float ddeg = max(texelFetch(uMeta, dt2, 0).r, 1.0);
    vec2 delta = p - sn.xy;
    float dist = max(length(delta), 1e-4);
    float bias = ddeg / (deg + ddeg);
    float linkS = uSpringStrength;
    force += (-linkS * bias * (dist - uSpringLength) / dist) * delta;
  }

  // Barnes-Hut over the cell hierarchy: depth-first descent from the root
  // cells, accepting a cell when it subtends a small enough angle
  // (size^2 < theta^2 * d^2) and refining into its four children otherwise.
  // The walk starts at the coarsest level, so every other body is visited
  // exactly once — one level's cells are never counted on top of a finer
  // level's, which is what a per-level "ring" gather gets wrong.
  vec2 rep = vec2(0.0);
  vec2 baseCell = bboxSize / uGrid;
  ivec2 own0 = clamp(
    ivec2(floor((p - bboxMin) / max(baseCell, vec2(1e-6)))),
    ivec2(0),
    ivec2(int(uGrid.x) - 1, int(uGrid.y) - 1));

  ivec2 cellStack[STACK_SIZE];
  int levelStack[STACK_SIZE];
  int top = 0;
  int rootLevel = uLevels - 1;
  ivec2 rootGrid = ivec2(max(vec2(1.0), uGrid / exp2(float(rootLevel))));
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      if (x < rootGrid.x && y < rootGrid.y && top < STACK_SIZE) {
        cellStack[top] = ivec2(x, y);
        levelStack[top] = rootLevel;
        top++;
      }
    }
  }

  int guard = 0;
  while (top > 0 && guard < MAX_NODES) {
    guard++;
    top--;
    int lev = levelStack[top];
    ivec2 cell = cellStack[top];
    vec2 gridL = max(vec2(1.0), uGrid / exp2(float(lev)));
    vec2 cellSize = bboxSize / gridL;
    vec4 agg = (lev % 2 == 0)
      ? texelFetch(uPyrA, ivec3(cell, lev), 0)
      : texelFetch(uPyrB, ivec3(cell, lev), 0);
    float m = agg.x;
    vec2 sum = agg.yz;
    bool selfCell = (lev == 0 && cell == own0);
    if (selfCell) {
      m -= 1.0;
      sum -= p;
    }
    if (m > 0.0) {
      vec2 com = sum / m;
      vec2 delta = p - com;
      float dist2 = dot(delta, delta);
      float d2 = dist2 < ${DISTANCE_MIN_SQUARED.toFixed(1)}
        ? sqrt(${DISTANCE_MIN_SQUARED.toFixed(1)} * max(dist2, 1e-6))
        : dist2;
      float size2 = max(cellSize.x, cellSize.y) * max(cellSize.x, cellSize.y);
      if (lev == 0 || size2 < uTheta2 * dist2) {
        rep += uRepulsion * m / d2 * delta;
      } else {
        for (int cy = 0; cy < 2; cy++) {
          for (int cx = 0; cx < 2; cx++) {
            if (top < STACK_SIZE) {
              cellStack[top] = cell * 2 + ivec2(cx, cy);
              levelStack[top] = lev - 1;
              top++;
            }
          }
        }
      }
    }
  }

  vec2 uv = (p - bboxMin) / bboxSize;
  vec2 collide = texture(uCollide, uv).xy;

  // Obsidian forceX/forceY pull each node toward the centre; collision is a
  // constant pass, not alpha-scaled. Damping retains 60% by default.
  vec2 v = s.zw + rep * uAlpha + collide;
  v += force * uAlpha;
  v += (uCenter - p) * uGravity * uAlpha;
  v *= 1.0 - uVelocityDecay;
  frag = vec4(p + v * uDt, v);
}`;

export const VERT_SIM_QUAD = `#version 300 es
layout(location = 0) in vec2 aCorner;
void main() {
  gl_Position = vec4(aCorner, 0.0, 1.0);
}`;

export const VERT_SCENE_TEX = `#version 300 es
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uMaxPointCss;
uniform float uHasHover;
layout(location = 3) in float aSize;
layout(location = 4) in float aAlpha;
uniform sampler2D uPositions;
uniform float uPositionsW;
out vec3 vColor;
out float vFlag;
out float vSize;
out float vRing;
out float vAlpha;
void main() {
  ${NODE_TO_CLIP}
  float psize = min(${NODE_PSIZE}, uMaxPointCss);
  float ring = uHasHover > 0.5 && aFlag > 0.5 && aFlag < 1.5
    ? max(1.0, sqrt(uScale))
    : 0.0;
  gl_PointSize = (psize + 2.0 * ring) * uDpr + (ring > 0.0 ? 1.0 : 0.0);
  vColor = aColor;
  vFlag = aFlag;
  vSize = psize;
  vRing = ring;
  vAlpha = aAlpha;
}`;

export const VERT_PICK_TEX = `#version 300 es
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uMaxPointCss;
layout(location = 3) in float aSize;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vId;
out float vSize;
void main() {
  ${NODE_TO_CLIP}
  float psize = min(${NODE_PSIZE}, uMaxPointCss);
  gl_PointSize = (psize + 6.0) * uDpr;
  vId = float(gl_VertexID);
  vSize = psize + 6.0;
}`;
