//! Camera control: fit-to-viewport, center-on-node (snap), and world→screen
//! projection used by interactions, the draw loop, and overlay labels.

import type { EngineContext } from "./context";
import {
  MAX_SCALE,
  MIN_SCALE,
  centerView,
  fitView,
  toScreen,
} from "../../lib/geometry";

/** World → screen projection under the current view transform. */
export function project(
  ctx: EngineContext,
  wx: number,
  wy: number,
): [number, number] {
  return toScreen(wx, wy, ctx.viewRef.current);
}

export function syncCameraMotion(ctx: EngineContext): void {
  const v = ctx.viewRef.current;
  ctx.cameraMotionRef.current = {
    targetScale: v.scale,
    targetOx: v.ox,
    targetOy: v.oy,
  };
}

/** Advance the camera toward its target without overshoot. */
export function advanceCamera(ctx: EngineContext): boolean {
  const motion = ctx.cameraMotionRef.current;
  if (!motion) {
    syncCameraMotion(ctx);
    return false;
  }
  const v = ctx.viewRef.current;
  const ease = 0.85;
  v.scale += (motion.targetScale - v.scale) * ease;
  v.ox += (motion.targetOx - v.ox) * ease;
  v.oy += (motion.targetOy - v.oy) * ease;
  v.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.scale));
  const settled =
    Math.abs(motion.targetScale - v.scale) < 0.001 &&
    Math.abs(motion.targetOx - v.ox) < 0.05 &&
    Math.abs(motion.targetOy - v.oy) < 0.05;
  if (settled) {
    v.scale = motion.targetScale;
    v.ox = motion.targetOx;
    v.oy = motion.targetOy;
  }
  return !settled;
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
  ctx.viewRef.current.fitted = true;
  syncCameraMotion(ctx);
  ctx.dirtyRef.current = true;
}
/** Fly the camera to a node (snap): center it and zoom to a readable scale. */
export function centerOn(ctx: EngineContext, full: number): void {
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
  syncCameraMotion(ctx);
  ctx.dirtyRef.current = true;
}

/** Wire the stable call-throughs (`fitRef`/`centerOnRef`) to the fns above. */
export function initCamera(ctx: EngineContext): void {
  ctx.fitRef.current = () => fit(ctx);
  ctx.centerOnRef.current = (full: number) => centerOn(ctx, full);
  ctx.syncCameraRef.current = () => syncCameraMotion(ctx);
}
