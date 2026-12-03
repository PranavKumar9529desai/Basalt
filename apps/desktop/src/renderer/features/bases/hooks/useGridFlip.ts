import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { parseTransformTranslate } from "../lib/gridDrag";

const GRID_FLIP_TRANSITION = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";

interface CardPosition {
  left: number;
  top: number;
}

/** Configuration for {@link useGridFlip}. */
export interface UseGridFlipOptions {
  containerRef: RefObject<HTMLElement | null>;
  orderKey: string;
  disabled?: boolean;
}

function clearFlipStyles(elements: Iterable<HTMLElement>): void {
  for (const el of elements) {
    el.style.transition = "";
    el.style.transform = "";
  }
}

/**
 * Animates `[data-grid-card-key]` elements inside `containerRef` in 2D using
 * FLIP whenever `orderKey` changes, skipping cleanly when
 * `prefers-reduced-motion: reduce` is active.
 */
export function useGridFlip({
  containerRef,
  orderKey,
  disabled = false,
}: UseGridFlipOptions): void {
  const prevRectsRef = useRef<Map<string, CardPosition>>(new Map());
  const activeElementsRef = useRef<Set<HTMLElement>>(new Set());
  const transitionHandlersRef = useRef<Map<HTMLElement, (event: TransitionEvent) => void>>(
    new Map(),
  );
  const pendingRafRef = useRef<number | null>(null);

  useEffect(() => {
    const activeElements = activeElementsRef.current;
    const transitionHandlers = transitionHandlersRef.current;
    return () => {
      if (pendingRafRef.current !== null) {
        cancelAnimationFrame(pendingRafRef.current);
        pendingRafRef.current = null;
      }
      for (const [el, handler] of transitionHandlers) el.removeEventListener("transitionend", handler);
      transitionHandlers.clear();
      clearFlipStyles(activeElements);
      activeElements.clear();
    };
  }, []);

  useLayoutEffect(() => {
    if (pendingRafRef.current !== null) {
      cancelAnimationFrame(pendingRafRef.current);
      pendingRafRef.current = null;
    }
    for (const [el, handler] of transitionHandlersRef.current) {
      el.removeEventListener("transitionend", handler);
    }
    transitionHandlersRef.current.clear();

    const container = containerRef.current;
    if (!container || disabled || prefersReducedMotion()) {
      clearFlipStyles(activeElementsRef.current);
      activeElementsRef.current.clear();
      prevRectsRef.current.clear();
      return;
    }

    const elements = Array.from(container.querySelectorAll<HTMLElement>("[data-grid-card-key]"));

    // Capture any in-flight CSS transition offset before clearing transforms so
    // rapid reorders continue smoothly from each card's current visual position.
    const inFlightOffsets = new Map<HTMLElement, { tx: number; ty: number }>();
    for (const el of activeElementsRef.current) {
      if (el.isConnected) {
        inFlightOffsets.set(el, parseTransformTranslate(window.getComputedStyle(el).transform));
      }
      el.style.setProperty("transition", "none");
      el.style.setProperty("transform", "");
    }
    activeElementsRef.current.clear();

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

      const prev = prevRectsRef.current.get(key);
      if (!prev) continue;
      const inFlight = inFlightOffsets.get(el);
      const dx = prev.left + (inFlight?.tx ?? 0) - relLeft;
      const dy = prev.top + (inFlight?.ty ?? 0) - relTop;

      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        activeElementsRef.current.add(el);
        animated.push(el);
      }
    }

    prevRectsRef.current = nextRects;
    if (animated.length === 0) return;

    pendingRafRef.current = requestAnimationFrame(() => {
      pendingRafRef.current = null;
      // Flush inverted transforms before enabling the transition.
      void container.offsetHeight;
      for (const el of animated) {
        el.style.transition = GRID_FLIP_TRANSITION;
        el.style.transform = "";
        const onTransitionEnd = (event: TransitionEvent) => {
          if (event.target !== el || event.propertyName !== "transform") return;
          el.removeEventListener("transitionend", onTransitionEnd);
          transitionHandlersRef.current.delete(el);
          activeElementsRef.current.delete(el);
          clearFlipStyles([el]);
        };
        el.addEventListener("transitionend", onTransitionEnd);
        transitionHandlersRef.current.set(el, onTransitionEnd);
      }
    });
  }, [containerRef, orderKey, disabled]);
}
