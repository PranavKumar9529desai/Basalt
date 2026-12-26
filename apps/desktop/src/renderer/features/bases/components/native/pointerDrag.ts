/**
 * Shared pointer-driven drag session for native Bases layouts (ADR-0151):
 * threshold pickup, ghost, drag shield, Escape/pointercancel, click
 * suppression, auto-scroll and cleanup. Lifetime is owned by the caller.
 */
export const BASE_DRAG_THRESHOLD_PX = 5;

export interface PointerDragGhost {
  readonly element: HTMLElement;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface PointerDragSpec {
  readonly scrollEl?: HTMLElement | null;
  readonly ghost?: PointerDragGhost | null;
  readonly onActivate?: () => void;
  readonly onMove?: (clientX: number, clientY: number) => void;
  readonly onScroll?: () => void;
  readonly onDrop?: (clientX: number, clientY: number) => void;
  readonly onCancel?: () => void;
}

interface PendingDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly spec: PointerDragSpec;
  readonly sourceEl: HTMLElement;
  activated: boolean;
  lastX: number;
  lastY: number;
  ghostEl: HTMLElement | null;
  shieldEl: HTMLElement | null;
  cleanup: () => void;
  scrollFrame: number;
}

export interface PointerDragController {
  begin(
    event: PointerEvent,
    sourceEl: HTMLElement,
    spec: PointerDragSpec,
  ): void;
  consumeClickSuppression(): boolean;
  isDragging(): boolean;
  destroy(): void;
}

function removeNode(node: HTMLElement | null): void {
  node?.remove();
}

function stopAutoScroll(drag: PendingDrag): void {
  if (drag.scrollFrame) {
    cancelAnimationFrame(drag.scrollFrame);
    drag.scrollFrame = 0;
  }
}

function createGhostShell(ghost: PointerDragGhost): HTMLElement {
  ghost.element.style.pointerEvents = "none";
  ghost.element.style.position = "fixed";
  ghost.element.style.left = "0";
  ghost.element.style.top = "0";
  ghost.element.style.zIndex = "90";
  document.body.appendChild(ghost.element);
  return ghost.element;
}

function createShield(): HTMLElement {
  const shield = document.createElement("div");
  shield.setAttribute("aria-hidden", "true");
  shield.className = "fixed inset-0 z-[85] cursor-grabbing";
  document.body.appendChild(shield);
  return shield;
}

export function createPointerDragController(): PointerDragController {
  let destroyed = false;
  let active: PendingDrag | null = null;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;
  let clickCapture: ((event: Event) => void) | null = null;

  const clearSuppression = () => {
    suppressClick = false;
    if (suppressTimer !== null) {
      clearTimeout(suppressTimer);
      suppressTimer = null;
    }
    if (clickCapture) {
      window.removeEventListener("click", clickCapture, true);
      clickCapture = null;
    }
  };

  const finish = (drag: PendingDrag, commit: boolean, viaPointer: boolean) => {
    stopAutoScroll(drag);
    drag.cleanup();
    if (active === drag) active = null;
    removeNode(drag.ghostEl);
    removeNode(drag.shieldEl);
    drag.ghostEl = null;
    drag.shieldEl = null;
    if (!drag.activated) {
      if (!commit) drag.spec.onCancel?.();
      return;
    }
    if (commit) drag.spec.onDrop?.(drag.lastX, drag.lastY);
    else drag.spec.onCancel?.();
    if (viaPointer) {
      suppressClick = true;
      const swallow = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        clearSuppression();
      };
      clickCapture = swallow;
      window.addEventListener("click", swallow, true);
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      suppressTimer = setTimeout(clearSuppression, 0);
    }
  };

  return {
    begin(event, sourceEl, spec) {
      if (destroyed || active) return;
      if (typeof event.button === "number" && event.button !== 0) return;
      const threshold = BASE_DRAG_THRESHOLD_PX;
      const drag: PendingDrag = {
        pointerId: typeof event.pointerId === "number" ? event.pointerId : 1,
        startX: event.clientX,
        startY: event.clientY,
        spec,
        sourceEl,
        activated: false,
        lastX: event.clientX,
        lastY: event.clientY,
        ghostEl: null,
        shieldEl: null,
        cleanup: () => undefined,
        scrollFrame: 0,
      };
      active = drag;
      try {
        sourceEl.setPointerCapture?.(drag.pointerId);
      } catch {
        // Pointer capture is best-effort in jsdom/electron edge cases.
      }

      const autoScroll = () => {
        if (!drag.activated || !spec.scrollEl) return;
        const rect = spec.scrollEl.getBoundingClientRect();
        const edge = 36;
        let delta = 0;
        if (drag.lastY < rect.top + edge) delta = -14;
        else if (drag.lastY > rect.bottom - edge) delta = 14;
        if (delta !== 0) {
          spec.scrollEl.scrollTop += delta;
          spec.onScroll?.();
          spec.onMove?.(drag.lastX, drag.lastY);
        }
        drag.scrollFrame = requestAnimationFrame(autoScroll);
      };

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== drag.pointerId && moveEvent.pointerId !== undefined) {
          // jsdom/MouseEvent dispatches may omit pointerId.
          if (moveEvent.pointerId !== 0) return;
        }
        drag.lastX = moveEvent.clientX;
        drag.lastY = moveEvent.clientY;
        if (!drag.activated) {
          const dx = moveEvent.clientX - drag.startX;
          const dy = moveEvent.clientY - drag.startY;
          if (Math.hypot(dx, dy) < threshold) return;
          drag.activated = true;
          if (spec.ghost) drag.ghostEl = createGhostShell(spec.ghost);
          drag.shieldEl = createShield();
          spec.onActivate?.();
          if (spec.scrollEl && typeof requestAnimationFrame === "function") {
            drag.scrollFrame = requestAnimationFrame(autoScroll);
          }
        }
        if (drag.ghostEl && spec.ghost) {
          drag.ghostEl.style.transform = `translate3d(${
            moveEvent.clientX - spec.ghost.offsetX
          }px, ${moveEvent.clientY - spec.ghost.offsetY}px, 0)`;
        }
        spec.onMove?.(moveEvent.clientX, moveEvent.clientY);
      };
      const onUp = (upEvent: PointerEvent) => {
        drag.lastX = upEvent.clientX;
        drag.lastY = upEvent.clientY;
        finish(drag, true, true);
      };
      const onCancel = () => finish(drag, false, false);
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        finish(drag, false, false);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKeyDown);
      drag.cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
    consumeClickSuppression() {
      const suppressed = suppressClick;
      clearSuppression();
      return suppressed;
    },
    isDragging() {
      return active !== null && active.activated;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (active) finish(active, false, false);
      clearSuppression();
    },
  };
}

export interface DropTargetSnapshot {
  readonly id: string;
  readonly element: HTMLElement;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function snapshotDropTargets(
  root: HTMLElement,
  attribute: string,
): DropTargetSnapshot[] {
  const out: DropTargetSnapshot[] = [];
  for (const element of Array.from(
    root.querySelectorAll<HTMLElement>(`[${attribute}]`),
  )) {
    const id = element.getAttribute(attribute);
    if (!id) continue;
    const rect = element.getBoundingClientRect();
    out.push({
      id,
      element,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    });
  }
  return out;
}

export function dropTargetAt(
  targets: readonly DropTargetSnapshot[],
  clientX: number,
  clientY: number,
): DropTargetSnapshot | null {
  for (const target of targets) {
    if (
      clientX >= target.left &&
      clientX <= target.right &&
      clientY >= target.top &&
      clientY <= target.bottom
    ) {
      return target;
    }
  }
  return null;
}

export function setDropHighlight(
  previous: DropTargetSnapshot | null,
  next: DropTargetSnapshot | null,
): DropTargetSnapshot | null {
  if (previous && previous.id !== next?.id) {
    delete previous.element.dataset.dropTarget;
  }
  if (next) next.element.dataset.dropTarget = "true";
  return next;
}
