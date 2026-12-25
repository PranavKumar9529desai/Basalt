//! Canvas event surface: build the interaction handlers (pan, drag, hover,
//! context menu, excerpt hover fetches) and own their event listeners.

import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import { DisposableStore } from "@workspace/utils";
import type { EngineContext } from "./context";
import { createInteractions } from "../../lib/interactions";
import { toScreen, toWorld } from "../../lib/geometry";

export interface Interactions {
  destroy: () => void;
}

/** Create the handlers, bind them to the canvas/window, return cleanup. */
export function bindInteractions(ctx: EngineContext): Interactions {
  const glCanvas = ctx.glRef.current;
  if (!glCanvas) return { destroy: () => {} };

  const handlers = createInteractions({
    canvas: glCanvas,
    view: ctx.viewRef,
    cameraMotion: ctx.cameraMotionRef,
    frame: ctx.frameRef,
    drag: ctx.dragRef,
    pan: ctx.panRef,
    down: ctx.downRef,
    hover: ctx.hoverRef,
    activeMap: ctx.activeMapRef,
    activeAdj: ctx.activeAdjRef,
    activeEdgeAdj: ctx.activeEdgeAdjRef,
    activeEdges: ctx.activeEdgesRef,
    flags: ctx.flagsRef,
    flagsDirty: ctx.flagsDirtyRef,
    edgeFlags: ctx.edgeFlagsRef,
    edgeFlagsDirty: ctx.edgeFlagsDirtyRef,
    hoverEdgeFull: ctx.hoverEdgeFullRef,
    isTag: ctx.isTagRef,
    isFolder: ctx.isFolderRef,
    isUnresolved: ctx.isUnresolvedRef,
    paths: ctx.pathsRef,
    renderer: ctx.rendererRef,
    timelapseReveal: ctx.timelapseRevealRef,
    spatialGrid: ctx.spatialGridRef,
    controls: ctx.controls,
    excerptCache: ctx.excerptCacheRef,
    hoverFetch: ctx.hoverFetchRef,
    hoverFull: ctx.hoverFullRef,
    dirty: ctx.dirtyRef,
    lastWheel: ctx.lastWheelRef,
    keys: ctx.keysRef,
    panVelocity: ctx.panVelocityRef,
    hoverPointer: ctx.hoverPointerRef,
    queueStep: (patch) => {
      ctx.pendingStepRef.current = {
        ...ctx.pendingStepRef.current,
        ...patch,
      };
      ctx.dirtyRef.current = true;
    },
    openNote: ctx.openNoteRef,
    setMenu: ctx.setMenu,
    setHover: ctx.setHover,
    setPreview: ctx.setPreview,
    setQuery: ctx.setQuery,
    openFile: (path) => {
      const override = ctx.openFileRef?.current;
      if (override) return override(path);
      return getViewEndpoints().queries.open_note({ path }).then(expectSuccess);
    },
    toScreen: (wx, wy) => toScreen(wx, wy, ctx.viewRef.current),
    toWorld: (sx, sy) => toWorld(sx, sy, ctx.viewRef.current),
  });

  const listeners = new DisposableStore();
  listeners.addEventListener(glCanvas, "wheel", handlers.onWheel, {
    passive: false,
  });
  listeners.addEventListener(glCanvas, "mousedown", handlers.onDown);
  listeners.addEventListener(glCanvas, "mouseleave", handlers.onLeave);
  listeners.addEventListener(glCanvas, "contextmenu", handlers.onContext);
  listeners.addEventListener(window, "mousemove", handlers.onMove);
  listeners.addEventListener(window, "mouseup", handlers.onUp);
  listeners.addEventListener(window, "keydown", handlers.onKeyDown);
  listeners.addEventListener(window, "keyup", handlers.onKeyUp);
  listeners.addEventListener(window, "blur", handlers.onBlur);

  return {
    destroy: () => {
      handlers.destroy();
      listeners.dispose();
    },
  };
}
