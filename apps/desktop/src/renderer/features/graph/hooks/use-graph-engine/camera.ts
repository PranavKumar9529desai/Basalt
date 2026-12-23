//! Camera control: fit-to-viewport, center-on-node (snap), and the per-frame
//! integrator that runs the wheel/keyboard intents. The integrator is a port of
//! Obsidian's `updateZoom` (`recovered/modules/entry.js:148639`): the scale
//! closes a fixed *fraction* of its remaining ratio per frame while the pan is
//! re-derived from a screen anchor, so a zoom never drifts under the cursor.

import type { EngineContext } from "./context";
import { createCameraMotion } from "../../lib/cameraMotion";
import {
  MAX_SCALE,
  MIN_SCALE,
  centerView,
  fitCoreView,
  fitView,
  openView,
  toScreen,
} from "../../lib/geometry";

/** Share of the remaining zoom gap closed per 60 Hz frame. Obsidian's
 *  `t$(scale, target, 0.85)` keeps 85% of the current value — 15% per frame. */
const ZOOM_STEP = 0.15;
/** Stop easing once the scale is within this ratio of its target (Obsidian). */
const ZOOM_SETTLE_RATIO = 0.01;
/** Pan/velocity deadband in CSS px. */
const PAN_SETTLE_PX = 0.05;
/** Held zoom key: 3% per frame, 10% with shift (Obsidian `keyboardActions`). */
const KEY_ZOOM_STEP = 0.03;
const KEY_ZOOM_FAST_STEP = 0.1;
/** Held arrow key pan speed in CSS px/ms, 3x with shift (Obsidian's `panv`). */
const KEY_PAN_SPEED = 1;
const KEY_PAN_FAST_SPEED = 3;
/** Velocity retention per 60 Hz frame: 10% of the gap closed each frame. */
const VELOCITY_RETENTION = 0.9;
/** Every per-frame constant above is calibrated against this frame time. */
const REFERENCE_FRAME_MS = 16.67;
/** Below this the released-pan velocity is treated as stopped (CSS px/ms). */
const VELOCITY_STOP = 0.02;

/** Time factor for the per-frame constants, so 120/144 Hz matches 60 Hz. */
function frameFactor(dtMs: number): number {
  return Math.min(4, Math.max(0.25, dtMs / REFERENCE_FRAME_MS));
}

/** World → screen projection under the current view transform. */
export function project(
  ctx: EngineContext,
  wx: number,
  wy: number,
): [number, number] {
  return toScreen(wx, wy, ctx.viewRef.current);
}

function syncCameraMotion(ctx: EngineContext): void {
  const v = ctx.viewRef.current;
  ctx.cameraMotionRef.current = createCameraMotion(v);
}

/** Adopt a just-computed view: mark the camera resolved, mirror it as the
 *  motion target, and repaint. Every view-setting function ends here. */
function commitView(ctx: EngineContext): void {
  ctx.viewRef.current.placed = true;
  syncCameraMotion(ctx);
  ctx.dirtyRef.current = true;
}

/**
 * Run one frame of camera motion: held keys, released-pan inertia, anchored
 * zoom easing, then the pan flight. Returns true while anything is still
 * moving. `dtMs` is the frame time; the default is the 60 Hz reference.
 */
export function advanceCamera(
  ctx: EngineContext,
  dtMs = REFERENCE_FRAME_MS,
): boolean {
  const v = ctx.viewRef.current;
  const motion =
    ctx.cameraMotionRef.current ?? (ctx.cameraMotionRef.current = createCameraMotion(v));
  const k = frameFactor(dtMs);
  // Clamped frame time: a background tab can hand us a multi-second gap, and a
  // velocity applied over it would teleport the camera.
  const frameMs = REFERENCE_FRAME_MS * k;
  const canvas = ctx.glRef?.current;
  let active = false;

  // Held keys write the same target the wheel writes, so zoom always settles
  // through the one integrator (Obsidian's `keyboardActions`).
  const keys = ctx.keysRef?.current;
  const velocity = ctx.panVelocityRef?.current;
  // A held key or a live glide is a camera gesture too: keep the physics gate
  // closed while it runs (one 25k sim step costs an entire scene).
  if (
    keys?.zoomIn ||
    keys?.zoomOut ||
    keys?.up ||
    keys?.down ||
    keys?.left ||
    keys?.right ||
    (velocity && (velocity.x !== 0 || velocity.y !== 0))
  ) {
    ctx.lastWheelRef.current = performance.now();
  }
  if (keys?.zoomIn || keys?.zoomOut) {
    const zoomStep = keys.fast ? KEY_ZOOM_FAST_STEP : KEY_ZOOM_STEP;
    const factor = Math.pow(1 + zoomStep, keys.zoomIn ? k : -k);
    // Keyboard zoom is always canvas-centre anchored (Obsidian).
    motion.anchor = canvas
      ? { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
      : null;
    motion.targetScale = Math.max(
      MIN_SCALE,
      Math.min(MAX_SCALE, motion.targetScale * factor),
    );
  }

  // Pan velocity (released drag inertia and held arrows): CSS px/ms, so it is
  // frame-rate independent by construction. Applied BEFORE the velocity is
  // retargeted, matching Obsidian's render order (`panX += panv`, then
  // `panv = t$(panv, target, 0.9)`).
  if (velocity && (velocity.x !== 0 || velocity.y !== 0)) {
    const dx = velocity.x * frameMs;
    const dy = velocity.y * frameMs;
    v.ox += dx;
    v.oy += dy;
    motion.targetOx += dx;
    motion.targetOy += dy;
    active = true;
  }
  if (velocity) {
    // Obsidian's ArrowLeft/Up move the *viewport* left/up, i.e. the content
    // right/down: +panX / +panY.
    const dirX = (keys?.left ? 1 : 0) - (keys?.right ? 1 : 0);
    const dirY = (keys?.up ? 1 : 0) - (keys?.down ? 1 : 0);
    // An arrow is an explicit pan, so it takes the pan back from a still-
    // settling zoom anchor instead of being overwritten by it.
    if (dirX !== 0 || dirY !== 0) motion.anchor = null;
    const speed = keys?.fast ? KEY_PAN_FAST_SPEED : KEY_PAN_SPEED;
    const decay = 1 - Math.pow(VELOCITY_RETENTION, k);
    velocity.x += (dirX * speed - velocity.x) * decay;
    velocity.y += (dirY * speed - velocity.y) * decay;
    if (dirX === 0 && Math.abs(velocity.x) < VELOCITY_STOP) velocity.x = 0;
    if (dirY === 0 && Math.abs(velocity.y) < VELOCITY_STOP) velocity.y = 0;
  }

  // Zoom: close a fixed share of the remaining ratio, then either glue the
  // anchored world point or leave the pan to the flight below.
  const target = motion.targetScale;
  const step = 1 - Math.pow(1 - ZOOM_STEP, k);
  const offRatio = Math.abs(target / Math.max(v.scale, MIN_SCALE) - 1);
  const nextScale =
    offRatio >= ZOOM_SETTLE_RATIO
      ? Math.max(
          MIN_SCALE,
          Math.min(MAX_SCALE, v.scale + (target - v.scale) * step),
        )
      : target;
  if (nextScale !== v.scale) {
    if (motion.anchor) {
      // World point under the anchor, captured at the current scale, then
      // re-projected at the new one: the zoom never slides out from under it.
      const { x: ax, y: ay } = motion.anchor;
      const wx = (ax - v.ox) / v.scale;
      const wy = (ay - v.oy) / v.scale;
      v.scale = nextScale;
      v.ox = ax - wx * v.scale;
      v.oy = ay - wy * v.scale;
    } else {
      v.scale = nextScale;
    }
    active = true;
  }

  if (motion.anchor) {
    // Anchored zoom owns the pan; keep the derived target in sync so a later
    // flight starts from where the camera actually is.
    motion.targetOx = v.ox;
    motion.targetOy = v.oy;
  } else {
    const ex = motion.targetOx - v.ox;
    const ey = motion.targetOy - v.oy;
    if (Math.abs(ex) > PAN_SETTLE_PX || Math.abs(ey) > PAN_SETTLE_PX) {
      v.ox += ex * step;
      v.oy += ey * step;
      active = true;
    } else if (ex !== 0 || ey !== 0) {
      v.ox = motion.targetOx;
      v.oy = motion.targetOy;
    }
  }
  return active;
}

/** Check if the current camera transform has any visible nodes in or near the canvas. */
export function isCameraViewingScene(
  view: { scale: number; ox: number; oy: number },
  positions: Float32Array,
  count: number,
  width: number,
  height: number,
): boolean {
  if (count === 0 || width <= 0 || height <= 0) return true;
  if (view.scale <= MIN_SCALE * 1.5 && count < 5000) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 2] * view.scale + view.ox;
    const y = positions[i * 2 + 1] * view.scale + view.oy;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return false;
  }
  if (maxX < -100 || minX > width + 100 || maxY < -100 || minY > height + 100) {
    return false;
  }
  return true;
}

/** Auto-fit the visible subset into the canvas (initial graph + Fit action). */
export function fit(ctx: EngineContext): void {
  const f = ctx.frameRef.current;
  const count = ctx.activeMapRef.current.length;
  const canvas = ctx.glRef.current;
  const width = canvas?.clientWidth ?? 0;
  const height = canvas?.clientHeight ?? 0;
  if (
    !f ||
    !f.positions ||
    f.positions.length < count * 2 ||
    count === 0 ||
    width <= 0 ||
    height <= 0
  ) {
    return;
  }
  fitView(
    ctx.viewRef.current,
    f.positions,
    count,
    width,
    height,
  );
  commitView(ctx);
}
/** Fly the camera to a node (snap): center it and zoom to a readable scale. */
function centerOn(ctx: EngineContext, full: number): void {
  const f = ctx.frameRef.current;
  const sub = ctx.activeMapRef.current.indexOf(full);
  if (!f || sub < 0 || sub * 2 + 1 >= f.positions.length) return;
  const canvas = ctx.glRef.current;
  const width = canvas?.clientWidth ?? 0;
  const height = canvas?.clientHeight ?? 0;
  if (width <= 0 || height <= 0) return;
  centerView(
    ctx.viewRef.current,
    f.positions[sub * 2],
    f.positions[sub * 2 + 1],
    width,
    height,
  );
  commitView(ctx);
}

/**
 * First frame of a graph with no remembered camera: fit the 95% core of
 * positions (clamped to `<= 1.0`), falling back to `openView` if no positions
 * exist yet.
 */
export function open(ctx: EngineContext): void {
  const canvas = ctx.glRef.current;
  const width = canvas?.clientWidth ?? 0;
  const height = canvas?.clientHeight ?? 0;
  if (width <= 0 || height <= 0) return;
  const f = ctx.frameRef.current;
  const count = ctx.activeMapRef.current.length;
  if (f && f.positions && f.positions.length >= count * 2 && count > 0) {
    fitCoreView(ctx.viewRef.current, f.positions, count, width, height, 1.0);
  } else {
    openView(ctx.viewRef.current, width, height);
  }
  commitView(ctx);
}

/**
 * Guarantee the camera frames visible nodes after session open/refresh:
 * - Unplaced camera: calls `open(ctx)`.
 * - Placed camera that drifted off-scene, or a narrow query/local result:
 *   refits with `fitCoreView`.
 */
export function ensureCameraVisible(
  ctx: EngineContext,
  autoRefitNarrow: boolean,
): void {
  if (!ctx.viewRef.current.placed) {
    open(ctx);
    return;
  }
  const f = ctx.frameRef.current;
  const count = ctx.activeMapRef.current.length;
  const canvas = ctx.glRef.current;
  const width = canvas?.clientWidth ?? 0;
  const height = canvas?.clientHeight ?? 0;
  if (!f || count === 0 || width <= 0 || height <= 0) return;
  const visible = isCameraViewingScene(
    ctx.viewRef.current,
    f.positions,
    count,
    width,
    height,
  );
  if (!visible || (autoRefitNarrow && count > 0 && count < 500)) {
    fitCoreView(ctx.viewRef.current, f.positions, count, width, height, 1.0);
    commitView(ctx);
  }
}

/** Wire the stable call-throughs (`fitRef`/`centerOnRef`). */
export function initCamera(ctx: EngineContext): void {
  ctx.fitRef.current = () => fit(ctx);
  ctx.centerOnRef.current = (full: number) => centerOn(ctx, full);
  ctx.syncCameraRef.current = () => syncCameraMotion(ctx);
}
