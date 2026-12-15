//! The rAF draw loop: advance the GPU sim, mirror frames into the store,
//! and repaint only when something changed. Idle when nothing changed
//! (dirty flag off) — a settled graph costs zero GPU/CPU work. A hidden
//! leaf schedules no frames at all (visibility gating, ADR-0140 §31), and
//! a restored WebGL context rebuilds its resources in place here.
//!
//! Per-frame work is gated: GPU position upload + arrow rebuild only run when
//! a NEW sim frame arrived; camera-only frames (pan/zoom, same positions
//! array) just re-render with the new view. Hover hit-testing is GPU picking
//! (renderer.pickNode), so there is no CPU spatial structure to maintain.

import type { EngineContext } from "./context";
import { drawOverlayLabels, labelTextAlpha } from "../../lib/labels";
import { emitGraphFrame } from "../../lib/benchState";
import {
  ARROW_EDGE_CAP,
  ARROW_SCALE_DELTA_THRESHOLD,
  LABEL_CAP,
  buildArrows,
  toWorld,
} from "../../lib/geometry";
import type { LabelMotion } from "../../types";
import { advanceCamera, open, project } from "./camera";
import { restoreRendererResources } from "./scene";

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
  let lastMasked = false;
  // Obsidian eases each label's fade and focused offset across frames; the
  // state survives rebuilds so hover/zoom do not snap.
  const labelMotions = new Map<number, LabelMotion>();
  const wrapCache = new Map<string, string[]>();
  let lastPaths: string[] | null = null;
  // Resolution is halved while a LARGE layout converges and restored the frame
  // it settles. Below the threshold the frame is not fill-bound, so the trade
  // buys no frames and only blurs a graph the user is already reading.
  // Starts at native, so a graph that opens from the layout store never drops.
  const CONVERGE_SCALE = 0.5;
  const CONVERGE_MIN_NODES = 5000;
  let appliedScale = 1;
  // How long after the last camera gesture the gesture still counts as live.
  const WHEEL_IDLE_MS = 150;
  // Frame clock for the camera integrator, whose constants are per 60 Hz frame.
  let lastFrameAt = 0;

  /** Advance the GPU sim one step and mirror the result into ctx.frameRef. */
  const pumpSim = () => {
    const sim = ctx.simRef.current;
    if (!sim || !sim.ready || sim.settled || ctx.syntheticRef.current) return;
    // Physics yields while the camera moves. One step costs as much GPU time as
    // the entire scene at 25k (~140 ms on an iGPU), so a step taken during a
    // gesture is paid by the gesture's own frames — zoom drops from 60 fps to
    // ~13 fps. Nothing is lost by waiting: positions already live in the sim
    // texture and the camera is a shader uniform, so pan/zoom/hover/labels keep
    // working, and `alpha` is preserved, so stepping resumes mid-layout from
    // the same state once the gesture ends. Dragging is exempt — a pinned node
    // must carry its neighbours, which is exactly what the step computes.
    const gestureInFlight =
      performance.now() - ctx.lastWheelRef.current < WHEEL_IDLE_MS;
    if (ctx.dragRef.current === null && gestureInFlight) return;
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
    // One-shot: whoever owns the layout cache decides whether to keep it.
    ctx.onSettledRef.current?.(p);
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
    if (lastPaths !== ctx.pathsRef.current) {
      // Full-graph indices are only meaningful for one snapshot; stale motion
      // and wrap entries would attach to a different note after a reload.
      lastPaths = ctx.pathsRef.current;
      labelMotions.clear();
      wrapCache.clear();
    }

    if (!ctx.viewRef.current.placed) open(ctx);
    const v = ctx.viewRef.current;
    const sim = ctx.simRef.current;
    const hovered = ctx.hoverRef.current >= 0;
    const isDragging = ctx.dragRef.current !== null;
    const labelsActive =
      (hovered ||
        labelTextAlpha(v.scale, ctx.controls.current.textFadeMult) > 0.001) &&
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
    //    gl.readPixels stalls, keeping 25k nodes completely smooth.
    // 2. Zoomed IN (v.scale >= 0.65 || hovered): Labels are actively visible
    //    on screen. readPositions() syncs live coordinates (throttled to ~30ms)
    //    so 2D overlay labels stay locked to their moving nodes and spring-connected
    //    neighbors in real time without lag.
    // textFadeMult can lower the label octave below 0.5; use the same alpha
    // test as the overlay instead of a fixed scale threshold.
    const isZoomedInForLabels =
      labelTextAlpha(v.scale, ctx.controls.current.textFadeMult) > 0.001 ||
      hovered;
    // A full 25k readback every frame is too expensive; labels still track the
    // layout at ~7 fps while it converges, then land exactly on settle.
    const liveReadInterval = count > LABEL_CAP ? 150 : 16;
    const canReadLivePositions =
      isZoomedInForLabels &&
      (now - lastCpuReadAt > liveReadInterval ||
        (sim?.settled && !lastReadSettled));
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
      const masked = !!ctx.timelapseRevealRef.current;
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
          arrowsToggledOn ||
          masked ||
          masked !== lastMasked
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
            ctx.timelapseRevealRef.current,
          );
          renderer.setArrows(ctx.arrowOutRef.current);
          ctx.lastArrowFrameRef.current = f;
          ctx.lastArrowScaleRef.current = v.scale;
        }
      }
      lastMasked = masked;
      renderer.render();
    }
    // Labels on the transparent 2D overlay. Density and visibility mirror
    // Obsidian: every label in the viewport is drawn, faded by the zoom
    // octave; the hovered node's label is pinned and its neighbours stay
    // readable while unrelated labels ease to the 0.2 floor.
    let labelsNeedFrame = false;
    if (labelCtx) {
      labelsNeedFrame = drawOverlayLabels(labelCtx, {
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
        motions: labelMotions,
        wrapCache,
        project: (wx, wy) => project(ctx, wx, wy),
        unproject: (sx, sy) => toWorld(sx, sy, v),
        spatialGrid: ctx.spatialGridRef.current,
        isTag: ctx.isTagRef.current,
        paths: ctx.pathsRef.current,
        labelColor: ctx.themeColorsRef.current.label,
        labelAlpha: ctx.themeColorsRef.current.labelAlpha,
        scale: v.scale,
        reveal: ctx.timelapseRevealRef.current,
        textFadeMult: ctx.controls.current.textFadeMult,
        nodeSizeMult: ctx.controls.current.nodeSizeMult,
        sizes: ctx.sizesRef.current,
      });
    }
    // Keep painting while labels ease their fade/focus offset; otherwise a
    // settled graph would freeze them at the first easing step.
    ctx.dirtyRef.current = labelsNeedFrame;
  };

  // Visibility gating (ADR-0140 decision 31): a hidden leaf schedules no
  // frames at all — the rAF simply stops, so hidden costs ~zero CPU. The
  // visibility listener below restarts it on show.
  const isVisible = (): boolean => ctx.visibleRef?.current !== false;
  const onVisibility = (visible: boolean): void => {
    if (!visible) {
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (raf === 0) {
      lastFrameAt = 0;
      ctx.dirtyRef.current = true;
      raf = requestAnimationFrame(draw);
    }
  };
  ctx.visibilityListenersRef?.current.add(onVisibility);

  const draw = () => {
    raf = 0;
    if (!isVisible()) return;
    // Context-loss recovery (decision 31): on restore, rebuild GL resources
    // in place (no leaf remount) and force the resolution scale to reapply
    // on the fresh frame renderer.
    if (restoreRendererResources(ctx)) {
      appliedScale = -1;
      lastUploadedP = null;
    }
    if (ctx.rendererRef.current?.isContextLost()) {
      raf = requestAnimationFrame(draw);
      return;
    }
    const now = performance.now();
    const dt = lastFrameAt === 0 ? 16.67 : now - lastFrameAt;
    lastFrameAt = now;
    const sim = ctx.simRef.current;
    // One gesture clock for the whole frame: physics yields to it and links are
    // subsampled only while it is live (the resting frame always draws all of
    // them).
    const gesturing = now - ctx.lastWheelRef.current < WHEEL_IDLE_MS;
    // Convergence is fill-bound on a large canvas: one 25k layout frame costs
    // ~26 ms of passes, and quartering the pixels while alpha is high turns
    // that into a steady 60 fps. Restored the frame it settles, so the resting
    // view is always native resolution.
    const nodeCount = ctx.frameRef.current?.nodeCount ?? 0;
    if (sim) {
      const wantedScale =
        sim.settled || nodeCount < CONVERGE_MIN_NODES ? 1 : CONVERGE_SCALE;
      if (wantedScale !== appliedScale) {
        appliedScale = wantedScale;
        ctx.rendererRef.current?.setResolutionScale(wantedScale);
        ctx.dirtyRef.current = true;
      }
    }
    pumpSim();
    collectSettledFrame();
    ctx.rendererRef.current?.setInteracting(gesturing);
    const cameraEasing = advanceCamera(ctx, dt);
    if (cameraEasing) ctx.dirtyRef.current = true;
    // New build/reheat pushes alpha back up — re-arm the settle read. Use
    // `settled` (alpha < STOP_ALPHA), not a fixed threshold: `updateParams`
    // (force sliders) restarts a cool from 0.35, below the old 0.5 test, and
    // that settle was never read or persisted.
    if (ctx.simRef.current && !ctx.simRef.current.settled) {
      lastReadSettled = false;
    }
    repaint();
    if (isVisible()) raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return {
    destroy: () => {
      cancelAnimationFrame(raf);
      raf = 0;
      ctx.visibilityListenersRef?.current.delete(onVisibility);
    },
  };
}
