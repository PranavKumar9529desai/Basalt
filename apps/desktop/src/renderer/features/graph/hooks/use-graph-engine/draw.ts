//! The rAF draw loop: pull-paced single-in-flight native session steps,
//! smooth hover fade easing, stationary-cursor hover drift re-check,
//! collision-free overlay labels, and dirty-gated WebGL2 rendering.

import { getViewEndpoints } from "@workspace/views";
import { emitGraphFrame } from "../../lib/benchState";
import {
  ARROW_EDGE_CAP,
  ARROW_SCALE_DELTA_THRESHOLD,
  buildArrows,
  toWorld,
} from "../../lib/geometry";
import { decodeGraphSessionStep } from "../../lib/graphSessionWire";
import { Canvas2dLabelPainter } from "../../lib/labels";
import type { LabelMotion } from "../../types";
import { advanceCamera, open, project } from "./camera";
import type { EngineContext } from "./context";
import { restoreRendererResources } from "./scene";

const MAX_RECOVERIES = 2;
const WHEEL_IDLE_MS = 150;
const REFERENCE_FRAME_MS = 16.67;

function frameFactor(dtMs: number): number {
  return Math.min(4, Math.max(0.25, dtMs / REFERENCE_FRAME_MS));
}

export function shouldSyncLivePositions(
  scale: number,
  textFadeMult: number | undefined,
  hovered: boolean,
  dragging: boolean,
): boolean {
  if (hovered || dragging) return true;
  return (
    Math.log2(Math.max(scale, Number.MIN_VALUE)) + 1 - (textFadeMult ?? 0) >
    0.02
  );
}

export interface DrawLoop {
  destroy: () => void;
}

function isSessionMissingError(err: unknown): boolean {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (code === "core_restarted") return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /core_restarted|session.*not found|missing.*session/i.test(msg);
}

/** Kick off the rAF loop; returns its cancellation handle. */
export function startDrawLoop(ctx: EngineContext): DrawLoop {
  const glCanvas = ctx.glRef.current;
  const labelCanvas = ctx.labelRef.current;
  const labelCtx = labelCanvas?.getContext("2d");
  const labelPainter = labelCtx ? new Canvas2dLabelPainter(labelCtx) : null;
  let raf = 0;
  let disposed = false;

  let lastUploadedP: Float32Array | null = null;
  let lastShowArrows = false;
  let lastMasked = false;
  const labelMotions = new Map<number, LabelMotion>();
  let lastPaths: string[] | null = null;
  let lastFrameAt = 0;
  let stepInFlight = false;
  let consecutiveRecoveries = 0;
  let positionsUpdated = false;
  let bufferedStep: {
    positions: Float32Array;
    nodeCount: number;
    alpha: number;
    settled: boolean;
  } | null = null;

  const isVisible = (): boolean => ctx.visibleRef?.current !== false;

  const applyBufferedStep = (): void => {
    const step = bufferedStep;
    if (!step) return;
    bufferedStep = null;
    const drag = ctx.dragRef.current;
    const curPos = ctx.frameRef.current?.positions;
    if (
      drag?.moved &&
      curPos &&
      drag.index * 2 + 1 < step.positions.length &&
      drag.index * 2 + 1 < curPos.length
    ) {
      // Preserve optimistic drag coordinate while pointer is still down.
      step.positions[drag.index * 2] = curPos[drag.index * 2];
      step.positions[drag.index * 2 + 1] = curPos[drag.index * 2 + 1];
    }
    const frame = {
      positions: step.positions,
      nodeCount: step.nodeCount,
      alpha: step.alpha,
    };
    ctx.frameRef.current = frame;
    ctx.settledRef.current = step.settled;
    emitGraphFrame(frame);
    ctx.spatialGridRef.current.markDirty(
      step.positions,
      ctx.sizesRef.current,
      step.nodeCount,
    );
    positionsUpdated = true;
    ctx.dirtyRef.current = true;
  };

  const pumpNativeStep = (gesturing: boolean): void => {
    if (
      stepInFlight ||
      bufferedStep !== null ||
      !ctx.frameRef.current ||
      !isVisible() ||
      ctx.syntheticRef.current
    ) {
      return;
    }
    const pending = ctx.pendingStepRef.current;
    const needsStep = !ctx.settledRef.current || pending !== null;
    if (!needsStep) return;
    // Yield during camera gesture only when not dragging and nothing is queued.
    if (!pending && !ctx.dragRef.current && gesturing) return;

    ctx.pendingStepRef.current = null;
    stepInFlight = true;
    const sessionId = ctx.sessionIdRef.current;

    void getViewEndpoints()
      .bulk.graph_session_step({
        sessionId,
        pin: pending?.pin ?? null,
        unpin: pending?.unpin ?? null,
        alphaTarget: pending?.alphaTarget ?? null,
        forces: pending?.forces ?? null,
        reheat: pending?.reheat ?? null,
      })
      .then((outcome) => {
        stepInFlight = false;
        if (disposed) return;
        if (!outcome.ok) {
          if (
            (outcome.error.code === "core_restarted" ||
              /session.*not found|missing.*session/i.test(outcome.error.message)) &&
            consecutiveRecoveries < MAX_RECOVERIES
          ) {
            consecutiveRecoveries++;
            void ctx.openSessionRef.current({ respawnSeed: true });
            return;
          }
          console.error("[graph] graph_session_step failed:", outcome);
          return;
        }
        consecutiveRecoveries = 0;
        bufferedStep = decodeGraphSessionStep(outcome.value);
        applyBufferedStep();
        // Pipeline: request the next frame now instead of waiting for the next
        // rAF. `applyBufferedStep` clears the buffer, so the guard above lets
        // the next request start immediately.
        pumpNativeStep(false);
      })
      .catch((err) => {
        stepInFlight = false;
        if (disposed) return;
        if (isSessionMissingError(err) && consecutiveRecoveries < MAX_RECOVERIES) {
          consecutiveRecoveries++;
          void ctx.openSessionRef.current({ respawnSeed: true });
          return;
        }
        console.error("[graph] graph_session_step failed:", err);
      });
  };

  const recheckStationaryHover = (): void => {
    const ptr = ctx.hoverPointerRef.current;
    if (
      ctx.hoverRef.current < 0 ||
      !ptr ||
      ctx.dragRef.current ||
      ctx.panRef.current
    ) {
      return;
    }
    const grid = ctx.spatialGridRef.current;
    if (grid.count === 0) return;
    const [wx, wy] = toWorld(ptr.x, ptr.y, ctx.viewRef.current);
    const hit = grid.pick(
      wx,
      wy,
      ctx.viewRef.current.scale,
      ctx.controls.current.nodeSizeMult ?? 1,
    );
    if (hit !== ctx.hoverRef.current) {
      ctx.hoverRef.current = -1;
      ctx.setHover(null);
      ctx.setPreview(null);
      ctx.hoverFullRef.current = -1;
      ctx.hoverFetchRef.current++;
      ctx.hoverEdgeFullRef.current = -1;
      // Clear the flag mask together with the spotlight: Pass 0 culls flagged
      // nodes, so leaving stale flags here blanks them until a later full clear.
      if (ctx.flagsRef.current.length > 0) ctx.flagsRef.current.fill(0);
      if (ctx.edgeFlagsRef.current.length > 0)
        ctx.edgeFlagsRef.current.fill(0);
      ctx.flagsDirtyRef.current = true;
      ctx.edgeFlagsDirtyRef.current = true;
      ctx.rendererRef.current?.setHoverSpotlight?.(new Uint32Array(0));
      ctx.rendererRef.current?.setNodeSpotlight?.(-1, null);
      ctx.dirtyRef.current = true;
    }
  };

  const repaint = (isInteracting: boolean): void => {
    const map = ctx.activeMapRef.current;
    const count = map.length;
    if (count === 0 || !ctx.dirtyRef.current) return;
    if (lastPaths !== ctx.pathsRef.current) {
      lastPaths = ctx.pathsRef.current;
      labelMotions.clear();
      labelPainter?.reset();
    }

    if (!ctx.viewRef.current.placed) open(ctx);
    const v = ctx.viewRef.current;
    const f = ctx.frameRef.current;
    if (!f) return;
    const p = f.positions;
    const renderer = ctx.rendererRef.current;
    if (renderer) {
      const positionsChanged =
        p !== lastUploadedP ||
        (p && lastUploadedP && p.length !== lastUploadedP.length);
      if (positionsChanged || ctx.dragRef.current?.moved) {
        renderer.setPositions(p);
        lastUploadedP = p;
      }
      renderer.setView({ scale: v.scale, ox: v.ox, oy: v.oy });
      renderer.setHoverFade(ctx.hoverFadeRef.current);
      if (ctx.flagsDirtyRef.current) {
        renderer.setFlags(ctx.flagsRef.current);
        ctx.flagsDirtyRef.current = false;
      }
      if (ctx.edgeFlagsDirtyRef.current) {
        renderer.setEdgeFlags(ctx.edgeFlagsRef.current);
        ctx.edgeFlagsDirtyRef.current = false;
      }
      const showArrows =
        !!ctx.controls.current.showArrows && !ctx.mapRef?.current;
      const masked = !!ctx.timelapseRevealRef.current;
      const arrowsToggledOn = showArrows && !lastShowArrows;
      lastShowArrows = showArrows;
      renderer.setShowArrows(showArrows);
      if (showArrows && !renderer.arrowTexelFetch) {
        const lastScale = ctx.lastArrowScaleRef.current;
        const scaleDelta =
          lastScale > 0
            ? Math.abs(Math.log2(v.scale) - Math.log2(lastScale))
            : 1;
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
      renderer.setInteracting?.(isInteracting);
      renderer.render();
    }

    let labelsNeedFrame = false;
    if (labelPainter) {
      labelsNeedFrame = labelPainter.paint({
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
        landmarkScores: ctx.landmarkScoresRef.current,
        landmarkOrder: ctx.landmarkOrderRef.current,
        interacting: isInteracting,
        overviewLandmarks: !!ctx.controls.current.overviewLandmarks,
        labelHalo: ctx.controls.current.labelHalo !== false,
        haloColor: ctx.themeColorsRef.current.backgroundCss,
      });
    }

    const hoverTarget = ctx.hoverRef.current >= 0 ? 1 : 0;
    const hoverEasing = Math.abs(hoverTarget - ctx.hoverFadeRef.current) > 0.002;
    ctx.dirtyRef.current = labelsNeedFrame || hoverEasing;
  };

  const onVisibility = (visible: boolean): void => {
    if (!visible) {
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (raf === 0 && !disposed) {
      lastFrameAt = 0;
      ctx.dirtyRef.current = true;
      raf = requestAnimationFrame(draw);
    }
  };
  ctx.visibilityListenersRef?.current.add(onVisibility);

  const draw = () => {
    raf = 0;
    if (disposed || !isVisible()) return;
    if (restoreRendererResources(ctx)) {
      lastUploadedP = null;
    }
    if (ctx.rendererRef.current?.isContextLost()) {
      raf = requestAnimationFrame(draw);
      return;
    }
    const now = performance.now();
    const dt = lastFrameAt === 0 ? REFERENCE_FRAME_MS : now - lastFrameAt;
    lastFrameAt = now;
    const gesturing = now - ctx.lastWheelRef.current < WHEEL_IDLE_MS;

    pumpNativeStep(gesturing);

    if (positionsUpdated) {
      positionsUpdated = false;
      recheckStationaryHover();
    }

    // Obsidian hover fade easing (~0.1/frame at 60 Hz).
    const hoverTarget = ctx.hoverRef.current >= 0 ? 1 : 0;
    const prevFade = ctx.hoverFadeRef.current;
    if (Math.abs(hoverTarget - prevFade) > 0.002) {
      const k = 1 - Math.pow(0.9, frameFactor(dt));
      const nextFade = prevFade + (hoverTarget - prevFade) * k;
      ctx.hoverFadeRef.current =
        Math.abs(hoverTarget - nextFade) <= 0.002 ? hoverTarget : nextFade;
      ctx.dirtyRef.current = true;
      if (ctx.hoverRef.current < 0 && ctx.hoverFadeRef.current === 0) {
        if (ctx.flagsRef.current.length > 0) ctx.flagsRef.current.fill(0);
        if (ctx.edgeFlagsRef.current.length > 0) ctx.edgeFlagsRef.current.fill(0);
        ctx.flagsDirtyRef.current = true;
        ctx.edgeFlagsDirtyRef.current = true;
        ctx.rendererRef.current?.setHasHover(false);
        ctx.rendererRef.current?.setHoverSpotlight?.(new Uint32Array(0));
        ctx.rendererRef.current?.setNodeSpotlight?.(-1, null);
      }
    }

    const cameraEasing = advanceCamera(ctx, dt);
    if (cameraEasing) ctx.dirtyRef.current = true;

    const isInteracting =
      gesturing || ctx.panRef.current !== null || cameraEasing;
    repaint(isInteracting);
    if (!disposed && isVisible()) raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return {
    destroy: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      raf = 0;
      ctx.visibilityListenersRef?.current.delete(onVisibility);
    },
  };
}
