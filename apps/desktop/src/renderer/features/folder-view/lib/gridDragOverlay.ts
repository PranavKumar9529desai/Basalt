import type { ActiveGridDrag, SettlingGridDrag } from "./gridDragTypes";

export const GRID_DRAG_MINI_PAPER_WIDTH = 110;
export const GRID_DRAG_MINI_PAPER_HEIGHT = 123;
export const GRID_DRAG_MINI_PILL_WIDTH = 220;
export const GRID_DRAG_MINI_PILL_HEIGHT = 40;
export const GRID_DRAG_PICKUP_MS = 200;
export const GRID_DRAG_SETTLE_MS = 180;
const FLIP_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const SETTLE_TARGET_Y_RATIO = 0.56;
const SETTLE_SCALE = 0.65;

export type GridDragOverlayPhase = "pickup" | "active" | "settling";

export interface GridDragOverlayPhaseState {
  readonly collapsed: boolean;
  readonly tracking: boolean;
  readonly expanded: boolean;
}

export interface GridDragOverlayFrame {
  readonly phase: GridDragOverlayPhase;
  readonly isPill: boolean;
  readonly width: number;
  readonly height: number;
  readonly tx: number;
  readonly ty: number;
  readonly sx: number;
  readonly sy: number;
  readonly transform: string;
  readonly transition: string;
  readonly opacity: number;
}

/**
 * Resolve the drag ghost's viewport transform from the latest drag snapshot
 * and its pickup/tracking/settle phase. Pure geometry so the overlay adapter
 * only owns DOM, timers and subscriptions.
 */
export function resolveGridDragOverlayFrame(
  drag: ActiveGridDrag | null,
  settling: SettlingGridDrag | null,
  state: GridDragOverlayPhaseState,
): GridDragOverlayFrame | null {
  const active = drag ?? settling;
  if (!active) return null;
  const isPill = active.isFolder || active.movingCount > 1;
  const width = isPill ? GRID_DRAG_MINI_PILL_WIDTH : GRID_DRAG_MINI_PAPER_WIDTH;
  const height = isPill
    ? GRID_DRAG_MINI_PILL_HEIGHT
    : GRID_DRAG_MINI_PAPER_HEIGHT;
  let phase: GridDragOverlayPhase;
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let transition = "none";
  let opacity = 1;

  if (drag !== null) {
    if (!state.collapsed) {
      phase = "pickup";
      tx = drag.sourceRect.left;
      ty = drag.sourceRect.top;
      sx = drag.sourceRect.width / width;
      sy = drag.sourceRect.height / height;
    } else {
      phase = "active";
      tx = drag.currentX + drag.magneticX - drag.grabX * width;
      ty = drag.currentY + drag.magneticY - drag.grabY * height;
      if (!state.tracking) {
        transition = `transform ${GRID_DRAG_PICKUP_MS}ms ${FLIP_EASING}`;
      }
    }
  } else if (settling !== null) {
    phase = "settling";
    if (!state.expanded) {
      tx = settling.fromX - settling.grabX * width;
      ty = settling.fromY - settling.grabY * height;
    } else {
      tx = settling.targetRect.left + settling.targetRect.width / 2 - width / 2;
      ty =
        settling.targetRect.top +
        settling.targetRect.height * SETTLE_TARGET_Y_RATIO -
        height;
      sx = SETTLE_SCALE;
      sy = SETTLE_SCALE;
      opacity = 0;
      transition = `transform ${GRID_DRAG_SETTLE_MS}ms ${FLIP_EASING}, opacity ${GRID_DRAG_SETTLE_MS}ms ease-out`;
    }
  } else {
    return null;
  }

  return {
    phase,
    isPill,
    width,
    height,
    tx,
    ty,
    sx,
    sy,
    transform: `translate3d(${tx}px, ${ty}px, 0) scale(${sx}, ${sy})`,
    transition,
    opacity,
  };
}
