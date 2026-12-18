/** Viewport geometry for one floating context-menu panel. */

export interface PlacementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacementSize {
  width: number;
  height: number;
}

export type PanelSide = "bottom" | "top" | "right" | "left";

export interface PanelPlacement {
  x: number;
  y: number;
  side: PanelSide;
}

export interface PlacementOptions {
  padding?: number;
  gap?: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Place a panel against an anchor: preferred side first, flipped to the
 * opposite side when it would overflow, then clamped into the viewport on both
 * axes. Pure geometry so the renderer can be tested without layout (jsdom
 * reports zero rects).
 *
 * `beside` anchors a submenu to its trigger row, `below` a root menu to the
 * pointer point (a zero-sized rect).
 */
export function placePanel(
  anchor: PlacementRect,
  size: PlacementSize,
  viewport: PlacementSize,
  preferred: "beside" | "below",
  { padding = 8, gap = 4 }: PlacementOptions = {},
): PanelPlacement {
  let side: PanelSide;
  let x: number;
  let y: number;
  if (preferred === "beside") {
    side = "right";
    x = anchor.x + anchor.width + gap;
    if (x + size.width > viewport.width - padding) {
      side = "left";
      x = anchor.x - size.width - gap;
    }
    y = anchor.y;
  } else {
    side = "bottom";
    y = anchor.y + anchor.height + gap;
    if (y + size.height > viewport.height - padding) {
      side = "top";
      y = anchor.y - size.height - gap;
    }
    x = anchor.x;
  }
  return {
    x: clamp(x, padding, viewport.width - size.width - padding),
    y: clamp(y, padding, viewport.height - size.height - padding),
    side,
  };
}
