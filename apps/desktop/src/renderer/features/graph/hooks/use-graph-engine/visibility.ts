//! Leaf-visibility gating for the graph engine (ADR-0140 decision 31, #496).
//!
//! A hidden graph leaf consumes ~zero CPU: no sim pump, no worker ticks,
//! no repaint. Visibility is the canvas intersecting the viewport AND the
//! document being visible. Transitions pause/resume the WASM worker, notify
//! subscribers (the draw loop stops/restarts its rAF; the loader flushes a
//! refresh it deferred while hidden), and mark the frame dirty on show so the
//! restored leaf repaints immediately without a remount.

import type { EngineContext } from "./context";

export interface LeafVisibility {
  destroy: () => void;
}

/**
 * Observe the GL canvas for intersection changes plus document visibility.
 * Defaults to visible until an observer reports otherwise (jsdom/bench
 * environments without IntersectionObserver still run the engine).
 */
export function attachLeafVisibility(ctx: EngineContext): LeafVisibility {
  const target = ctx.glRef.current ?? ctx.wrapRef.current;
  let intersecting = true;

  const apply = (): void => {
    const docHidden =
      typeof document !== "undefined" && document.hidden === true;
    const visible = intersecting && !docHidden;
    if (visible === ctx.visibleRef.current) return;
    ctx.visibleRef.current = visible;
    if (visible) {
      ctx.dirtyRef.current = true;
      ctx.workerRef.current?.postMessage({ action: "resume" });
    } else {
      ctx.workerRef.current?.postMessage({ action: "pause" });
    }
    ctx.visibilityListenersRef.current?.forEach((listener) => {
      listener(visible);
    });
  };

  let observer: IntersectionObserver | null = null;
  if (
    target &&
    typeof IntersectionObserver !== "undefined" &&
    typeof target === "object"
  ) {
    observer = new IntersectionObserver(
      (entries) => {
        intersecting = entries.some((entry) => entry.isIntersecting);
        apply();
      },
      { threshold: 0 },
    );
    observer.observe(target as Element);
  }

  const onVisibilityChange = (): void => apply();
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
    // Sync the initial state if the document starts hidden.
    apply();
  }

  return {
    destroy: () => {
      observer?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    },
  };
}
