//! The rAF draw loop: advance the GPU sim, mirror frames into the store,
//! and repaint only when something changed. Idle when nothing changed
//! (dirty flag off) — a settled graph costs zero GPU/CPU work.
//!
//! Per-frame work is gated: GPU position upload + arrow rebuild only run when
//! a NEW sim frame arrived; camera-only frames (pan/zoom, same positions
//! array) just re-render with the new view. Hover hit-testing is GPU picking
//! (renderer.pickNode), so there is no CPU spatial structure to maintain.

import type { EngineContext } from "./context";
import { drawOverlayLabels } from "../../lib/labels";
import { emitGraphFrame } from "../../lib/benchState";
import {
  ARROW_EDGE_CAP,
  ARROW_SCALE_DELTA_THRESHOLD,
  LABEL_CAP,
  LABEL_MIN_SCALE,
  buildArrows,
  toWorld,
} from "../../lib/geometry";
import { advanceCamera, project } from "./camera";

export function shouldSyncLivePositions(
  scale: number,
  textFadeMult: number | undefined,
  hovered: boolean,
  dragging: boolean,
): boolean {
  if (hovered || dragging) return true;
  return Math.log2(Math.max(scale, Number.MIN_VALUE)) + 1 - (textFadeMult ?? 0) > 0.02;
}

export interface DrawLoop {
  destroy: () => void;
}

/** Kick off the rAF loop; returns its cancellation handle. */
export function startDrawLoop(ctx: EngineContext): DrawLoop {
  const glCanvas = ctx.glRef.current;
  const labelCanvas = ctx.labelRef.current;
  const labelCtx = labelCanvas?.getContext("2d");
  let raf = 0;

  // Cache of the positions array last uploaded to the GPU, so camera-only
  // frames skip the O(E) endpoint gather + upload entirely.
  let lastUploadedP: Float32Array | null = null;
  // CPU-mirror readback stays throttled while labels are hidden, then becomes
  // frame-synchronous while labels or drag interaction need live positions.
  let lastCpuReadAt = 0;
  let lastReadSettled = false;
  let lastShowArrows = false;

  /** Advance the GPU sim one step and mirror the result into ctx.frameRef. */
  const pumpSim = () => {
    const sim = ctx.simRef.current;
    if (!sim || !sim.ready || sim.settled || ctx.syntheticRef.current) return;
    const useSimTex = !!ctx.rendererRef.current?.usesSimTexture;

    sim.step();
    const now = performance.now();
    let p = ctx.frameRef.current?.positions ?? null;
    if (!useSimTex) {
      if (now - lastCpuReadAt > 150 || (sim.settled && !lastReadSettled)) {
        p = sim.readPositions();
        lastCpuReadAt = now;
        lastReadSettled = sim.settled;
      }
    } else if (
      !ctx.frameRef.current ||
      ctx.frameRef.current.nodeCount !== ctx.activeMapRef.current.length
    ) {
      // One CPU mirror read to seed labels/fit; nothing per-frame. The
      // per-frame positions path is the sim state texture, not this.
      p = sim.readPositions();
    }
    if (p) {
      // Same positions array (sim-texture path between seed and settle):
      // mutate alpha in place so the frame object keeps its identity —
      // identity-based caches (arrow rebuild, last-uploaded) must not
      // invalidate every frame.
      const cur = ctx.frameRef.current;
      if (cur && cur.positions === p) {
        cur.alpha = sim.alphaValue;
        emitGraphFrame(cur);
      } else {
        ctx.frameRef.current = {
          positions: p,
          nodeCount: ctx.activeMapRef.current.length,
          alpha: sim.alphaValue,
        };
        emitGraphFrame(ctx.frameRef.current);
      }
    }
    ctx.dirtyRef.current = true;
  };

  /** Settled GPU sim: one CPU mirror read for labels/grid/arrows, then stop. */
  const collectSettledFrame = () => {
    const sim = ctx.simRef.current;
    if (!sim || !sim.ready || !sim.settled || lastReadSettled) return;
    const p = sim.readPositions();
    ctx.frameRef.current = {
      positions: p,
      nodeCount: ctx.activeMapRef.current.length,
      alpha: sim.alphaValue,
    };
    emitGraphFrame(ctx.frameRef.current);
    lastReadSettled = true;
    lastCpuReadAt = performance.now();
    ctx.dirtyRef.current = true;
  };

  /** Upload changed positions, rebuild arrows, render, paint labels. */
  const repaint = () => {
    const map = ctx.activeMapRef.current;
    const count = map.length;
    // Only redraw when something changed: a new sim frame, camera move,
    // hover, resize, or rebuild.
    if (count === 0 || !ctx.dirtyRef.current) return;

    if (!ctx.viewRef.current.fitted) ctx.fitRef.current();
    const v = ctx.viewRef.current;
    const sim = ctx.simRef.current;
    const hovered = ctx.hoverRef.current >= 0;
    const isDragging = ctx.dragRef.current !== null;
    const labelsActive =
      (hovered || count < LABEL_CAP) &&
      shouldSyncLivePositions(
        v.scale,
        ctx.controls.current.textFadeMult,
        hovered,
        isDragging,
      );
    const now = performance.now();
    // Invariant (Obsidian zoom-driven label model):
    // 1. Zoomed OUT (v.scale < 0.65 && !hovered): No labels exist on screen
    //    (drawOverlayLabels returns early). Dragging runs 100% on the GPU
    //    (vertex shaders sample simTexture directly in VRAM) with zero
    //    gl.readPixels stalls, keeping 25k WebKitGTK completely smooth.
    // 2. Zoomed IN (v.scale >= 0.65 || hovered): Labels are actively visible
    //    on screen. readPositions() syncs live coordinates (throttled to ~30ms)
    //    so 2D overlay labels stay locked to their moving nodes and spring-connected
    //    neighbors in real time without lag.
    const isZoomedInForLabels = v.scale >= LABEL_MIN_SCALE || hovered;
    const canReadLivePositions =
      isZoomedInForLabels &&
      (now - lastCpuReadAt > 16 || (sim?.settled && !lastReadSettled));
    if (sim?.ready && !sim.settled && labelsActive && canReadLivePositions) {
      const positions = sim.readPositions();
      lastCpuReadAt = now;
      ctx.frameRef.current = {
        positions,
        nodeCount: count,
        alpha: sim.alphaValue,
      };
    }
    const f = ctx.frameRef.current;
    if (!f) return;
    const p = f.positions;
    const renderer = ctx.rendererRef.current;
    if (renderer) {
      const positionsChanged =
        p !== lastUploadedP || (p && lastUploadedP && p.length !== lastUploadedP.length);
      if (positionsChanged) {
        renderer.setPositions(p);
        ctx.spatialGridRef.current.build(p, ctx.sizesRef.current, count);
        lastUploadedP = p;
      }
      renderer.setView({ scale: v.scale, ox: v.ox, oy: v.oy });
      if (ctx.flagsDirtyRef.current) {
        renderer.setFlags(ctx.flagsRef.current);
        ctx.flagsDirtyRef.current = false;
      }
      if (ctx.edgeFlagsDirtyRef.current) {
        renderer.setEdgeFlags(ctx.edgeFlagsRef.current);
        ctx.edgeFlagsDirtyRef.current = false;
      }
      // Arrowheads: only build and upload when arrows are explicitly enabled.
      // Quantize zoom updates so continuous camera easing does not upload
      // 480KB via gl.bufferSubData on every micro-fraction of scale change.
      const showArrows = !!ctx.controls.current.showArrows;
      const arrowsToggledOn = showArrows && !lastShowArrows;
      lastShowArrows = showArrows;
      renderer.setShowArrows(showArrows);
      if (showArrows && !renderer.arrowTexelFetch) {
        const lastScale = ctx.lastArrowScaleRef.current;
        const scaleDelta =
          lastScale > 0 ? Math.abs(Math.log2(v.scale) - Math.log2(lastScale)) : 1;
        if (
          f !== ctx.lastArrowFrameRef.current ||
          scaleDelta > ARROW_SCALE_DELTA_THRESHOLD ||
          arrowsToggledOn
        ) {
          const n = Math.min(
            ctx.activeEdgesRef.current.length / 2,
            ARROW_EDGE_CAP,
          );
          if (ctx.arrowOutRef.current.length !== n * 6) {
            ctx.arrowOutRef.current = new Float32Array(n * 6);
          }
          buildArrows(
            p,
            ctx.activeEdgesRef.current,
            ctx.activeEdgesRef.current.length / 2,
            v.scale,
            ctx.arrowOutRef.current,
            ctx.sizesRef.current,
            ctx.controls.current.nodeSizeMult ?? 1,
          );
          renderer.setArrows(ctx.arrowOutRef.current);
          ctx.lastArrowFrameRef.current = f;
          ctx.lastArrowScaleRef.current = v.scale;
        }
      }
      renderer.render();
    }
    // Labels on the transparent 2D overlay (only when zoomed past
    // LABEL_SCALE); the hovered node's neighborhood is always labeled.
    if (labelCtx) {
      drawOverlayLabels(labelCtx, {
        canvasW: glCanvas?.clientWidth || 800,
        canvasH: glCanvas?.clientHeight || 600,
        positions: p,
        count,
        map,
        hoverIndex: ctx.hoverRef.current,
        neighbors:
          ctx.hoverRef.current >= 0
            ? ctx.activeAdjRef.current[ctx.hoverRef.current]
            : null,
        project: (wx, wy) => project(ctx, wx, wy),
        unproject: (sx, sy) => toWorld(sx, sy, v),
        spatialGrid: ctx.spatialGridRef.current,
        isTag: ctx.isTagRef.current,
        paths: ctx.pathsRef.current,
        labelColor: ctx.themeColorsRef.current.label,
        scale: v.scale,
        textFadeMult: ctx.controls.current.textFadeMult,
        nodeSizeMult: ctx.controls.current.nodeSizeMult,
        sizes: ctx.sizesRef.current,
      });
    }
    ctx.dirtyRef.current = false;
  };

  const draw = () => {
    pumpSim();
    collectSettledFrame();
    if (advanceCamera(ctx)) ctx.dirtyRef.current = true;
    // New build/reheat pushes alpha back up — re-arm the settle read.
    if (ctx.simRef.current && ctx.simRef.current.alphaValue > 0.5) {
      lastReadSettled = false;
    }
    repaint();
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return {
    destroy: () => cancelAnimationFrame(raf),
  };
}
