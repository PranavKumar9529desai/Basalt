//! Wheel → camera intents, frame-coalesced. High-frequency wheel bursts (up to
//! 1000 Hz on Wayland/gaming mice) collapse into one target update per display
//! frame, so the integrator never sees an event backlog. Owns the accumulator
//! and the anchor rule (Obsidian: zoom IN on the pointer, OUT from the centre).

import type { CameraMotion, Ref, ViewTransformLike } from "./interactions";
import { nextZoomScale, wheelPixels } from "./zoom";

export interface WheelInputContext {
  canvas: HTMLCanvasElement;
  view: Ref<ViewTransformLike>;
  cameraMotion: Ref<CameraMotion | null>;
  lastWheel: Ref<number>;
  dirty: Ref<boolean>;
}

export interface WheelInput {
  onWheel: (e: WheelEvent) => void;
  cancel: () => void;
}

export function createWheelInput(ctx: WheelInputContext): WheelInput {
  const ensureMotion = (): CameraMotion =>
    (ctx.cameraMotion.current ??= {
      targetScale: ctx.view.current.scale,
      targetOx: ctx.view.current.ox,
      targetOy: ctx.view.current.oy,
      anchor: null,
    });

  const zoomAt = (mx: number, my: number, deltaY: number) => {
    const motion = ensureMotion();
    const next = nextZoomScale(motion.targetScale, deltaY);
    // Pulling back from the canvas centre is what makes zoom-out feel like the
    // camera retreating; zooming in stays glued to the pointer.
    motion.anchor =
      next < motion.targetScale
        ? { x: ctx.canvas.clientWidth / 2, y: ctx.canvas.clientHeight / 2 }
        : { x: mx, y: my };
    motion.targetScale = next;
  };

  let raf = 0;
  let zoomDelta = 0;
  let panX = 0;
  let panY = 0;
  let lastX = 0;
  let lastY = 0;

  const flush = () => {
    raf = 0;
    if (zoomDelta !== 0) {
      zoomAt(lastX, lastY, zoomDelta);
      zoomDelta = 0;
    }
    if (panX !== 0 || panY !== 0) {
      const v = ctx.view.current;
      v.ox -= panX;
      v.oy -= panY;
      const motion = ctx.cameraMotion.current;
      if (motion) {
        motion.targetOx -= panX;
        motion.targetOy -= panY;
        if (motion.anchor) {
          // An anchored zoom re-derives the pan every frame; moving the anchor
          // with the content keeps a mid-zoom pan from being snapped back.
          motion.anchor.x -= panX;
          motion.anchor.y -= panY;
        }
      }
      panX = 0;
      panY = 0;
    }
    ctx.dirty.current = true;
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();

    const rect = ctx.canvas.getBoundingClientRect();
    lastX = e.clientX - rect.left;
    lastY = e.clientY - rect.top;
    ctx.lastWheel.current = performance.now();
    // Line/page wheel modes report a handful of units per notch; without this
    // the same physical gesture zooms ~40x less on those devices.
    const unit = wheelPixels(e.deltaMode, 1);

    if (e.ctrlKey) {
      // Pinch-to-zoom on trackpad (or Ctrl + mouse wheel)
      zoomDelta += e.deltaY * unit;
    } else if (Math.abs(e.deltaX) > 0 || e.shiftKey) {
      // Two-finger trackpad pan or Shift + wheel horizontal scroll
      panX += (e.shiftKey ? e.deltaY : e.deltaX) * unit;
      panY += (e.shiftKey ? 0 : e.deltaY) * unit;
    } else {
      // Standard mouse wheel notch -> zoom at the pointer
      zoomDelta += e.deltaY * unit;
    }

    if (raf === 0) raf = requestAnimationFrame(flush);
  };

  return {
    onWheel,
    cancel: () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
      zoomDelta = 0;
      panX = 0;
      panY = 0;
    },
  };
}
