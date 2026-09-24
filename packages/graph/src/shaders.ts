// GLSL source strings for the note-link graph renderer (WebGL2, GLSL ES 300).
//
// Pure data — no logic. Consumed by programs.ts (compilation/linking) and the
// GraphRenderer's per-program setup. Split out of renderer.ts per ADR-038.
//
// Frustum culling is done in clip space inside the vertex shaders: each
// vertex is already transformed to clip coordinates (uResolution = viewport),
// so a vertex whose center projects outside ±(1 + margin) is pushed to a
// fixed off-screen position and the rasterizer clips the whole primitive.
// Off-screen nodes/edges/arrows then cost one vertex shader invocation but no
// fragment work — the 25k-node zoomed-in case stops shading everything.

// Push target for culled vertices (x,y outside clip, z inside, w=1 keeps NDC).
const CULL_POS = "vec4(2.0, 2.0, 0.0, 1.0)";

export const VERT_SCENE = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
layout(location = 3) in float aSize;
layout(location = 4) in float aFolder;
out vec3 vColor;
out float vFlag;
out float vFolder;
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
  vFolder = aFolder;
}`;

export const FRAG_POINTS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vFlag;
in float vFolder;
uniform float uHasHover;
uniform vec3 uAccent;
uniform vec3 uRing;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Node mask from the pre-rendered sprite (Pixi/Obsidian technique): a
  // solid disc with a short AA ramp at the rim. A full gaussian sprite
  // reads as a blurry star with lit quad corners; this stays a crisp circle
  // down to the 2px point-size clamp.
  float mask = texture(uSprite, gl_PointCoord).r;
  vec2 p = abs(gl_PointCoord - vec2(0.5)) * 2.0;
  float square = 1.0 - smoothstep(0.92, 1.0, max(p.x, p.y));
  mask = mix(mask, square, vFolder);
  float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
  float a = mask;
  vec3 col = vColor;
  if (uHasHover > 0.5) {
    if (vFlag < 0.5) {
      // Unrelated nodes recede (Obsidian fades the rest of the vault).
      a = mask * 0.08;
    } else if (vFlag > 1.5) {
      // Hovered node: accent fill + a bright ring hugging the node edge.
      bool ring = mix(r, max(p.x, p.y), vFolder) > 0.84;
      col = ring ? uRing : uAccent;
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
}`;

export const FRAG_EDGE = `#version 300 es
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
layout(location = 3) in float aSize;
layout(location = 4) in float aFolder;
out float vId;
out float vFolder;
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
  vFolder = aFolder;
}`;

export const FRAG_PICK = `#version 300 es
precision highp float;
in float vId;
in float vFolder;
uniform sampler2D uSprite;
out vec4 frag;
void main() {
  // Only the drawn disc picks — the sprite's outer fringe (alpha < 0.5)
  // doesn't grab hover, matching the visible node radius.
  float mask = texture(uSprite, gl_PointCoord).r;
  vec2 p = abs(gl_PointCoord - vec2(0.5)) * 2.0;
  float square = 1.0 - smoothstep(0.92, 1.0, max(p.x, p.y));
  if (mix(mask, square, vFolder) < 0.5) discard;
  // Encode 1-based node ID so node 0 is not (0,0,0) (which is cleared background).
  int id = int(vId) + 1;
  frag = vec4(
    float((id      ) & 0xff) / 255.0,
    float((id >> 8 ) & 0xff) / 255.0,
    float((id >> 16) & 0xff) / 255.0,
    1.0
  );
}`;
