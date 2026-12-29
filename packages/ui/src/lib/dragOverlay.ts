/**
 * Viewport-safe drag ghost and insertion-pill overlay mounted on
 * `document.body` so leaf `contain: strict` layout containment does not
 * offset `position: fixed` viewport coordinates.
 *
 * Positions exclusively with compositor `translate3d` transforms and pairs
 * its active lifetime with the ref-counted `acquireDragShield()`.
 */
import type { DropRect } from "./dragGeometry";
import { acquireDragShield } from "./dragShield";

export type DragIndicatorOrientation = "horizontal" | "vertical";

export interface ViewportDragOverlayOptions {
  readonly host?: HTMLElement;
}

export interface ViewportDragOverlay {
  readonly ghostEl: HTMLElement | null;
  readonly indicatorEl: HTMLElement | null;
  showGhost(
    content: HTMLElement,
    x: number,
    y: number,
    width?: number,
  ): void;
  moveGhost(x: number, y: number): void;
  setIndicator(
    rect: DropRect | null,
    orientation: DragIndicatorOrientation,
  ): void;
  clear(): void;
  destroy(): void;
}

const GHOST_CLASS =
  "box-border pointer-events-none fixed left-0 top-0 z-[110] will-change-transform";
const INDICATOR_CLASS =
  "box-border pointer-events-none fixed left-0 top-0 z-[105] rounded-[var(--sat-radius-pill)] bg-[var(--sat-accent-primary)] will-change-transform";

export function createViewportDragOverlay(
  options: ViewportDragOverlayOptions = {},
): ViewportDragOverlay {
  const resolveHost = (): HTMLElement | null => {
    if (options.host) return options.host;
    return typeof document !== "undefined" ? document.body : null;
  };

  let ghostEl: HTMLElement | null = null;
  let indicatorEl: HTMLElement | null = null;
  let releaseShield: (() => void) | null = null;

  const ensureShield = () => {
    if (releaseShield === null) {
      releaseShield = acquireDragShield();
    }
  };

  const dropShield = () => {
    if (releaseShield !== null) {
      const release = releaseShield;
      releaseShield = null;
      release();
    }
  };

  const applyTransform = (el: HTMLElement, x: number, y: number) => {
    const next = `translate3d(${x}px, ${y}px, 0)`;
    if (el.style.transform !== next) el.style.transform = next;
  };

  const showGhost = (
    content: HTMLElement,
    x: number,
    y: number,
    width?: number,
  ) => {
    const host = resolveHost();
    if (!host) return;
    ensureShield();
    if (!ghostEl) {
      ghostEl = document.createElement("div");
      ghostEl.className = GHOST_CLASS;
      ghostEl.setAttribute("aria-hidden", "true");
      ghostEl.setAttribute("data-drag-ghost", "");
    }
    ghostEl.replaceChildren(content);
    ghostEl.style.width =
      typeof width === "number" && Number.isFinite(width) && width > 0
        ? `${width}px`
        : "";
    applyTransform(ghostEl, x, y);
    if (!ghostEl.isConnected) host.appendChild(ghostEl);
  };

  const moveGhost = (x: number, y: number) => {
    if (!ghostEl) return;
    applyTransform(ghostEl, x, y);
  };

  const setIndicator = (
    rect: DropRect | null,
    orientation: DragIndicatorOrientation,
  ) => {
    const host = resolveHost();
    if (!rect || !host) {
      indicatorEl?.remove();
      return;
    }
    if (!indicatorEl) {
      indicatorEl = document.createElement("div");
      indicatorEl.className = INDICATOR_CLASS;
      indicatorEl.setAttribute("aria-hidden", "true");
      indicatorEl.setAttribute("data-drag-indicator", "");
    }
    indicatorEl.dataset.orientation = orientation;
    const width = `${Math.max(0, rect.width)}px`;
    const height = `${Math.max(0, rect.height)}px`;
    if (indicatorEl.style.width !== width) indicatorEl.style.width = width;
    if (indicatorEl.style.height !== height) indicatorEl.style.height = height;
    applyTransform(indicatorEl, rect.x, rect.y);
    if (!indicatorEl.isConnected) host.appendChild(indicatorEl);
  };

  const clear = () => {
    ghostEl?.remove();
    ghostEl?.replaceChildren();
    indicatorEl?.remove();
    dropShield();
  };

  return {
    get ghostEl() {
      return ghostEl;
    },
    get indicatorEl() {
      return indicatorEl;
    },
    showGhost,
    moveGhost,
    setIndicator,
    clear,
    destroy() {
      clear();
      ghostEl = null;
      indicatorEl = null;
    },
  };
}
