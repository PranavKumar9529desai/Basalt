//! The rAF draw loop: upload the latest sim frame + camera, rebuild renderer
//! resources when the GL context needs it, draw arrowheads, render, and paint
//! overlay labels. Idle when nothing changed (dirty flag off) — a settled
//! graph costs zero GPU/CPU work.
//!
//! Per-frame work is gated: GPU position upload + arrow rebuild only run when
//! a NEW sim frame arrived; camera-only frames (pan/zoom, same positions
//! array) just re-render with the new view. Hover hit-testing is GPU picking
//! (renderer.pickNode), so there is no CPU spatial structure to maintain.

import type { EngineContext } from "./context";
import { drawOverlayLabels } from "../../lib/labels";
import { emitGraphFrame } from "../../lib/benchState";
import { ARROW_EDGE_CAP, buildArrows } from "../../lib/geometry";
import { project } from "./camera";

export interface DrawLoop {
  destroy: () => void;
}

/** Kick off the rAF loop; returns its cancellation handle. */
export function startDrawLoop(ctx: EngineContext): DrawLoop {
  const glCanvas = ctx.glRef.current;
  const labelCanvas = ctx.labelRef.current;
  const labelCtx = labelCanvas?.getContext("2d");
  let raf = 0;
  let lastDrawLogAt = 0;

  // Cache of the positions array last uploaded to the GPU, so camera-only
  // frames skip the O(E) endpoint gather + upload entirely.
  let lastUploadedP: Float32Array | null = null;
  let lastSimLogAt = 0;
  let stepCost = 0;
  let readCost = 0;
  let stepCount = 0;
  let lastReadPosAt = 0;
  let lastReadSettled = false;

  const draw = () => {
    // GPU sim pump: one step per frame until the alpha cools below the
    // stop threshold (mirrors the worker's tick loop). Readback produces the
    // same GraphFrame the worker would post.
    const sim = ctx.simRef.current;
    if (sim && sim.ready && !sim.settled && !ctx.syntheticRef.current) {
      const t0 = performance.now();
      sim.step();
      const tStep = performance.now() - t0;
      const now = performance.now();
      const needsRead =
        now - lastReadPosAt > 150 || (sim.settled && !lastReadSettled);
      let tRead = 0;
      let p = ctx.frameRef.current?.positions ?? null;
      if (needsRead) {
        const t1 = performance.now();
        p = sim.readPositions();
        tRead = performance.now() - t1;
        lastReadPosAt = now;
        lastReadSettled = sim.settled;
      }
      stepCost += tStep; readCost += tRead; stepCount++;

      if (p) {
        ctx.frameRef.current = {
          positions: p,
          nodeCount: ctx.activeMapRef.current.length,
          alpha: sim.alphaValue,
        };
        emitGraphFrame(ctx.frameRef.current);
      }
      ctx.dirtyRef.current = true;
    }
    const f = ctx.frameRef.current;
    const map = ctx.activeMapRef.current;
    const count = map.length;
    // Only redraw when something changed: a new sim frame, camera move,
    // hover, resize, or rebuild.
    if (f && count > 0 && ctx.dirtyRef.current) {
      if (performance.now() - lastDrawLogAt > 1000) {
        lastDrawLogAt = performance.now();
        const gl2 = ctx.glRef.current?.getContext("webgl2");
        const st = ctx.rendererRef.current?.getLastRenderStats();
        console.log(
          `[graph:draw] n=${count} scale=${ctx.viewRef.current.scale.toFixed(4)} ox=${ctx.viewRef.current.ox.toFixed(1)} oy=${ctx.viewRef.current.oy.toFixed(1)} fit=${ctx.viewRef.current.fitted} canvas=${ctx.glRef.current ? `${ctx.glRef.current.clientWidth}x${ctx.glRef.current.clientHeight}` : "none"} lost=${gl2 ? gl2.isContextLost() : "no-gl"} stats=${st ? `n:${st.nodeCount}/e:${st.edgeCount} nodeMs:${st.nodeMs.toFixed(2)} edgeMs:${st.edgeMs.toFixed(2)}` : "null"} spatial=${ctx.spatialGridRef.current.count} alpha=${ctx.simRef.current ? ctx.simRef.current.alphaValue.toFixed(4) : "worker"} pos0=${f.positions.length > 1 ? `${f.positions[0].toFixed(1)},${f.positions[1].toFixed(1)}` : "empty"}`,
        );
      }
      const p = f.positions;
      if (!ctx.viewRef.current.fitted) ctx.fitRef.current();
      const v = ctx.viewRef.current;
      let renderer = ctx.rendererRef.current;
      if (renderer) {
        const positionsChanged = p !== lastUploadedP;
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
        // Arrowheads depend on positions AND zoom; rebuild only when either
        // changed. Camera pan (same frame + scale) can't change the
        // world-space arrow geometry, so it's skipped here.
        if (
          f !== ctx.lastArrowFrameRef.current ||
          v.scale !== ctx.lastArrowScaleRef.current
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
          );
          renderer.setArrows(ctx.arrowOutRef.current);
          ctx.lastArrowFrameRef.current = f;
          ctx.lastArrowScaleRef.current = v.scale;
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
          isTag: ctx.isTagRef.current,
          paths: ctx.pathsRef.current,
          labelColor: ctx.themeColorsRef.current.label,
          scale: v.scale,
        });
      }
      ctx.dirtyRef.current = false;
    }
    if (sim && sim.ready) {
      const now = performance.now();
      if (now - lastSimLogAt > 1000) {
        lastSimLogAt = now;
        console.log(`[graph:sim] alpha=${sim.alphaValue.toFixed(4)} settled=${sim.settled} steps=${stepCount} avgStepMs=${stepCount ? (stepCost / stepCount).toFixed(1) : 0} avgReadMs=${stepCount ? (readCost / stepCount).toFixed(1) : 0}`);
        stepCost = readCost = stepCount = 0;
      }
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return {
    destroy: () => cancelAnimationFrame(raf),
  };
}
