// GLSL source strings for the note-link graph renderer (WebGL2, GLSL ES 300).
//
// Pure data — no logic. Consumed by programs.ts (compilation/linking) and the
// GraphRenderer's per-program setup. Split out of renderer.ts per ADR-043.
//
// Frustum culling is done in clip space inside the vertex shaders: each
// vertex is already transformed to clip coordinates (uResolution = viewport),
// so a vertex whose center projects outside ±(1 + margin) is pushed to a
// fixed off-screen position and the rasterizer clips the whole primitive.
// Off-screen nodes/edges/arrows then cost one vertex shader invocation but no
// fragment work — the 25k-node zoomed-in case stops shading everything.

// Push target for culled vertices (x,y outside clip, z inside, w=1 keeps NDC).
const CULL_POS = "vec4(2.0, 2.0, 0.0, 1.0)";

// Drawn node radius in CSS px. Obsidian's `getSize()` is the circle **radius**
// (`drawCircle(100,100,100)` scaled by `c/100 * nodeScale`), so the screen
// radius is `c * sqrt(scale)` under `nodeScale = 1/sqrt(scale)`. There is no
// upper cap — instanced quads scale smoothly at any zoom level, and 0.375 px
// radius (0.75 px diameter) keeps overview nodes rasterizable.
function nodeRadiusCss(sizeExpr: string): string {
  return `max(0.375, ${sizeExpr} * sqrt(max(uScale, 0.001)) * uNodeSizeMult)`;
}
const NODE_RADIUS_CSS = nodeRadiusCss("aSize");

export const VERT_SCENE = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aPos;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aFlag;
layout(location = 4) in float aSize;
layout(location = 5) in float aAlpha;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uHoverFade;
uniform float uPass;
uniform float uOverviewDensity;
out vec2 vLocal;
out float vRadiusDev;
out float vRingDev;
out vec3 vColor;
out float vFlag;
out float vAlpha;
out float vImportance;
void main() {
  if (uPass >= -0.5) {
    if (uPass < 0.5 && aFlag >= 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 0.5 && uPass < 1.5 && aFlag < 1.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 1.5 && (aFlag < 0.5 || aFlag >= 1.5)) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  vec2 screenCenter = aPos * uScale + uOffset;
  float radiusCss = ${NODE_RADIUS_CSS};
  float imp = clamp((aSize - 8.0) / 14.0, 0.0, 1.0);
  if (uOverviewDensity > 0.001 && aFlag < 0.5) {
    radiusCss = max(0.35, radiusCss * mix(1.0, mix(0.55, 1.12, imp), uOverviewDensity));
  }
  bool isHovered = aFlag > 0.5 && aFlag < 1.5;
  // Obsidian strokes the highlighted node's ring with lineStyle(E) on a path of
  // radius c + E/2, so the band runs from the disc edge (c) outward to c + E.
  float ringCss = (uHoverFade > 0.001 && isHovered)
    ? max(1.0, sqrt(uScale))
    : 0.0;
  float halfExtent = radiusCss + ringCss + (1.0 / max(uDpr, 1.0));
  vec2 centerClip = (screenCenter / uResolution) * 2.0 - 1.0;
  centerClip.y = -centerClip.y;
  vec2 hull = 1.0 + (halfExtent * 2.0) / uResolution;
  if (centerClip.x < -hull.x || centerClip.x > hull.x || centerClip.y < -hull.y || centerClip.y > hull.y) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 screen = screenCenter + aCorner * halfExtent;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vLocal = aCorner * halfExtent * uDpr;
  vRadiusDev = radiusCss * uDpr;
  vRingDev = ringCss * uDpr;
  vColor = aColor;
  vFlag = aFlag;
  vAlpha = aAlpha;
  vImportance = imp;
}`;

export const FRAG_NODE = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vRadiusDev;
in float vRingDev;
in vec3 vColor;
in float vFlag;
in float vAlpha;
in float vImportance;
uniform float uHoverFade;
uniform float uOverviewDensity;
uniform vec3 uAccent;
uniform vec3 uRing;
out vec4 frag;

void main() {
  float dist = length(vLocal);
  float fillA = clamp(vRadiusDev - dist + 0.5, 0.0, 1.0);
  float ringHalf = vRingDev * 0.5;
  float ringRaw = vRingDev > 0.0
    ? clamp(ringHalf - abs(dist - (vRadiusDev + ringHalf)) + 0.5, 0.0, 1.0)
    : 0.0;
  float isHovered = (vFlag > 0.5 && vFlag < 1.5) ? 1.0 : 0.0;
  float ringA = ringRaw * mix(1.0, uHoverFade, isHovered);
  float shapeA = max(fillA, ringA);
  if (shapeA <= 0.001) discard;
  float a = shapeA * vAlpha;
  vec3 col = vColor;
  if (vFlag < 0.5) {
    float starAlpha = mix(1.0, mix(0.36, 1.0, vImportance), uOverviewDensity);
    a = shapeA * vAlpha * starAlpha * mix(1.0, 0.20, uHoverFade);
  } else if (vFlag < 1.5) {
    a = shapeA * mix(vAlpha, 1.0, uHoverFade);
    col = mix(vColor, mix(uAccent, uRing, ringA), uHoverFade);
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
layout(location = 6) in float aEdgeDup;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHoverFade;
uniform float uLineSizeMult;
uniform float uPass;
uniform float uTransitingAlpha;
out float vEdgeFlag;
out float vFolderEdge;
out float vEdgeReveal;
out float vCrossDev;
out float vHalfWDev;
out float vTransiting;
void main() {
  if (uPass >= -0.5) {
    if (uPass < 0.5 && aEdgeFlag >= 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 0.5 && aEdgeFlag < 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  if (aEdgeDup > 0.5) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 sA = aEndpoints.xy * uScale + uOffset;
  vec2 sB = aEndpoints.zw * uScale + uOffset;
  vec2 dir = sB - sA;
  float len = length(dir);
  bool hovered = uHoverFade > 0.001 && aEdgeFlag > 0.5;
  if (!hovered && len < 1.5) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  // Analytic 1 px cross-axis AA: expand the quad by +1 device px so the AA
  // falloff never clips at the quad boundary.
  float wCss = max(0.5, uLineSizeMult);
  float halfWDev = max(0.5, wCss * uDpr * 0.5);
  float halfWCss = (halfWDev + 1.0) / max(uDpr, 1.0);
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * halfWCss);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Trivial-reject the WHOLE edge, never single vertices.
  vec2 hull = 1.0 + (halfWCss * 2.0 + 4.0) / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  bool bothOutside =
    (abs(cA.x) > 1.15 || abs(cA.y) > 1.15) &&
    (abs(cB.x) > 1.15 || abs(cB.y) > 1.15);
  if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y) ||
             (!hovered && bothOutside && uTransitingAlpha <= 0.001)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vEdgeFlag = aEdgeFlag;
  vFolderEdge = aFolderEdge;
  vEdgeReveal = aReveal;
  vCrossDev = aCorner.y * (halfWDev + 1.0);
  vHalfWDev = halfWDev;
  vTransiting = (!hovered && bothOutside) ? 1.0 : 0.0;
}`;

// GPU path: edges carry only (nodeA, nodeB) indices; endpoint positions are
// fetched from the RG32F positions texture via texelFetch (core GLSL ES 3.00).
export const VERT_EDGE_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aEdgeNodes; // nodeA, nodeB indices (instance)
layout(location = 3) in float aEdgeFlag;
layout(location = 4) in float aFolderEdge;
layout(location = 5) in float aReveal;
layout(location = 6) in float aEdgeDup;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uHoverFade;
uniform float uLineSizeMult;
uniform float uPass;
uniform float uTransitingAlpha;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vEdgeFlag;
out float vFolderEdge;
out float vEdgeReveal;
out float vCrossDev;
out float vHalfWDev;
out float vTransiting;
void main() {
  if (uPass >= -0.5) {
    if (uPass < 0.5 && aEdgeFlag >= 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 0.5 && aEdgeFlag < 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  if (aEdgeDup > 0.5) {
    gl_Position = ${CULL_POS};
    return;
  }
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
  bool hovered = uHoverFade > 0.001 && aEdgeFlag > 0.5;
  if (!hovered && len < 1.5) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 n = len > 0.0 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  // Analytic 1 px cross-axis AA: expand the quad by +1 device px so the AA
  // falloff never clips at the quad boundary.
  float wCss = max(0.5, uLineSizeMult);
  float halfWDev = max(0.5, wCss * uDpr * 0.5);
  float halfWCss = (halfWDev + 1.0) / max(uDpr, 1.0);
  vec2 base = mix(sA, sB, (aCorner.x + 1.0) * 0.5);
  vec2 screen = base + n * (aCorner.y * halfWCss);
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  // Trivial-reject the WHOLE edge, never single vertices.
  vec2 hull = 1.0 + (halfWCss * 2.0 + 4.0) / uResolution;
  vec2 cA = (sA / uResolution) * 2.0 - 1.0;
  vec2 cB = (sB / uResolution) * 2.0 - 1.0;
  bool bothOutside =
    (abs(cA.x) > 1.15 || abs(cA.y) > 1.15) &&
    (abs(cB.x) > 1.15 || abs(cB.y) > 1.15);
  if ((cA.x < -hull.x && cB.x < -hull.x) || (cA.x > hull.x && cB.x > hull.x) ||
             (cA.y < -hull.y && cB.y < -hull.y) || (cA.y > hull.y && cB.y > hull.y) ||
             (!hovered && bothOutside && uTransitingAlpha <= 0.001)) {
    gl_Position = ${CULL_POS};
  } else {
    gl_Position = vec4(clip, 0.0, 1.0);
  }
  vEdgeFlag = aEdgeFlag;
  vFolderEdge = aFolderEdge;
  vEdgeReveal = aReveal;
  vCrossDev = aCorner.y * (halfWDev + 1.0);
  vHalfWDev = halfWDev;
  vTransiting = (!hovered && bothOutside) ? 1.0 : 0.0;
}`;

export const FRAG_EDGE = `#version 300 es
precision highp float;
in float vEdgeFlag;
in float vFolderEdge;
in float vEdgeReveal;
in float vCrossDev;
in float vHalfWDev;
in float vTransiting;
uniform float uHoverFade;
uniform float uEdgeRestAlpha;
uniform float uTransitingAlpha;
uniform vec3 uEdgeColor;
uniform vec3 uEdgeAccent;
// Ink budget for the hover highlight. A light canvas needs far less than dark.
uniform float uHoverInk;
out vec4 frag;
void main() {
  float aa = clamp(vHalfWDev - abs(vCrossDev) + 0.5, 0.0, 1.0);
  if (aa <= 0.001) discard;
  float baseA = uEdgeRestAlpha;
  float a;
  vec3 col;
  if (vEdgeFlag >= 0.5) {
    a = mix(baseA, uHoverInk, uHoverFade);
    col = mix(uEdgeColor, uEdgeAccent, uHoverFade);
  } else {
    a = mix(baseA, min(baseA, 0.20), uHoverFade);
    col = uEdgeColor;
  }
  a *= mix(1.0, 0.7, vFolderEdge);
  a *= mix(1.0, uTransitingAlpha, vTransiting);
  a *= clamp(vEdgeReveal, 0.0, 1.0) * aa;
  frag = vec4(col * a, a);
}`;

export const VERT_ARROW = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
out float vEdgeReveal;
out float vEdgeFlag;
void main() {
  // CPU-baked arrowheads already skip unrevealed edges at build time.
  vEdgeReveal = 1.0;
  vEdgeFlag = 0.0;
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
layout(location = 3) in float aEdgeFlag;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uPass;
uniform sampler2D uPositions;
uniform float uPositionsW;
out float vEdgeReveal;
out float vEdgeFlag;
void main() {
  if (uPass >= -0.5) {
    if (uPass < 0.5 && aEdgeFlag >= 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 0.5 && aEdgeFlag < 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  vEdgeReveal = aReveal;
  vEdgeFlag = aEdgeFlag;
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
  float screenR = ${nodeRadiusCss("8.0")};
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
in float vEdgeFlag;
uniform float uArrowBaseAlpha;
uniform float uHoverFade;
uniform float uHoverInk;
uniform vec3 uEdgeColor;
uniform vec3 uEdgeAccent;
out vec4 frag;
void main() {
  float a;
  vec3 col;
  if (vEdgeFlag >= 0.5) {
    a = mix(uArrowBaseAlpha, uHoverInk, uHoverFade);
    col = mix(uEdgeColor, uEdgeAccent, uHoverFade);
  } else {
    a = uArrowBaseAlpha * mix(1.0, 0.20, uHoverFade);
    col = uEdgeColor;
  }
  a *= clamp(vEdgeReveal, 0.0, 1.0);
  if (a <= 0.001) discard;
  frag = vec4(col * a, a);
}`;

export const VERT_SCENE_TEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aFlag;
layout(location = 4) in float aSize;
layout(location = 5) in float aAlpha;
uniform vec2 uResolution;
uniform float uScale;
uniform vec2 uOffset;
uniform float uDpr;
uniform float uNodeSizeMult;
uniform float uHoverFade;
uniform float uPass;
uniform float uOverviewDensity;
uniform sampler2D uPositions;
uniform float uPositionsW;
out vec2 vLocal;
out float vRadiusDev;
out float vRingDev;
out vec3 vColor;
out float vFlag;
out float vAlpha;
out float vImportance;
void main() {
  if (uPass >= -0.5) {
    if (uPass < 0.5 && aFlag >= 0.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 0.5 && uPass < 1.5 && aFlag < 1.5) {
      gl_Position = ${CULL_POS};
      return;
    }
    if (uPass >= 1.5 && (aFlag < 0.5 || aFlag >= 1.5)) {
      gl_Position = ${CULL_POS};
      return;
    }
  }
  int w = max(int(uPositionsW), 1);
  vec2 centerWorld = texelFetch(uPositions, ivec2(gl_InstanceID % w, gl_InstanceID / w), 0).xy;
  vec2 screenCenter = centerWorld * uScale + uOffset;
  float radiusCss = ${NODE_RADIUS_CSS};
  float imp = clamp((aSize - 8.0) / 14.0, 0.0, 1.0);
  if (uOverviewDensity > 0.001 && aFlag < 0.5) {
    radiusCss = max(0.35, radiusCss * mix(1.0, mix(0.55, 1.12, imp), uOverviewDensity));
  }
  bool isHovered = aFlag > 0.5 && aFlag < 1.5;
  float ringCss = (uHoverFade > 0.001 && isHovered)
    ? max(1.0, sqrt(uScale))
    : 0.0;
  float halfExtent = radiusCss + ringCss + (1.0 / max(uDpr, 1.0));
  vec2 centerClip = (screenCenter / uResolution) * 2.0 - 1.0;
  centerClip.y = -centerClip.y;
  vec2 hull = 1.0 + (halfExtent * 2.0) / uResolution;
  if (centerClip.x < -hull.x || centerClip.x > hull.x || centerClip.y < -hull.y || centerClip.y > hull.y) {
    gl_Position = ${CULL_POS};
    return;
  }
  vec2 screen = screenCenter + aCorner * halfExtent;
  vec2 clip = (screen / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vLocal = aCorner * halfExtent * uDpr;
  vRadiusDev = radiusCss * uDpr;
  vRingDev = ringCss * uDpr;
  vColor = aColor;
  vFlag = aFlag;
  vAlpha = aAlpha;
  vImportance = imp;
}`;
