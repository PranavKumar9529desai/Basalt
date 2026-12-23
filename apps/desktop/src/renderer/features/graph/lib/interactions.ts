// Pointer interaction layer for the graph canvas (ADR-043 §3 graph split):
// click/drag/zoom/hover handlers + hit testing over the spatial grid. The
// engine (hooks/use-graph-engine) owns the refs/state and builds these handlers
// once per mount via `createInteractions`.
import { noteExcerpt } from "./excerpt";
import { createWheelInput } from "./wheelInput";
import {
  isEditableTarget,
  leafModeOrDefault,
  type LeafMode,
} from "@workspace/utils";
import { applyCameraKey, clearCameraKeys } from "./cameraKeys";
import type { GraphFrame, GraphMapScene } from "../types";
import type { GraphRenderer } from "@workspace/graph";
import type { SpatialGrid } from "./spatialGrid";
import type { CameraKeys } from "./cameraKeys";

export interface PendingStepPatch {
  pin?: { index: number; x: number; y: number };
  unpin?: boolean;
  alphaTarget?: number;
  forces?: {
    centerStrength: number;
    repelStrength: number;
    linkStrength: number;
    linkDistance: number;
  };
  reheat?: boolean;
}

/** Mutable reference slot (usable with React's stable `useRef` objects). */
export interface Ref<T> {
  current: T;
}
import type { CameraMotion } from "./cameraMotion";

export interface HoverState {
  x: number;
  y: number;
  full: number;
  isTag: boolean;
  isFolder: boolean;
}

export interface MenuState {
  x: number;
  y: number;
  full: number;
  isTag: boolean;
  isFolder: boolean;
}

export type ViewTransformLike = {
  scale: number;
  ox: number;
  oy: number;
  placed?: boolean;
};

export interface InteractionsContext {
  canvas: HTMLCanvasElement;
  view: Ref<ViewTransformLike>;
  cameraMotion: Ref<CameraMotion | null>;
  frame: Ref<GraphFrame | null>;
  drag: Ref<{ index: number; moved: boolean } | null>;
  pan: Ref<{ x: number; y: number } | null>;
  down: Ref<{ x: number; y: number } | null>;
  hover: Ref<number>;
  activeMap: Ref<number[]>;
  activeAdj: Ref<number[][]>;
  activeEdgeAdj?: Ref<number[][]>;
  activeEdges: Ref<Uint32Array>;
  flags: Ref<Float32Array>;
  flagsDirty: Ref<boolean>;
  edgeFlags: Ref<Float32Array>;
  edgeFlagsDirty: Ref<boolean>;
  hoverEdgeFull: Ref<number>;
  isTag: Ref<boolean[]>;
  isFolder: Ref<boolean[]>;
  isUnresolved?: Ref<boolean[]>;
  paths: Ref<string[]>;
  renderer: Ref<GraphRenderer | null>;
  /** Per-full-node timelapse reveal; hidden nodes are not pickable. */
  timelapseReveal?: Ref<Float32Array | null>;
  spatialGrid?: Ref<SpatialGrid>;
  controls?: Ref<{ nodeSizeMult?: number }>;
  /** Non-null while the Map overview scene is active. */
  map?: Ref<GraphMapScene | null>;
  excerptCache: Ref<Map<string, string>>;
  hoverFetch: Ref<number>;
  hoverFull: Ref<number>;
  dirty: Ref<boolean>;
  lastWheel: Ref<number>;
  keys: Ref<CameraKeys>;
  panVelocity: Ref<{ x: number; y: number }>;
  queueStep: (patch: PendingStepPatch) => void;
  hoverPointer?: Ref<{ x: number; y: number } | null>;
  openNote: Ref<(path: string, mode?: LeafMode) => void>;
  setMenu: (menu: MenuState | null) => void;
  setHover: (hover: HoverState | null) => void;
  setPreview: (preview: { excerpt: string } | null) => void;
  setQuery: (query: string) => void;
  openFile: (path: string) => Promise<string>;
  toScreen: (wx: number, wy: number) => [number, number];
  toWorld: (sx: number, sy: number) => [number, number];
}

export interface GraphHandlers {
  onWheel: (e: WheelEvent) => void;
  onDown: (e: MouseEvent) => void;
  onMove: (e: MouseEvent) => void;
  onUp: (e: MouseEvent) => void;
  onLeave: () => void;
  onContext: (e: MouseEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onKeyUp: (e: KeyboardEvent) => void;
  onBlur: () => void;
  destroy: () => void;
}

export function createInteractions(ctx: InteractionsContext): GraphHandlers {
  const wheel = createWheelInput({
    canvas: ctx.canvas,
    view: ctx.view,
    cameraMotion: ctx.cameraMotion,
    lastWheel: ctx.lastWheel,
    dirty: ctx.dirty,
  });

  let dragRaf = 0;
  let pendingPin: { index: number; x: number; y: number } | null = null;
  /** Release the pin however a drag ends. A pin that outlives its gesture holds
   *  that node at the drop point forever — the layout can never relax around it
   *  again, which is exactly the "node stays out there, graph looks stopped"
   *  symptom. `pointerup`, `mouseleave` and window blur all route through here. */
  const endDrag = () => {
    const moved = ctx.drag.current?.moved ?? false;
    if (moved) {
      ctx.queueStep({ unpin: true, alphaTarget: 0.0 });
    }
    ctx.drag.current = null;
    ctx.dirty.current = true;
  };
  const flushDragPin = () => {
    dragRaf = 0;
    if (pendingPin) {
      ctx.queueStep({ pin: pendingPin, alphaTarget: 0.3 });
      ctx.dirty.current = true;
      pendingPin = null;
    }
  };

  let hoverRaf = 0;
  let hoverX = -1;
  let hoverY = -1;

  const cancelHover = () => {
    if (hoverRaf !== 0) {
      cancelAnimationFrame(hoverRaf);
      hoverRaf = 0;
    }
  };
  let cachedRect: DOMRect | null = null;
  const getRect = (): DOMRect => {
    if (!cachedRect) {
      cachedRect = ctx.canvas.getBoundingClientRect();
    }
    return cachedRect;
  };

  const canvasCoords = (e: MouseEvent | WheelEvent): [number, number] => {
    const rect = getRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const hitTest = (sx: number, sy: number): number => {
    const grid = ctx.spatialGrid?.current;
    if (!grid || grid.count === 0) return -1;
    const [wx, wy] = ctx.toWorld(sx, sy);
    const hit = grid.pick(
      wx,
      wy,
      ctx.view.current.scale,
      ctx.controls?.current.nodeSizeMult ?? 1,
    );
    const reveal = ctx.timelapseReveal?.current;
    if (hit >= 0 && reveal) {
      const full = ctx.activeMap.current[hit];
      if (full !== undefined && (reveal[full] ?? 0) < 0.5) return -1;
    }
    return hit;
  };

  const clearHoverVisuals = () => {
    ctx.hover.current = -1;
    ctx.setHover(null);
    ctx.setPreview(null);
    ctx.hoverFull.current = -1;
    ctx.hoverFetch.current++;
    ctx.hoverEdgeFull.current = -1;
    // Pass 0 culls nodes/edges carrying hover flags and the spotlight pass draws
    // only the explicit spotlight list. Clear both together so a stale flag set
    // can never leave nodes culled with no spotlight entry to redraw them.
    if (ctx.flags.current.length > 0) ctx.flags.current.fill(0);
    if (ctx.edgeFlags.current.length > 0) ctx.edgeFlags.current.fill(0);
    ctx.flagsDirty.current = true;
    ctx.edgeFlagsDirty.current = true;
    ctx.renderer.current?.setHoverSpotlight?.(new Uint32Array(0));
    ctx.renderer.current?.setNodeSpotlight?.(-1, null);
    ctx.dirty.current = true;
    ctx.canvas.style.cursor = "grab";
  };

  const applyHoverHighlight = (
    hit: number,
    prevHit: number,
    renderer: GraphRenderer,
  ) => {
    const fl = ctx.flags.current;
    const ef = ctx.edgeFlags.current;

    // No known previous hit (hover was cleared or drifted off-node): clear the
    // whole flag mask before applying the new highlight so stale flagged nodes
    // cannot stay culled from the background pass while absent from the
    // spotlight pass.
    if (prevHit < 0) {
      if (fl.length > 0) fl.fill(0);
      if (ef.length > 0) ef.fill(0);
    }

    // Delta-clear previous hover if any
    if (prevHit >= 0) {
      const prevNb = ctx.activeAdj.current[prevHit] ?? [];
      if (prevHit < fl.length) fl[prevHit] = 0;
      for (let k = 0; k < prevNb.length; k++) {
        const j = prevNb[k];
        if (j < fl.length) fl[j] = 0;
      }
      const prevEdges = ctx.activeEdgeAdj?.current?.[prevHit] ?? [];
      for (let k = 0; k < prevEdges.length; k++) {
        const eIdx = prevEdges[k];
        if (eIdx < ef.length) ef[eIdx] = 0;
      }
    }

    // Set new hover
    const nb = ctx.activeAdj.current[hit] ?? [];
    if (hit < fl.length) fl[hit] = 1;
    for (let k = 0; k < nb.length; k++) {
      const j = nb[k];
      if (j < fl.length) fl[j] = 2;
    }
    ctx.flagsDirty.current = true;
    renderer.setHasHover(true);

    const hitEdges = ctx.activeEdgeAdj?.current?.[hit];
    const edges = ctx.activeEdges.current;
    if (hitEdges) {
      const spotEdges = new Uint32Array(hitEdges.length * 2);
      for (let k = 0; k < hitEdges.length; k++) {
        const eIdx = hitEdges[k];
        if (eIdx < ef.length) ef[eIdx] = 1;
        spotEdges[k * 2] = edges[eIdx * 2];
        spotEdges[k * 2 + 1] = edges[eIdx * 2 + 1];
      }
      ctx.edgeFlagsDirty.current = true;
      renderer.setHoverSpotlight?.(spotEdges);
    } else {
      // Fallback if activeEdgeAdj not built
      const spotPairs: number[] = [];
      for (let e = 0; e < edges.length; e += 2) {
        const match = edges[e] === hit || edges[e + 1] === hit;
        ef[e / 2] = match ? 1 : 0;
        if (match) {
          spotPairs.push(edges[e], edges[e + 1]);
        }
      }
      ctx.edgeFlagsDirty.current = true;
      renderer.setHoverSpotlight?.(new Uint32Array(spotPairs));
    }
    renderer.setNodeSpotlight?.(hit, ctx.activeAdj.current[hit] ?? null);
    ctx.hoverEdgeFull.current = hit;
    ctx.dirty.current = true;
  };

  // Deferred hover body: runs at most once per frame with the latest coords.
  // Null-guards the frame/renderer (rebuild or unmount may land between the
  // event and this flush); compares full node ids so a same-subset-index
  // after a rebuild does not keep a stale title.
  const flushHover = (sx: number, sy: number) => {
    const f = ctx.frame.current;
    const renderer = ctx.renderer.current;
    if (!f || !renderer || !ctx.canvas.isConnected) {
      clearHoverVisuals();
      return;
    }
    if (ctx.drag.current || ctx.pan.current) return;
    if (performance.now() - ctx.lastWheel.current < 150) return;
    const hit = hitTest(sx, sy);
    const prevHit = ctx.hover.current;
    if (hit === prevHit) return;

    if (hit < 0) {
      clearHoverVisuals();
      return;
    }

    const hitFull = ctx.activeMap.current[hit];
    if (hitFull === undefined) {
      clearHoverVisuals();
      return;
    }

    ctx.hover.current = hit;
    applyHoverHighlight(hit, prevHit, renderer);

    const [px, py] = ctx.toScreen(
      f.positions[hit * 2],
      f.positions[hit * 2 + 1],
    );
    const full = hitFull;
    const isTag = ctx.isTag.current[full] ?? false;
    const isFolder = ctx.isFolder.current[full] ?? false;
    const isUnresolved = ctx.isUnresolved?.current[full] ?? false;
    ctx.setHover({ x: px, y: py, full, isTag, isFolder });

    if (isTag || isFolder || isUnresolved) {
      ctx.hoverFull.current = -1;
      ctx.setPreview(null);
    } else if (ctx.hoverFull.current !== full) {
      ctx.hoverFull.current = full;
      const path = ctx.paths.current[full] ?? "";
      const cached = ctx.excerptCache.current.get(path);
      if (cached !== undefined) {
        ctx.setPreview({ excerpt: cached });
      } else {
        const token = ++ctx.hoverFetch.current;
        window.setTimeout(() => {
          if (token !== ctx.hoverFetch.current) return;
          ctx
            .openFile(path)
            .then((text) => {
              if (token !== ctx.hoverFetch.current) return;
              const ex = noteExcerpt(text);
              ctx.excerptCache.current.set(path, ex);
              ctx.setPreview({ excerpt: ex });
            })
            .catch(() => {
              if (token !== ctx.hoverFetch.current) return;
              ctx.setPreview({ excerpt: "" });
            });
        }, 120);
      }
    }
    ctx.canvas.style.cursor = "pointer";
  };

  const onDown = (e: MouseEvent) => {
    if (e.button !== 0) return; // ignore right/middle — context menu handles those
    ctx.setMenu(null);
    const [mx, my] = canvasCoords(e);
    ctx.down.current = { x: mx, y: my };
    const hit = hitTest(mx, my);
    cancelHover();
    // Pressing anywhere ends the glide: otherwise a node drag slides the view
    // under the cursor and the pinned node drifts away from the pointer.
    ctx.panVelocity.current = { x: 0, y: 0 };
    panVx = panVy = 0;
    if (hit >= 0) {
      // Keep the grabbed node + incident edges highlighted; dismiss only excerpt preview.
      ctx.hoverFetch.current++;
      ctx.setPreview(null);
      const prevHit = ctx.hover.current;
      if (prevHit !== hit) {
        ctx.hover.current = hit;
        const renderer = ctx.renderer.current;
        if (renderer) applyHoverHighlight(hit, prevHit, renderer);
        ctx.hoverFull.current = -1;
      }
      if (ctx.map?.current) {
        ctx.hoverFetch.current++;
        return;
      }
      ctx.drag.current = { index: hit, moved: false };
      ctx.canvas.style.cursor = "grabbing";
    } else {
      if (ctx.hover.current >= 0) clearHoverVisuals();
      ctx.pan.current = { x: mx, y: my };
      lastPanAt = performance.now();
      // A drag owns the pan: an anchored zoom would snap it back each frame.
      const motion = ctx.cameraMotion.current;
      if (motion) motion.anchor = null;
      ctx.canvas.style.cursor = "grabbing";
    }
  };

  // Drag pin + pan transform stay synchronous (the bench dispatches
  // down/move/up back-to-back and reads stats without awaiting a frame);
  // only the hover pick + sweeps are gated. Gesture start clears a stale
  // tooltip synchronously so it never freezes mid-flight.
  let panVx = 0;
  let panVy = 0;
  let lastPanAt = 0;
  const onMove = (e: MouseEvent) => {
    const [mx, my] = canvasCoords(e);
    if (ctx.drag.current) {
      const down = ctx.down.current;
      if (!ctx.drag.current.moved) {
        if (down && Math.hypot(mx - down.x, my - down.y) < 5) {
          return;
        }
        ctx.drag.current.moved = true;
        ctx.hoverFetch.current++;
        ctx.setHover(null);
        ctx.setPreview(null);
      }
      const [wx, wy] = ctx.toWorld(mx, my);
      const dragIdx = ctx.drag.current.index;
      const p = ctx.frame.current?.positions;
      if (p && dragIdx * 2 + 1 < p.length) {
        p[dragIdx * 2] = wx;
        p[dragIdx * 2 + 1] = wy;
      }
      pendingPin = { index: dragIdx, x: wx, y: wy };
      ctx.dirty.current = true;
      if (dragRaf === 0) {
        dragRaf = requestAnimationFrame(flushDragPin);
      }
      return;
    }
    if (ctx.pan.current) {
      const dx = mx - ctx.pan.current.x;
      const dy = my - ctx.pan.current.y;
      const now = performance.now();
      const dt = Math.max(1, now - lastPanAt);
      lastPanAt = now;
      // Velocity in CSS px/ms (Obsidian's `panv`), so release inertia is
      // frame-rate independent. EMA 0.8 on the previous sample damps jitter.
      panVx = panVx * 0.8 + (dx / dt) * 0.2;
      panVy = panVy * 0.8 + (dy / dt) * 0.2;
      const v = ctx.view.current;
      v.ox += dx;
      v.oy += dy;
      const motion = ctx.cameraMotion.current;
      if (motion) {
        motion.targetOx += dx;
        motion.targetOy += dy;
      }
      ctx.dirty.current = true;
      ctx.pan.current = { x: mx, y: my };
      return;
    }
    // resolve under B's tooltip after a fast sweep.
    if (ctx.hoverPointer) ctx.hoverPointer.current = { x: mx, y: my };
    ctx.hoverFetch.current++;
    hoverX = mx;
    hoverY = my;
    if (hoverRaf === 0) {
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0;
        flushHover(hoverX, hoverY);
      });
    }
  };

  const onUp = (e: MouseEvent) => {
    const [mx, my] = canvasCoords(e);
    cachedRect = null;
    if (dragRaf !== 0) {
      cancelAnimationFrame(dragRaf);
      flushDragPin();
    }
    if (ctx.drag.current) {
      const moved = ctx.drag.current.moved;
      const down = ctx.down.current;
      const wasClick =
        !moved || (down && Math.hypot(mx - down.x, my - down.y) < 5);
      if (wasClick) {
        const full = ctx.activeMap.current[ctx.drag.current.index];
        const title = ctx.paths.current[full];
        if (ctx.isTag.current[full]) {
          ctx.setQuery(`tag:${title}`);
        } else if (title) {
          ctx.openNote.current(title, leafModeOrDefault(e));
        }
      }
      endDrag();
      if (moved) {
        flushHover(mx, my);
      }
    }
    if (ctx.pan.current) {
      if (performance.now() - lastPanAt > 100) {
        panVx = 0;
        panVy = 0;
      }
      ctx.panVelocity.current = { x: panVx, y: panVy };
      panVx = panVy = 0;
    }
    ctx.pan.current = null;
    ctx.down.current = null;
    ctx.canvas.style.cursor = "grab";
    ctx.dirty.current = true;
  };

  // Keys record intent for the per-frame camera integrator; holding one ramps
  // up smoothly instead of firing a jump per key-repeat.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isEditableTarget(e.target)) return;
    if (e.repeat) return;
    if (applyCameraKey(ctx.keys.current, e, true)) {
      e.preventDefault();
      ctx.lastWheel.current = performance.now();
      ctx.dirty.current = true;
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    applyCameraKey(ctx.keys.current, e, false);
  };
  // keyup lands nowhere while the window is unfocused; a stuck key would pan
  // forever.
  const onBlur = () => {
    clearCameraKeys(ctx.keys.current);
    ctx.panVelocity.current = { x: 0, y: 0 };
    if (ctx.drag.current) endDrag();
  };
  const onLeave = () => {
    cachedRect = null;
    cancelHover();
    if (ctx.hoverPointer) ctx.hoverPointer.current = null;
    clearHoverVisuals();
    ctx.pan.current = null;
    ctx.panVelocity.current = { x: 0, y: 0 };
    endDrag();
  };

  // Right-click a node -> context menu (Open / Open in New Tab / Center / Local).
  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    if (ctx.map?.current) {
      ctx.setMenu(null);
      return;
    }
    const [mx, my] = canvasCoords(e);
    const hit = hitTest(mx, my);
    if (hit >= 0) {
      ctx.setMenu({
        x: mx,
        y: my,
        full: ctx.activeMap.current[hit],
        isTag: ctx.isTag.current[ctx.activeMap.current[hit]],
        isFolder: ctx.isFolder.current[ctx.activeMap.current[hit]],
      });
    } else {
      ctx.setMenu(null);
    }
  };
  return {
    onWheel: wheel.onWheel,
    onDown,
    onMove,
    onUp,
    onLeave,
    onContext,
    onKeyDown,
    onKeyUp,
    onBlur,
    destroy: () => {
      cancelHover();
      wheel.cancel();
      clearCameraKeys(ctx.keys.current);
      if (dragRaf !== 0) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
    },
  };
}
