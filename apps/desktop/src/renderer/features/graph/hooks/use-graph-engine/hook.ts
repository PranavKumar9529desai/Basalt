//! `useGraphEngine` — composes the sub-modules over one `EngineContext`.
//!
//! The hook body runs every render (refs/state are declared in
//! `createEngineContext`, so hook order stays stable); the heavyweight work
//! lives in a single mount-only effect keyed on `reloadNonce` (Retry) that
//! wires scene → loader → rebuild → camera → interactions → draw loop, each
//! returning its own cleanup.

import { useCallback, useEffect } from "react";
import type { EngineContext, GraphEngine, GraphEngineOptions } from "./context";
import { createEngineContext } from "./context";
import { initScene } from "./scene";
import { initLoader } from "./loader";
import { initRebuild } from "./rebuild";
import { initCamera } from "./camera";
import { bindInteractions } from "./bindEvents";
import { startDrawLoop } from "./draw";
import { attachLeafVisibility } from "./visibility";
import { setRecolor, useThemeObserver } from "./theme";
import { startTimelapse, stopTimelapse } from "./timelapse";
import { registerGraphBenchHandle } from "../../lib/benchState";
import { sampleGraphNodes } from "./benchSample";
import { centerGravity, linkStrength, repelForce } from "../../lib/forces";

export function useGraphEngine(opts: GraphEngineOptions): GraphEngine {
  // Every ctx member is a stable ref/setter; the callbacks and effect below
  // intentionally close over the per-render ctx object and have `[]` (or
  // ref-only) dep lists — the changing inputs are captured in the effect's
  // four deps, identical to the pre-split hook.
  /* eslint-disable react-hooks/exhaustive-deps -- ctx is a bag of stable refs */
  const ctx: EngineContext = createEngineContext(opts);

  // Live call-through: recolor reads refs at call time, so the leaf can
  // invoke it after render without re-mounting the engine.
  ctx.recolorRef.current = () => setRecolor(ctx);

  useThemeObserver(ctx);

  // Engine lifecycle: renderer, worker, data store, subset rebuild, the rAF
  // draw loop, and the canvas event surface. Everything here is per-instance
  // and re-runs only on Retry (`reloadNonce`).
  useEffect(() => {
    const scene = initScene(ctx);
    if (!scene) return;
    const visibility = attachLeafVisibility(ctx);
    initRebuild(ctx);
    initCamera(ctx);
    const loader = initLoader(ctx);
    registerGraphBenchHandle({
      canvas: ctx.glRef.current as HTMLCanvasElement,
      view: () => ctx.viewRef.current,
      frame: () => ctx.frameRef.current,
      sample: (paths, count, revealedOnly) =>
        sampleGraphNodes(ctx, paths, count, revealedOnly),
      renderStats: () => ctx.rendererRef.current?.getLastRenderStats() ?? null,
      progression: () => ctx.timelapseProgressRef.current,
      gpuTimings: () => ctx.rendererRef.current?.getGpuTimings() ?? null,
      pickNode: (sx, sy) => ctx.rendererRef.current?.pickNode(sx, sy) ?? -1,
      refit: () => {
        ctx.fitRef.current();
        ctx.dirtyRef.current = true;
      },
      isSettled: (target = 0.03) =>
        ctx.simRef.current
          ? ctx.simRef.current.settled || ctx.simRef.current.alphaValue <= target
          : (ctx.frameRef.current?.alpha ?? 1) <= target,
    });
    const interactions = bindInteractions(ctx);
    const draw = startDrawLoop(ctx);

    return () => {
      stopTimelapse(ctx);
      registerGraphBenchHandle(null);
      visibility.destroy();
      scene.destroy();
      draw.destroy();
      loader.destroy();
      interactions.destroy();
      ctx.rendererRef.current?.dispose();
    };
  }, [ctx.reloadNonce, ctx.setQuery, ctx.controls, ctx.openNoteRef]);

  const recolor = useCallback(() => ctx.recolorRef.current?.(), []);
  const refreshDisplay = useCallback(() => {
    const renderer = ctx.rendererRef.current;
    if (!renderer) return;
    renderer.setNodeSizeMult(ctx.controls.current.nodeSizeMult ?? 1);
    renderer.setLineSizeMult(ctx.controls.current.lineSizeMult ?? 1);
    ctx.dirtyRef.current = true;
  }, []);
  const rebuild = useCallback(() => ctx.rebuildRef.current?.(), []);
  const startProgression = useCallback(() => startTimelapse(ctx), []);
  const startRadialProgression = useCallback(
    () => startTimelapse(ctx, "radial"),
    [],
  );
  const stopProgression = useCallback(() => {
    stopTimelapse(ctx);
    ctx.rebuildRef.current();
  }, []);
  const centerOn = useCallback(
    (full: number) => ctx.centerOnRef.current(full),
    [],
  );
  const refit = useCallback(() => {
    ctx.fitRef.current();
    ctx.dirtyRef.current = true;
  }, []);
  const retry = useCallback(() => {
    ctx.setError(null);
    ctx.setLoaded(false);
    ctx.setReloadNonce((value) => value + 1);
  }, []);
  const syncCamera = useCallback(() => ctx.syncCameraRef.current(), []);
  const closeMenu = useCallback(() => ctx.setMenu(null), []);
  const updateForces = useCallback(
    (forces: {
      repelStrength: number;
      linkDistance: number;
      linkStrength: number;
      centerStrength: number;
    }) => {
      if (ctx.simRef.current) {
        const repel = repelForce(forces.repelStrength);
        const dist = Math.max(10, forces.linkDistance);
        const strength = linkStrength(forces.linkStrength);
        const gravity = centerGravity(forces.centerStrength);
        ctx.simRef.current.updateParams({
          repulsion: repel,
          springLength: dist,
          springStrength: strength,
          gravity,
        });
        // The sim reheats in place; the build-time layout keys are now stale.
        ctx.markLayoutDirtyRef.current();
      } else {
        ctx.workerRef.current?.postMessage({
          action: "setParams",
          ...forces,
        });
      }
      ctx.dirtyRef.current = true;
    },
    [],
  );
  return {
    glRef: ctx.glRef,
    labelRef: ctx.labelRef,
    wrapRef: ctx.wrapRef,
    pathsRef: ctx.pathsRef,
    leafKindsRef: ctx.leafKindsRef,
    isFolderRef: ctx.isFolderRef,
    viewRef: ctx.viewRef,
    hover: ctx.hover,
    preview: ctx.preview,
    menu: ctx.menu,
    loaded: ctx.loaded,
    error: ctx.error,
    recolor,
    refreshDisplay,
    rebuild,
    startProgression,
    startRadialProgression,
    stopProgression,
    centerOn,
    refit,
    retry,
    syncCamera,
    closeMenu,
    updateForces,
  };
  /* eslint-enable react-hooks/exhaustive-deps */
}
