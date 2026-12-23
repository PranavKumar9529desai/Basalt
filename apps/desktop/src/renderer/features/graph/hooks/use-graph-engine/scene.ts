//! WebGL2 renderer construction and the resize observer that keeps the
//! drawing-buffer size in sync with the CSS box (devicePixelRatio-aware).

import { GraphRenderer } from "@workspace/graph";
import type { EngineContext } from "./context";
import { buildColorContext } from "./colorContext";
import { applyTimelapseReveal } from "./reveal";
import {
  buildAlphaArray,
  buildColorArray,
  readThemeColors,
} from "../../lib/themeColors";

/**
 * Build a fresh `GraphRenderer` for `glCanvas`, wiring the current theme
 * colors onto it.
 */
function createRenderer(
  ctx: EngineContext,
  glCanvas: HTMLCanvasElement,
): GraphRenderer {
  const renderer = new GraphRenderer(glCanvas);
  ctx.rendererRef.current = renderer;
  const tc = ctx.themeColorsRef.current;
  renderer.setEdgeColor(tc.edge);
  renderer.setHoverInk(tc.light ? 0.55 : 1);
  renderer.setHoverColors(tc.hoverFill, tc.hoverRing);
  renderer.setHoverFade(ctx.hoverFadeRef.current);
  return renderer;
}

export interface Scene {
  /** Disconnect the resize observer. */
  destroy: () => void;
}

/**
 * Acquire the WebGL2 + overlay-2D contexts, create the renderer, and resize
 * to the current box. Returns `null` when WebGL2 is unavailable (the graph
 * cannot draw at all).
 */
export function initScene(ctx: EngineContext): Scene | null {
  const glCanvas = ctx.glRef.current;
  const labelCanvas = ctx.labelRef.current;
  if (!glCanvas || !labelCanvas) return null;
  const labelCtx = labelCanvas.getContext("2d");
  if (!labelCtx) return null;

  ctx.themeColorsRef.current = readThemeColors();

  let renderer: GraphRenderer;
  try {
    renderer = createRenderer(ctx, glCanvas);
    if (import.meta.env.DEV || __VITE_BENCH__) renderer.enableGpuTimings();
  } catch (err) {
    console.error("[graph] WebGL2 unavailable — graph requires WebGL2", err);
    return null;
  }

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const cssW = glCanvas.clientWidth || 800;
    const cssH = glCanvas.clientHeight || 600;
    (ctx.rendererRef.current ?? renderer).resize(cssW, cssH, dpr);
    const labelScale = Math.max(2, dpr);
    labelCanvas.width = Math.round(cssW * labelScale);
    labelCanvas.height = Math.round(cssH * labelScale);
    labelCtx.setTransform(labelScale, 0, 0, labelScale, 0, 0);
    ctx.dirtyRef.current = true;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(glCanvas);

  return {
    destroy: () => ro.disconnect(),
  };
}

/**
 * WebGL context-loss recovery (ADR-0140 decision 31). Rebuilds GL resources
 * in place and re-uploads every held CPU buffer without remounting the leaf.
 */
export function restoreRendererResources(ctx: EngineContext): boolean {
  const renderer = ctx.rendererRef.current;
  const glCanvas = ctx.glRef.current;
  if (!renderer || !glCanvas || !renderer.needsResourceRebuild()) return false;

  renderer.rebuildResources();

  const tc = ctx.themeColorsRef.current;
  renderer.setEdgeColor(tc.edge);
  renderer.setHoverInk(tc.light ? 0.55 : 1);
  renderer.setHoverColors(tc.hoverFill, tc.hoverRing);
  renderer.setHoverFade(ctx.hoverFadeRef.current);

  const dpr = window.devicePixelRatio || 1;
  renderer.resize(glCanvas.clientWidth || 800, glCanvas.clientHeight || 600, dpr);

  const c = ctx.controls.current;
  renderer.setSizes(ctx.sizesRef.current);
  renderer.setNodeSizeMult(c.nodeSizeMult ?? 1);
  renderer.setLineSizeMult(c.lineSizeMult ?? 1);
  const colorContext = buildColorContext(ctx);
  const map = ctx.activeMapRef.current;
  renderer.setColors(buildColorArray(map, colorContext));
  const baseAlphas = buildAlphaArray(map, colorContext);
  ctx.nodeAlphaBaseRef.current = baseAlphas;
  renderer.setNodeAlphas(baseAlphas);
  renderer.setEdges(
    ctx.activeEdgesRef.current,
    ctx.activeEdgesRef.current.length / 2,
  );
  renderer.setEdgeFolders(ctx.edgeFoldersRef.current);
  renderer.setEdgeDuplicates(ctx.edgeDuplicatesRef.current);
  applyTimelapseReveal(ctx);
  renderer.setFlags(ctx.flagsRef.current);
  ctx.flagsDirtyRef.current = false;
  renderer.setEdgeFlags(ctx.edgeFlagsRef.current);
  ctx.edgeFlagsDirtyRef.current = false;
  renderer.setHasHover(ctx.hoverRef.current >= 0 || ctx.hoverFadeRef.current > 0.002);
  if (ctx.hoverRef.current >= 0) {
    const hitEdges = ctx.activeEdgeAdjRef.current[ctx.hoverRef.current] ?? [];
    const edges = ctx.activeEdgesRef.current;
    const spotEdges = new Uint32Array(hitEdges.length * 2);
    for (let k = 0; k < hitEdges.length; k++) {
      const eIdx = hitEdges[k];
      spotEdges[k * 2] = edges[eIdx * 2];
      spotEdges[k * 2 + 1] = edges[eIdx * 2 + 1];
    }
    renderer.setHoverSpotlight?.(spotEdges);
    renderer.setNodeSpotlight?.(
      ctx.hoverRef.current,
      ctx.activeAdjRef.current[ctx.hoverRef.current] ?? null,
    );
  } else {
    renderer.setHoverSpotlight?.(new Uint32Array(0));
    renderer.setNodeSpotlight?.(-1, null);
  }
  const frame = ctx.frameRef.current;
  if (frame) renderer.setPositions(frame.positions);
  ctx.lastArrowFrameRef.current = null;
  ctx.dirtyRef.current = true;
  return true;
}
