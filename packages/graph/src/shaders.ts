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

// Push target for culled vertices (x,y outside clip, z inside, w=1 keeps NDC).
const CULL_POS = "vec4(2.0, 2.0, 0.0, 1.0)";

const NODE_TO_CLIP = `
  int w = int(uPositionsW);
  vec2 aPos = texelFetch(uPositions, ivec2(gl_VertexID % w, gl_VertexID / w), 0).xy;
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  vec2 hull = 1.0 + 30.0 / uResolution;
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
layout(location = 3) in float aSize;
layout(location = 4) in float aFolder;
out vec3 vColor;
out float vFlag;
out float vFolder;
out float vSize;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Cull nodes whose glyph cannot touch the viewport. Margin = max node
  // glyph extent in clip units (22 * dpr device px -> 22 / uResolution).
  vec2 hull = 1.0 + 30.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  // CSS px diameter (pre-DPR). 2.0px minimum keeps every node visible even at
  // full-vault overview zoom; the fragment shader's alpha dimming handles the
  // "unrelated nodes recede" effect without needing vertex-side size changes.
  float pscale = inversesqrt(max(uScale, 0.0001));
  float psize = clamp(aSize * pscale * uNodeSizeMult, 2.5, 32.0);
  gl_PointSize = psize * uDpr;
  vColor = aColor;
  vFlag = aFlag;
  vFolder = aFolder;
  vSize = psize;
}`;

export const FRAG_POINTS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vFlag;
in float vFolder;
in float vSize;
uniform float uHasHover;
uniform vec3 uAccent;
uniform vec3 uRing;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Node mask from the pre-rendered sprite (Pixi/Obsidian technique): a
  // solid disc with a short AA ramp at the rim.
  float disc = texture(uSprite, gl_PointCoord).r;
  float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
  // Folders carry the same hue as notes, differentiated by WEIGHT only: a
  // hollow ring reads as a container. Below 8px the ring is sub-pixel mush,
  // so small folders fall back to a dimmed solid disc of the same color.
  float ring = smoothstep(0.58, 0.76, r) * (1.0 - smoothstep(0.88, 1.0, r));
  float folder = mix(disc * 0.55, ring, step(8.0, vSize));
  float a = mix(disc, folder, vFolder);
  vec3 col = vColor;
  if (uHasHover > 0.5) {
    if (vFlag < 0.5) {
      // Unrelated nodes recede cleanly as discrete background stars
      a *= 0.15;
    } else if (vFlag < 1.5) {
      // Hovered node: accent fill + bright ring hugging node edge
      a = mix(a, disc, vFolder);
      col = r > 0.82 ? uRing : uAccent;
    } else {
      // Connected neighbors: brightened with accent hue
      a = mix(a, disc, vFolder);
      col = mix(vColor, uAccent, 0.45);
    }
  }
  frag = vec4(col * a, a);
}`;

// CPU path: endpoint positions are gathered on the CPU each frame and
// uploaded as per-edge vec4 attributes.
export const VERT_EDGE = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEndpoints; // ax, ay, bx, by (world space)
layout(location = 2) in float aWeight;
layout(location = 3) in float aEdgeFlag;
layout(location = 4) in float aFolderEdge;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHasHover;
uniform float uLineSizeMult;
out float vWeight;
out float vEdgeFlag;
out float vEdgeAlpha;
out float vFolderEdge;
void main() {
  vec2 sA = aEndpoints.xy * uScale + uOffset;
  vec2 sB = aEndpoints.zw * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  float wpx = clamp(1.0 + 0.35 * aWeight, 1.0, 2.2) * uDpr * uLineSizeMult;
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (hovered) wpx *= 1.7;
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Smooth opacity fade for sub-pixel edges: fades 0->1 over 0.5-4px screen
  // length (cosmograph linkVisibilityDistanceRange approach). Edges at overview
  // zoom fade gracefully instead of spiky starburst.
  // Global fade on zoom-out: at the 25k overview scale hundreds of edges
  // overlap per pixel; compose them to a quiet dim network instead of mud.
  // Full alpha once edges are individually legible (uScale >= ~0.35).
  float edgeAlpha = smoothstep(0.5, 4.0, len) * smoothstep(0.03, 0.35, uScale);
  // Trivial-reject the WHOLE edge, never single vertices: pushing one vertex
  // of a straddling edge to CULL_POS stretches the quad toward that corner
  // (the "oversized edges flying to the top-right" artifact). Only when both
  // endpoints sit outside the same hull side is the segment guaranteed
  // invisible; anything that may cross the viewport emits real clip coords
  // and the rasterizer clips the visible part.
  vec2 hull = 1.0 + 4.0 / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  if (!hovered && edgeAlpha <= 0.0) {
    gl_Position = ${CULL_POS};
  } else if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vWeight = aWeight;
  vEdgeFlag = aEdgeFlag;
  vEdgeAlpha = edgeAlpha;
  vFolderEdge = aFolderEdge;
}`;

// GPU path: edges carry only (nodeA, nodeB) indices; endpoint positions are
// fetched from the RG32F positions texture via texelFetch (core GLSL ES 3.00 —
// unlike EXT_texture_buffer/samplerBuffer, which the WebKitGL compiler
// rejects). This removes the O(E) CPU endpoint gather + 400KB/frame upload:
// the node-index buffer is static and the only per-frame change is the
// positions texture (uploaded from the same array the node path already sends).
export const VERT_EDGE_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aEdgeNodes; // nodeA, nodeB indices (instance)
layout(location = 2) in float aWeight;
layout(location = 3) in float aEdgeFlag;
layout(location = 4) in float aFolderEdge;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHasHover;
uniform float uLineSizeMult;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vWeight;
out float vEdgeFlag;
out float vEdgeAlpha;
out float vFolderEdge;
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
  float wpx = clamp(1.0 + 0.35 * aWeight, 1.0, 2.2) * uDpr * uLineSizeMult;
  bool hovered = uHasHover > 0.5 && aEdgeFlag > 0.5;
  if (hovered) wpx *= 1.7;
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * wpx * 0.5);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Global fade on zoom-out: at the 25k overview scale hundreds of edges
  // overlap per pixel; compose them to a quiet dim network instead of mud.
  // Full alpha once edges are individually legible (uScale >= ~0.35).
  float edgeAlpha = smoothstep(0.5, 4.0, len) * smoothstep(0.03, 0.35, uScale);
  // Trivial-reject the WHOLE edge, never single vertices: pushing one vertex
  // of a straddling edge to CULL_POS stretches the quad toward that corner
  // (the "oversized edges flying to the top-right" artifact). Only when both
  // endpoints sit outside the same hull side is the segment guaranteed
  // invisible; anything that may cross the viewport emits real clip coords
  // and the rasterizer clips the visible part.
  vec2 hull = 1.0 + 4.0 / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  if (!hovered && edgeAlpha <= 0.0) {
    gl_Position = ${CULL_POS};
  } else if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vWeight = aWeight;
  vEdgeFlag = aEdgeFlag;
  vEdgeAlpha = edgeAlpha;
  vFolderEdge = aFolderEdge;
}`;

export const FRAG_EDGE = `#version 300 es
precision highp float;
in float vWeight;
in float vEdgeFlag;
in float vEdgeAlpha;
in float vFolderEdge;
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
  // Folder hierarchy edges recede (~30%) so note↔note links stay primary;
  // hovered folder edges brighten relative to their own baseline.
  a *= mix(1.0, 0.7, vFolderEdge);
  // Multiply by smooth edge fade from vertex shader.
  frag = vec4(col * a * vEdgeAlpha, a * vEdgeAlpha);
}`;

export const VERT_ARROW = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Arrow triangles are ~10px; always emit real clip coords and let the
  // rasterizer clip — per-vertex culling would stretch a straddling arrow
  // toward the pushed corner.
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

export const FRAG_ARROW = `#version 300 es
precision mediump float;
uniform vec4 uArrowColor;
out vec4 frag;
void main() {
  frag = vec4(uArrowColor.rgb * uArrowColor.a, uArrowColor.a);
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
layout(location = 3) in float aSize;
out float vId;
void main() {
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  vec2 hull = 1.0 + 30.0 / uResolution;
  if (clip.x < -hull.x || clip.x > hull.x || clip.y < -hull.y || clip.y > hull.y) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  // +4px hit padding so hover is forgiving on small nodes without excessive overlap.
  float pscale = inversesqrt(max(uScale, 0.0001));
  gl_PointSize = (clamp(aSize * pscale * uNodeSizeMult, 2.5, 32.0) + 4.0) * uDpr;
  vId = float(gl_VertexID);
}`;

export const FRAG_PICK = `#version 300 es
precision highp float;
in float vId;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Pick always targets the full bounding disc, not the drawn glyph — a
  // folder's ring has an invisible center hole, and only pixels with
  // alpha >= 0.5 of the sprite (its core) pick, matching the node radius.
  float mask = texture(uSprite, gl_PointCoord).r;
  if (mask < 0.5) discard;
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
// Force accumulation relies on additive blending into an RGBA32F texture
// (requires EXT_float_blend; GraphSim probes it and falls back otherwise).

// Spring pass: one point per directed edge endpoint. Each fragment adds the
// spring force ON the source node FROM the other into uForce's source texel.
export const VERT_SIM_SPRING = `#version 300 es
layout(location = 0) in float aSrc;   // source node index (force applied to it)
layout(location = 1) in float aDst;   // other endpoint index
uniform float uTW;
uniform float uTH;
out float vDst;
void main() {
  int s = int(aSrc);
  ivec2 t = ivec2(s % int(uTW), s / int(uTW));
  gl_Position = vec4(((vec2(t) + 0.5) / vec2(uTW, uTH)) * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vDst = aDst;
}`;

export const FRAG_SIM_SPRING = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform float uTW;
uniform float uTH;
uniform float uSpringLength;
uniform float uSpringStrength;
in float vDst;
out vec4 frag;
void main() {
  ivec2 st = ivec2(gl_FragCoord.xy);
  vec2 pu = texelFetch(uState, st, 0).xy;
  int d = int(vDst);
  ivec2 dt2 = ivec2(d % int(uTW), d / int(uTW));
  vec2 pv = texelFetch(uState, dt2, 0).xy;
  vec2 delta = pu - pv;
  float dist = max(length(delta), 1e-4);
  // Matches ForceGraph::compute_forces: force on u = -k*(dist-L)/dist * (pu-pv)
  float f = -uSpringStrength * (dist - uSpringLength) / dist;
  frag = vec4(f * delta, 0.0, 1.0);
}`;

// Repulsion field pass: one quad per node splat the node's repulsive force
// vector field into uField over its influence disc. Overlapping splats sum
// (additive blend), so the per-node force is the overlap-averaged field —
// an approximation of Barnes-Hut with an exact 1/d^2 kernel inside each disc.
export const VERT_SIM_FIELD = `#version 300 es
layout(location = 0) in vec2 aCorner; // unit quad corner (-1..1)
layout(location = 1) in float aMass;  // per-node, instanced
uniform sampler2D uState;
uniform float uTW;
uniform float uTH;
uniform vec2 uBBoxMin;
uniform vec2 uBBoxSize;
uniform float uRadius;
out vec2 vWorld;
out vec2 vCenter;
out float vMass;
void main() {
  int i = gl_InstanceID;
  ivec2 t = ivec2(i % int(uTW), i / int(uTW));
  vec2 c = texelFetch(uState, t, 0).xy;
  vCenter = c;
  vMass = aMass;
  vWorld = c + aCorner * uRadius;
  vec2 uv = (vWorld - uBBoxMin) / max(uBBoxSize, vec2(1.0));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FRAG_SIM_FIELD = `#version 300 es
precision highp float;
uniform float uRepulsion;
in vec2 vWorld;
in vec2 vCenter;
in float vMass;
out vec4 frag;
void main() {
  vec2 delta = vWorld - vCenter;
  float dist2 = dot(delta, delta) + 1e-6;
  float inv = uRepulsion * vMass / (dist2 * sqrt(dist2));
  frag = vec4(inv * delta, 0.0, 1.0);
}`;

// Integrate pass: fullscreen over the state texture. Combines spring force
// (node-indexed) + repulsion (world-space field sample) + bounded gravity,
// divides by mass, integrates velocity Verlet-style with damping + speed cap,
// and advances position. Same constants as ForceGraph (T5 parity).
export const FRAG_SIM_INTEGRATE = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uMeta;   // r = mass
uniform sampler2D uField;  // repulsion field
uniform sampler2D uNbr;    // CSR neighbor indices (packed in .x)
uniform sampler2D uOff;    // CSR row offsets (packed in .x)
uniform float uNbrTW;
uniform float uOffTW;
uniform float uSpringLength;
uniform float uSpringStrength;
uniform float uTW;
uniform float uTH;
uniform vec2 uBBoxMin;
uniform vec2 uBBoxSize;
uniform float uGravity;
uniform float uDamping;
uniform float uMaxV;
uniform float uDt;
uniform float uAlpha;
uniform vec2 uCenter;
out vec4 frag;
void main() {
  ivec2 st = ivec2(gl_FragCoord.xy);
  int i = st.y * int(uTW) + st.x;
  vec4 s = texelFetch(uState, st, 0);
  float mass = max(texelFetch(uMeta, st, 0).r, 1e-3);
  // Spring force: sum over this node's directed slots (CSR), no blending.
  vec2 force = vec2(0.0);
  int offA = int(texelFetch(uOff, ivec2(i % int(uOffTW), i / int(uOffTW)), 0).x);
  int offB = int(texelFetch(uOff, ivec2((i + 1) % int(uOffTW), (i + 1) / int(uOffTW)), 0).x);
  for (int k = offA; k < offB; k++) {
    int d = int(texelFetch(uNbr, ivec2(k % int(uNbrTW), k / int(uNbrTW)), 0).x);
    ivec2 dt2 = ivec2(d % int(uTW), d / int(uTW));
    vec2 pv = texelFetch(uState, dt2, 0).xy;
    vec2 delta = s.xy - pv;
    float dist = max(length(delta), 1e-4);
    float f = -uSpringStrength * (dist - uSpringLength) / dist;
    force += f * delta;
  }
  vec2 fUv = (s.xy - uBBoxMin) / max(uBBoxSize, vec2(1.0));
  vec2 rep = texture(uField, fUv).xy;
  vec2 toC = uCenter - s.xy;
  float dist = length(toC) + 1e-4;
  float g = min(uGravity * dist, 2.5);
  vec2 acc = (force + rep + g * toC / dist) / mass;
  vec2 v = s.zw * uDamping + acc * (uDt * uAlpha);
  float sp2 = dot(v, v);
  if (sp2 > uMaxV * uMaxV) v *= uMaxV / sqrt(sp2);
  vec2 p = s.xy + v * uDt;
  frag = vec4(p, v);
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
layout(location = 3) in float aSize;
layout(location = 4) in float aFolder;
uniform sampler2D uPositions;
uniform float uPositionsW;
out vec3 vColor;
out float vFlag;
out float vFolder;
out float vSize;
void main() {
  ${NODE_TO_CLIP}
  float pscale = inversesqrt(max(uScale, 0.0001));
  float psize = clamp(aSize * pscale * uNodeSizeMult, 2.5, 32.0);
  gl_PointSize = psize * uDpr;
  vColor = aColor;
  vFlag = aFlag;
  vFolder = aFolder;
  vSize = psize;
}`;

export const VERT_PICK_TEX = `#version 300 es
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
layout(location = 3) in float aSize;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vId;
void main() {
  ${NODE_TO_CLIP}
  float pscale = inversesqrt(max(uScale, 0.0001));
  gl_PointSize = (clamp(aSize * pscale * uNodeSizeMult, 2.5, 32.0) + 4.0) * uDpr;
  vId = float(gl_VertexID);
}`;
