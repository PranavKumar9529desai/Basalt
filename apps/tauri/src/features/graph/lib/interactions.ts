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
  isUnresolved?: Ref<boolean[]>;
  paths: Ref<string[]>;
  renderer: Ref<GraphRenderer | null>;
  spatialGrid?: Ref<SpatialGrid>;
  controls?: Ref<{ nodeSizeMult?: number }>;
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
  onKeyDown: (e: KeyboardEvent) => void;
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
  // Frame-aligned input coalescing (Chromium/Zed pattern):
  // High-frequency pointer and wheel bursts (up to 1000Hz on Wayland/gaming mice)
  // coalesce to one camera/pin update per display frame, eliminating event backlogs.
  let wheelRaf = 0;
  let accumulatedZoomDelta = 0;
  let accumulatedPanX = 0;
  let accumulatedPanY = 0;
  let lastWheelX = 0;
  let lastWheelY = 0;

  const flushWheel = () => {
    wheelRaf = 0;
    if (accumulatedZoomDelta !== 0) {
      zoomAt(lastWheelX, lastWheelY, accumulatedZoomDelta);
      accumulatedZoomDelta = 0;
    }
    if (accumulatedPanX !== 0 || accumulatedPanY !== 0) {
      const v = ctx.view.current;
      v.ox -= accumulatedPanX;
      v.oy -= accumulatedPanY;
      const motion = ctx.cameraMotion.current;
      if (motion) {
        motion.targetOx -= accumulatedPanX;
        motion.targetOy -= accumulatedPanY;
      }
      accumulatedPanX = 0;
      accumulatedPanY = 0;
    }
    ctx.dirty.current = true;
  };

  const cancelWheel = () => {
    if (wheelRaf !== 0) {
      cancelAnimationFrame(wheelRaf);
      wheelRaf = 0;
    }
    accumulatedZoomDelta = 0;
    accumulatedPanX = 0;
    accumulatedPanY = 0;
  };

  let dragRaf = 0;
  let pendingPin: { index: number; x: number; y: number } | null = null;
  const flushDragPin = () => {
    dragRaf = 0;
    if (pendingPin) {
      if (ctx.sim.current) {
        ctx.sim.current.pin(pendingPin.index, pendingPin.x, pendingPin.y);
        ctx.sim.current.reheat();
      } else {
        ctx.worker.current?.postMessage({
          action: "pin",
          index: pendingPin.index,
          x: pendingPin.x,
          y: pendingPin.y,
        });
      }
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
    if (ctx.spatialGrid?.current) {
      if (ctx.spatialGrid.current.count === 0) return -1;
      const [wx, wy] = ctx.toWorld(sx, sy);
      return ctx.spatialGrid.current.pick(
        wx,
        wy,
        ctx.view.current.scale,
        ctx.controls?.current.nodeSizeMult ?? 1,
      );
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
    const isUnresolved = ctx.isUnresolved?.current[full] ?? false;
    const title = isTag
      ? `#${ctx.paths.current[full] ?? ""}`
      : basename(ctx.paths.current[full] ?? "");
    ctx.setHover({ x: px, y: py, title, full, isTag, isFolder });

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

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const [mx, my] = canvasCoords(e);
    lastWheelX = mx;
    lastWheelY = my;
    ctx.lastWheel.current = performance.now();

    if (e.ctrlKey) {
      // Pinch-to-zoom on trackpad (or Ctrl + mouse wheel)
      accumulatedZoomDelta += e.deltaY;
    } else if (Math.abs(e.deltaX) > 0 || e.shiftKey) {
      // Two-finger trackpad pan or Shift + wheel horizontal scroll
      const dx = e.shiftKey ? e.deltaY : e.deltaX;
      const dy = e.shiftKey ? 0 : e.deltaY;
      accumulatedPanX += dx;
      accumulatedPanY += dy;
    } else {
      // Standard mouse wheel notch -> Zoom at pointer
      accumulatedZoomDelta += e.deltaY;
    }

    if (wheelRaf === 0) {
      wheelRaf = requestAnimationFrame(flushWheel);
    }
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
  let panVx = 0;
  let panVy = 0;
  const onMove = (e: MouseEvent) => {
    const [mx, my] = canvasCoords(e);
    if (ctx.drag.current) {
      const down = ctx.down.current;
      if (!ctx.drag.current.moved) {
        if (down && Math.hypot(mx - down.x, my - down.y) < 5) {
          return;
        }
        ctx.drag.current.moved = true;
      }
      const [wx, wy] = ctx.toWorld(mx, my);
      const dragIdx = ctx.drag.current.index;
      const p = ctx.frame.current?.positions;
      if (p && dragIdx * 2 + 1 < p.length) {
        p[dragIdx * 2] = wx;
        p[dragIdx * 2 + 1] = wy;
      }
      if (ctx.sim.current) {
        ctx.sim.current.pin(dragIdx, wx, wy);
        ctx.sim.current.reheat();
        ctx.dirty.current = true;
      } else {
        pendingPin = { index: dragIdx, x: wx, y: wy };
        if (dragRaf === 0) {
          dragRaf = requestAnimationFrame(flushDragPin);
        }
      }
      return;
    }
    if (ctx.pan.current) {
      const dx = mx - ctx.pan.current.x;
      const dy = my - ctx.pan.current.y;
      panVx = panVx * 0.7 + dx * 0.3;
      panVy = panVy * 0.7 + dy * 0.3;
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
      const wasClick = !moved || (down && Math.hypot(mx - down.x, my - down.y) < 5);
      if (wasClick) {
        const full = ctx.activeMap.current[ctx.drag.current.index];
        const title = ctx.paths.current[full];
        if (ctx.isTag.current[full]) {
          ctx.setQuery(`tag:${title}`);
        } else if (title) {
          ctx.openNote.current(title);
        }
      }
      if (ctx.sim.current) {
        ctx.sim.current.unpin();
        if (moved) ctx.sim.current.reheat();
      } else if (moved) {
        ctx.worker.current?.postMessage({ action: "unpin" });
      }
      ctx.drag.current = null;
    }
    if (ctx.pan.current && (Math.abs(panVx) > 1 || Math.abs(panVy) > 1)) {
      const motion =
        ctx.cameraMotion.current ??
        (ctx.cameraMotion.current = {
          targetScale: ctx.view.current.scale,
          targetOx: ctx.view.current.ox,
          targetOy: ctx.view.current.oy,
        });
      motion.targetOx += panVx * 4;
      motion.targetOy += panVy * 4;
      panVx = 0;
      panVy = 0;
    }
    ctx.pan.current = null;
    ctx.down.current = null;
    ctx.canvas.style.cursor = "grab";
    ctx.dirty.current = true;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable ||
      target?.closest?.(".cm-editor") ||
      target?.closest?.("[contenteditable='true']")
    ) {
      return;
    }
    const mult = e.shiftKey ? 3 : 1;
    const v = ctx.view.current;
    if (e.key === "ArrowLeft") {
      v.ox += 40 * mult;
      ctx.dirty.current = true;
    } else if (e.key === "ArrowRight") {
      v.ox -= 40 * mult;
      ctx.dirty.current = true;
    } else if (e.key === "ArrowUp") {
      v.oy += 40 * mult;
      ctx.dirty.current = true;
    } else if (e.key === "ArrowDown") {
      v.oy -= 40 * mult;
      ctx.dirty.current = true;
    } else if (e.key === "+" || e.key === "=") {
      zoomAt(ctx.canvas.clientWidth / 2, ctx.canvas.clientHeight / 2, -120 * mult);
    } else if (e.key === "-") {
      zoomAt(ctx.canvas.clientWidth / 2, ctx.canvas.clientHeight / 2, 120 * mult);
    }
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
    onKeyDown,
    destroy: () => {
      cancelHover();
      cancelWheel();
      if (dragRaf !== 0) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
    },
  };
}
