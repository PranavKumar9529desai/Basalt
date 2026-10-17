import type { ThemeId } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import {
  getThemeTransitionClipPaths,
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  type RevealOrigin,
  type ThemeTransitionShape,
} from "@workspace/ui/lib/themeTransition";

export {
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  type RevealOrigin,
  type ThemeTransitionShape,
  getThemeTransitionClipPaths,
  triggerCrestRing,
  triggerCircularThemeReveal,
} from "@workspace/ui/lib/themeTransition";

/** The DOM id the picker renders its root with. */
export const THEME_PICKER_MODAL_ID = "basalt-theme-picker-modal";

/** Apply a theme to the document element immediately. */
export function applyThemeToDOM(themeId: ThemeId): void {
  applyThemeAttributes(document.documentElement, themeId);
}

/**
 * Run the root clone/WAAPI reveal; `onComplete` applies and persists the theme.
 * Reduced-motion, unsupported-animation, and setup failures complete immediately.
 */
export function runThemeTransition(
  themeId: ThemeId,
  shape: ThemeTransitionShape,
  origin: RevealOrigin | undefined,
  onComplete: () => void,
): void {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const x = origin?.x ?? Math.round(vw / 2);
  const y = origin?.y ?? Math.round(vh / 2);
  const endRadius =
    Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 10;
  const [startClip, endClip] = getThemeTransitionClipPaths(
    shape,
    x,
    y,
    endRadius,
    vw,
    vh,
  );

  const duration = THEME_TRANSITION_DURATION_MS;
  const easing = shape === "star" ? "linear" : THEME_TRANSITION_EASING;
  const supportsReducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const rootEl =
    typeof document !== "undefined" ? document.getElementById("root") : null;
  const supportsAnimate =
    typeof document !== "undefined" &&
    typeof document.body?.animate === "function" &&
    !supportsReducedMotion &&
    Boolean(rootEl);

  // Hide modal DOM immediately so neither snapshot nor live view shows the picker.
  const modalEl =
    typeof document !== "undefined"
      ? document.getElementById(THEME_PICKER_MODAL_ID)
      : null;
  if (modalEl) {
    modalEl.style.display = "none";
  }

  if (supportsAnimate && rootEl) {
    try {
      // Clone the live workspace in its current state (safe DOM snapshot without WebKitGTK ViewTransition freezes).
      const clone = rootEl.cloneNode(true) as HTMLElement;
      clone.id = "basalt-theme-reveal-clone";
      applyThemeAttributes(clone, themeId);

      // Remove modal from clone if present.
      const clonedModal = clone.querySelector(`#${THEME_PICKER_MODAL_ID}`);
      if (clonedModal) {
        clonedModal.remove();
      }

      Object.assign(clone.style, {
        position: "fixed",
        inset: "0",
        zIndex: "99990",
        pointerEvents: "none",
        overflow: "hidden",
        clipPath: startClip,
        willChange: "clip-path",
      });

      document.body.appendChild(clone);

      const anim = clone.animate(
        [{ clipPath: startClip }, { clipPath: endClip }],
        { duration, easing, fill: "forwards" },
      );

      let finalized = false;
      const finalize = () => {
        if (finalized) return;
        finalized = true;
        onComplete();
        if (clone.parentNode) {
          clone.parentNode.removeChild(clone);
        }
      };

      anim.onfinish = finalize;
      setTimeout(finalize, duration + 50);
    } catch {
      onComplete();
    }
  } else {
    // Synchronous fallback (reduced motion or test environments).
    onComplete();
  }
}
