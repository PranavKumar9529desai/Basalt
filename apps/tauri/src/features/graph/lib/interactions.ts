// Pointer interaction layer for the graph canvas (ADR-031 §3 graph split):
// click/drag/zoom/hover handlers + hit testing over the spatial grid. The
// engine (hooks/use-graph-engine) owns the refs/state and builds these handlers
// once per mount via `createInteractions`.
import { basename } from "@workspace/ui";
import { noteExcerpt } from "./excerpt";
import { MAX_SCALE, MIN_SCALE } from "./geometry";
import type { GraphFrame } from "../types";
import type { GraphRenderer, GraphSim } from "@workspace/graph";
import type { SpatialGrid } from "./spatialGrid";

/** Mutable reference slot (usable with React's stable `useRef` objects). */
export interface Ref<T> {
  current: T;
}
export interface CameraMotion {
  targetScale: number;
  targetOx: number;
  targetOy: number;
}

export interface HoverState {
  x: number;
  y: number;
  title: string;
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

type ViewTransformLike = {
  scale: number;
  ox: number;
  oy: number;
  fitted?: boolean;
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
  paths: Ref<string[]>;
  renderer: Ref<GraphRenderer | null>;
  spatialGrid?: Ref<SpatialGrid>;
  excerptCache: Ref<Map<string, string>>;
  hoverFetch: Ref<number>;
  hoverFull: Ref<number>;
  dirty: Ref<boolean>;
  lastWheel: Ref<number>;
  worker: Ref<Worker | null>;
  sim: Ref<GraphSim | null>;
  openNote: Ref<(path: string) => void>;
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
  destroy: () => void;
}

export function createInteractions(ctx: InteractionsContext): GraphHandlers {
  const zoomAt = (mx: number, my: number, deltaY: number) => {
    const v = ctx.view.current;
    const motion =
      ctx.cameraMotion.current ??
      (ctx.cameraMotion.current = {
        targetScale: v.scale,
        targetOx: v.ox,
        targetOy: v.oy,
      });
    const factor = Math.pow(1.5, -deltaY / 120);
    const nextScale = Math.max(
      MIN_SCALE,
      Math.min(MAX_SCALE, motion.targetScale * factor),
    );
    motion.targetOx =
      mx - (mx - motion.targetOx) * (nextScale / motion.targetScale);
    motion.targetOy =
      my - (my - motion.targetOy) * (nextScale / motion.targetScale);
    motion.targetScale = nextScale;
  };

  // Hover gate: mousemove bursts coalesce to one pick + sweep per frame.
  // A pan gesture fires hundreds of moves/sec; each currently costs a GPU
  // pick (full pick-FBO redraw + readPixels) plus O(n + E) flag sweeps.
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
    if (ctx.spatialGrid?.current && ctx.spatialGrid.current.count > 0) {
      const [wx, wy] = ctx.toWorld(sx, sy);
      return ctx.spatialGrid.current.pick(wx, wy, ctx.view.current.scale);
    }
    return ctx.renderer.current?.pickNode(sx, sy) ?? -1;
  };

  const clearHoverVisuals = () => {
    const prevHit = ctx.hover.current;
    ctx.hover.current = -1;
    ctx.setHover(null);
    ctx.setPreview(null);
    ctx.hoverFull.current = -1;
    ctx.hoverFetch.current++;
    if (prevHit >= 0) {
      const fl = ctx.flags.current;
      const prevNb = ctx.activeAdj.current[prevHit] ?? [];
      if (prevHit < fl.length) fl[prevHit] = 0;
      for (let k = 0; k < prevNb.length; k++) {
        const j = prevNb[k];
        if (j < fl.length) fl[j] = 0;
      }
      ctx.flagsDirty.current = true;
      const ef = ctx.edgeFlags.current;
      const prevEdges = ctx.activeEdgeAdj?.current?.[prevHit] ?? [];
      for (let k = 0; k < prevEdges.length; k++) {
        const eIdx = prevEdges[k];
        if (eIdx < ef.length) ef[eIdx] = 0;
      }
      ctx.edgeFlagsDirty.current = true;
    } else {
      if (ctx.flags.current.length > 0) ctx.flags.current.fill(0);
      if (ctx.edgeFlags.current.length > 0) ctx.edgeFlags.current.fill(0);
    }
    ctx.hoverEdgeFull.current = -1;
    ctx.renderer.current?.setHasHover(false);
    ctx.dirty.current = true;
    ctx.canvas.style.cursor = "grab";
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
    const fl = ctx.flags.current;
    const ef = ctx.edgeFlags.current;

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
    if (hitEdges) {
      for (let k = 0; k < hitEdges.length; k++) {
        const eIdx = hitEdges[k];
        if (eIdx < ef.length) ef[eIdx] = 1;
      }
      ctx.edgeFlagsDirty.current = true;
    } else {
      // Fallback if activeEdgeAdj not built
      const edges = ctx.activeEdges.current;
      for (let e = 0; e < edges.length; e += 2) {
        ef[e / 2] = edges[e] === hit || edges[e + 1] === hit ? 1 : 0;
      }
      ctx.edgeFlagsDirty.current = true;
    }
    ctx.hoverEdgeFull.current = hit;
    ctx.dirty.current = true;

    const [px, py] = ctx.toScreen(
      f.positions[hit * 2],
      f.positions[hit * 2 + 1],
    );
    const full = hitFull;
    const isTag = ctx.isTag.current[full] ?? false;
    const isFolder = ctx.isFolder.current[full] ?? false;
    const title = isTag
      ? `#${ctx.paths.current[full] ?? ""}`
      : basename(ctx.paths.current[full] ?? "");
    ctx.setHover({ x: px, y: py, title, full, isTag, isFolder });

    if (isTag || isFolder) {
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

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const [mx, my] = canvasCoords(e);
    if (e.ctrlKey) {
      // Pinch-to-zoom on trackpad (or Ctrl + mouse wheel)
      zoomAt(mx, my, e.deltaY);
    } else if (Math.abs(e.deltaX) > 0 || e.shiftKey) {
      // Two-finger trackpad pan or Shift + wheel horizontal scroll
      const dx = e.shiftKey ? e.deltaY : e.deltaX;
      const dy = e.shiftKey ? 0 : e.deltaY;
      const v = ctx.view.current;
      v.ox -= dx;
      v.oy -= dy;
      const motion = ctx.cameraMotion.current;
      if (motion) {
        motion.targetOx -= dx;
        motion.targetOy -= dy;
      }
    } else {
      // Standard mouse wheel notch -> Zoom at pointer
      zoomAt(mx, my, e.deltaY);
    }
    ctx.lastWheel.current = performance.now();
    ctx.dirty.current = true;
  };

  const onDown = (e: MouseEvent) => {
    if (e.button !== 0) return; // ignore right/middle — context menu handles those
    ctx.setMenu(null);
    const [mx, my] = canvasCoords(e);
    ctx.down.current = { x: mx, y: my };
    const hit = hitTest(mx, my);
    cancelHover();
    if (ctx.hover.current >= 0) clearHoverVisuals();
    if (hit >= 0) {
      ctx.drag.current = { index: hit, moved: false };
      ctx.canvas.style.cursor = "grabbing";
    } else {
      ctx.pan.current = { x: mx, y: my };
      ctx.canvas.style.cursor = "grabbing";
    }
  };

  // Drag pin + pan transform stay synchronous (the bench dispatches
  // down/move/up back-to-back and reads stats without awaiting a frame);
  // only the hover pick + sweeps are gated. Gesture start clears a stale
  // tooltip synchronously so it never freezes mid-flight.
  const onMove = (e: MouseEvent) => {
    const [mx, my] = canvasCoords(e);
    if (ctx.drag.current) {
      const [wx, wy] = ctx.toWorld(mx, my);
      if (ctx.sim.current) {
        ctx.sim.current.setPosition(ctx.drag.current.index, wx, wy);
        ctx.sim.current.reheat();
        ctx.dirty.current = true;
      } else {
        ctx.worker.current?.postMessage({
          action: "pin",
          index: ctx.drag.current.index,
          x: wx,
          y: wy,
        });
      }
      ctx.drag.current.moved = true;
      return;
    }
    if (ctx.pan.current) {
      const dx = mx - ctx.pan.current.x;
      const dy = my - ctx.pan.current.y;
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
    // Excerpt token bumped on the raw event so a queued A-flush cannot
    // resolve under B's tooltip after a fast sweep.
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
    if (ctx.drag.current) {
      const moved = ctx.drag.current.moved;
      const down = ctx.down.current;
      const wasClick = down && Math.hypot(mx - down.x, my - down.y) < 4;
      if (!moved && wasClick) {
        const full = ctx.activeMap.current[ctx.drag.current.index];
        const title = ctx.paths.current[full];
        if (ctx.isTag.current[full]) {
          ctx.setQuery(`tag:${title}`);
        } else if (title) {
          ctx.openNote.current(title);
        }
      }
      ctx.drag.current = null;
    }
    ctx.pan.current = null;
    ctx.down.current = null;
    ctx.canvas.style.cursor = "grab";
    // Trailing restore: the draw loop is idle-unless-dirty, so the gesture's
    // last edgeless frame would persist on a settled graph without this.
    ctx.dirty.current = true;
  };

  const onLeave = () => {
    cachedRect = null;
    cancelHover();
    ctx.hover.current = -1;
    ctx.setHover(null);
    ctx.setPreview(null);
    ctx.hoverFull.current = -1;
    ctx.hoverFetch.current++;
    ctx.flags.current.fill(0);
    ctx.flagsDirty.current = true;
    ctx.edgeFlags.current.fill(0);
    ctx.edgeFlagsDirty.current = true;
    ctx.hoverEdgeFull.current = -1;
    ctx.renderer.current?.setHasHover(false);
    ctx.dirty.current = true;
    ctx.pan.current = null;
    ctx.drag.current = null;
  };

  // Right-click a node -> context menu (Open / Open in New Tab / Center / Local).
  const onContext = (e: MouseEvent) => {
    e.preventDefault();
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
    onWheel,
    onDown,
    onMove,
    onUp,
    onLeave,
    onContext,
    destroy: cancelHover,
  };
}
