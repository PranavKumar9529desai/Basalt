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
 * colors onto it. Shared by the initial setup and the draw loop's
 * resource-rebuild path (a disposed renderer must be recreated identically).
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
  if (ctx.simRef.current) renderer.setSimSource(ctx.simRef.current);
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

  let renderer: GraphRenderer;
  try {
    renderer = createRenderer(ctx, glCanvas);
    // Per-pass GPU timing is a dev/bench instrument (one query pair per pass
    // per frame). Enabled before `createSim` so the step passes are covered too.
    if (import.meta.env.DEV || __VITE_BENCH__) renderer.enableGpuTimings();
  } catch (err) {
    console.error("[graph] WebGL2 unavailable — graph requires WebGL2", err);
    return null;
  }

  let userOverride: string | null = null;
  try {
    userOverride =
      typeof localStorage !== "undefined"
        ? localStorage.getItem("basalt_graph_engine")
        : null;
  } catch {
    userOverride = null;
  }

  ctx.themeColorsRef.current = readThemeColors();

  // Default to GPU primary; fall back to the WASM worker if unsupported or overridden.
  const preferGpu = userOverride !== "wasm";
  const sim = preferGpu ? renderer.createSim() : null;
  ctx.simRef.current = sim;
  if (sim) renderer.setSimSource(sim);

  if (sim) {
    console.log(
      "%c[Basalt Graph] Simulation Engine: GPU (GraphSim WebGL2 float shader)",
      "background: #ff9800; color: black; font-weight: bold; padding: 2px 6px; border-radius: 3px;",
    );
  } else {
    const reason =
      userOverride === "wasm"
        ? "explicit user override"
        : "WebGL2 float simulation unsupported or software rasterizer on this device";
    console.log(
      `%c[Basalt Graph] Simulation Engine: WASM Worker (Rust Barnes-Hut quadtree) [${reason}]`,
      "background: #4caf50; color: white; font-weight: bold; padding: 2px 6px; border-radius: 3px;",
    );
  }
  console.info(
    "[Basalt Graph] Switch engines in console: localStorage.setItem('basalt_graph_engine', 'wasm' | 'gpu') or localStorage.removeItem('basalt_graph_engine') to restore auto.",
  );
  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const cssW = glCanvas.clientWidth || 800;
    const cssH = glCanvas.clientHeight || 600;
    // Resolve through the ref: after a context-loss restore the renderer
    // instance in this closure is stale and stays unresized.
    (ctx.rendererRef.current ?? renderer).resize(cssW, cssH, dpr);
    // Obsidian rasterizes every Text at resolution 2 regardless of DPR, then
    // samples it linearly. Match that so label glyphs keep the same weight and
    // antialiasing instead of following a 1x display.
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
 * WebGL context-loss recovery (ADR-0140 decision 31, ticket #496). When the
 * restored context reports `needsResourceRebuild()`, rebuild the renderer's
 * GL resources in place, recreate the GPU sim (its textures died with the old
 * context) seeded from the last frame — settled stays settled — and re-upload
 * the cached scene buffers. The leaf stays mounted and no subset rebuild
 * or re-cool is triggered. Returns true when a restore actually happened.
 */
export function restoreRendererResources(ctx: EngineContext): boolean {
  const renderer = ctx.rendererRef.current;
  const glCanvas = ctx.glRef.current;
  if (!renderer || !glCanvas || !renderer.needsResourceRebuild()) return false;

  const wasSim = ctx.simRef.current;
  const wasSettled = wasSim?.settled ?? false;
  wasSim?.dispose();
  ctx.simRef.current = null;

  renderer.rebuildResources();

  const tc = ctx.themeColorsRef.current;
  renderer.setEdgeColor(tc.edge);
  renderer.setHoverInk(tc.light ? 0.55 : 1);
  renderer.setHoverColors(tc.hoverFill, tc.hoverRing);

  const dpr = window.devicePixelRatio || 1;
  renderer.resize(glCanvas.clientWidth || 800, glCanvas.clientHeight || 600, dpr);

  const frame = ctx.frameRef.current;
  if (wasSim) {
    const sim = renderer.createSim();
    if (sim) {
      ctx.simRef.current = sim;
      renderer.setSimSource(sim);
      sim.build(
        ctx.activeMapRef.current.length,
        ctx.activeEdgesRef.current,
        frame?.positions ?? null,
        wasSettled && !!frame,
      );
    }
  }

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
  const isFolderFull = ctx.isFolderRef.current;
  const edges = ctx.activeEdgesRef.current;
  const edgeCount = edges.length / 2;
  const folderEdges = new Float32Array(edgeCount);
  for (let e = 0; e < edgeCount; e++) {
    folderEdges[e] =
      isFolderFull[map[edges[e * 2]]] || isFolderFull[map[edges[e * 2 + 1]]]
        ? 1
        : 0;
  }
  renderer.setEdgeFolders(folderEdges);
  // Node alphas + opaque edge reveal on the fresh buffers (idempotent at rest).
  applyTimelapseReveal(ctx);
  renderer.setFlags(ctx.flagsRef.current);
  ctx.flagsDirtyRef.current = false;
  renderer.setEdgeFlags(ctx.edgeFlagsRef.current);
  ctx.edgeFlagsDirtyRef.current = false;
  renderer.setHasHover(ctx.hoverRef.current >= 0);
  if (frame) renderer.setPositions(frame.positions);
  // Arrowheads rebuild from scratch on the next repaint.
  ctx.lastArrowFrameRef.current = null;
  ctx.dirtyRef.current = true;
  return true;
}
