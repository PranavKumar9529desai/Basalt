import { DisposableStore } from "@workspace/utils/pure";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { parseTransformTranslate } from "./gridDrag";

const GRID_FLIP_TRANSITION =
  "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";

interface CardPosition {
  left: number;
  top: number;
}

function clearFlipStyles(elements: Iterable<HTMLElement>): void {
  for (const el of elements) {
    el.style.transition = "";
    el.style.transform = "";
  }
}

export interface GridFlipController {
  /** Snapshot current card positions and animate from the previous order. */
  update(orderKey: string, disabled?: boolean): void;
  destroy(): void;
}

/**
 * Native view-owned FLIP controller for `[data-grid-card-key]` elements.
 * Animates genuine reorder changes and cleans up every transition listener,
 * rAF, and inline transform on destroy.
 */
export function createGridFlip(
  getContainer: () => HTMLElement | null,
): GridFlipController {
  const disposables = new DisposableStore();
  const prevRects = new Map<string, CardPosition>();
  const activeElements = new Set<HTMLElement>();
  const transitionHandlers = new Map<
    HTMLElement,
    (event: TransitionEvent) => void
  >();
  let pendingRaf: number | null = null;
  let destroyed = false;

  const cancelPending = () => {
    if (pendingRaf !== null) cancelAnimationFrame(pendingRaf);
    pendingRaf = null;
  };
  const removeAllHandlers = () => {
    for (const [el, handler] of transitionHandlers) {
      el.removeEventListener("transitionend", handler);
    }
    transitionHandlers.clear();
  };
  disposables.add(() => {
    cancelPending();
    removeAllHandlers();
    clearFlipStyles(activeElements);
    activeElements.clear();
    prevRects.clear();
  });

  return {
    update(_orderKey, disabled = false) {
      if (destroyed) return;
      cancelPending();
      removeAllHandlers();
      const container = getContainer();
      if (!container || disabled || prefersReducedMotion()) {
        clearFlipStyles(activeElements);
        activeElements.clear();
        prevRects.clear();
        return;
      }
      const elements = Array.from(
        container.querySelectorAll<HTMLElement>("[data-grid-card-key]"),
      );
      const inFlightOffsets = new Map<
        HTMLElement,
        { tx: number; ty: number }
      >();
      for (const el of activeElements) {
        if (el.isConnected) {
          inFlightOffsets.set(
            el,
            parseTransformTranslate(window.getComputedStyle(el).transform),
          );
        }
        el.style.setProperty("transition", "none");
        el.style.setProperty("transform", "");
      }
      activeElements.clear();

      const containerRect = container.getBoundingClientRect();
      const { scrollLeft, scrollTop } = container;
      const nextRects = new Map<string, CardPosition>();
      const animated: HTMLElement[] = [];
      for (const el of elements) {
        const key = el.dataset.gridCardKey;
        if (!key) continue;
        const rect = el.getBoundingClientRect();
        const relLeft = rect.left - containerRect.left + scrollLeft;
        const relTop = rect.top - containerRect.top + scrollTop;
        nextRects.set(key, { left: relLeft, top: relTop });
        if (el.dataset.draggingCard === "true") continue;
        const prev = prevRects.get(key);
        if (!prev) continue;
        const inFlight = inFlightOffsets.get(el);
        const dx = prev.left + (inFlight?.tx ?? 0) - relLeft;
        const dy = prev.top + (inFlight?.ty ?? 0) - relTop;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          el.style.transition = "none";
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          activeElements.add(el);
          animated.push(el);
        }
      }
      prevRects.clear();
      for (const [key, pos] of nextRects) prevRects.set(key, pos);
      if (animated.length === 0) return;
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = null;
        if (destroyed) return;
        void container.offsetHeight;
        for (const el of animated) {
          el.style.transition = GRID_FLIP_TRANSITION;
          el.style.transform = "";
          const onTransitionEnd = (event: TransitionEvent) => {
            if (event.target !== el || event.propertyName !== "transform") {
              return;
            }
            el.removeEventListener("transitionend", onTransitionEnd);
            transitionHandlers.delete(el);
            activeElements.delete(el);
            clearFlipStyles([el]);
          };
          el.addEventListener("transitionend", onTransitionEnd);
          transitionHandlers.set(el, onTransitionEnd);
        }
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
    },
  };
}
