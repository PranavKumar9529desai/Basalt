import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
  themeMode,
  themes,
  type ThemeId,
} from "@workspace/theme/manifest";
import { setSetting } from "./settings-data";

/** Coordinates for anchoring the theme change ripple reveal animation. */
export interface RevealOrigin {
  x: number;
  y: number;
}

/** Zustand store for live theme preview state. */
interface LiveThemePreviewStore {
  /** Whether the theme picker modal is open. */
  isOpen: boolean;
  /** The theme that was active when the picker was opened. */
  initialThemeId: ThemeId | null;
  /** The currently highlighted/previewed theme candidate. */
  candidateThemeId: ThemeId | null;

  /** Open the preview with the current theme as initial. */
  open: (currentThemeId: ThemeId) => void;
  /** Close the preview, discarding any uncommitted candidate. */
  close: () => void;
  /** Set the candidate theme for live preview (does NOT persist). */
  setCandidate: (id: ThemeId) => void;
  /** Commit the candidate theme: persist via setSetting, trigger ripple animation, and close. */
  commit: (origin?: RevealOrigin) => void;
  /** Revert to the initial theme and close. */
  revert: () => void;
}

/**
 * Apply a theme to the document element immediately.
 * Used for live morphing during preview.
 */
export function applyThemeToDOM(themeId: ThemeId): void {
  document.documentElement.setAttribute("data-theme", themeId);
  document.documentElement.dataset.themeMode = themeMode(themeId);
}

/**
 * Validate that a theme ID exists in the manifest.
 */
function isValidThemeId(id: string): id is ThemeId {
  return themes.some((t) => t.id === id);
}

/**
 * Animate the primary accent color ring that rides the expanding crest of the circular wipe.
 * - Sits exactly at radius R expanding from 0 to endRadius.
 * - Dynamic color = var(--sat-accent-primary) of the selected theme.
 * - Duration & easing exactly match the View Transition clip-path animation.
 */
export function triggerCrestRing(
  themeId: ThemeId,
  x: number,
  y: number,
  endRadius: number,
  duration = 450,
): void {
  if (typeof document === "undefined" || !document.body) return;

  const existing = document.getElementById("basalt-theme-ripple-overlay");
  if (existing) {
    existing.remove();
  }

  // Respect OS / user preference for reduced motion
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  // Graceful no-op in environments without Web Animations API (e.g. jsdom in tests)
  if (typeof document.body.animate !== "function") {
    return;
  }

  const overlay = document.createElement("div");
  overlay.id = "basalt-theme-ripple-overlay";
  overlay.setAttribute("data-theme", themeId);
  overlay.dataset.themeMode = themeMode(themeId);
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "99999",
    overflow: "hidden",
  });

  const diameter = endRadius * 2;
  const ring = document.createElement("div");
  Object.assign(ring.style, {
    position: "absolute",
    left: `${x}px`,
    top: `${y}px`,
    width: `${diameter}px`,
    height: `${diameter}px`,
    marginLeft: `-${endRadius}px`,
    marginTop: `-${endRadius}px`,
    borderRadius: "50%",
    border: "3.5px solid var(--sat-accent-primary)",
    boxShadow:
      "0 0 25px var(--sat-accent-primary), 0 0 50px var(--sat-accent-primary), inset 0 0 15px var(--sat-accent-primary)",
    pointerEvents: "none",
    transformOrigin: "center center",
    willChange: "transform, opacity",
  });

  overlay.appendChild(ring);
  document.body.appendChild(overlay);

  const ringAnim = ring.animate(
    [
      { transform: "scale(0)", opacity: 1 },
      { transform: "scale(0.6)", opacity: 0.9, offset: 0.5 },
      { transform: "scale(0.95)", opacity: 0.6, offset: 0.85 },
      { transform: "scale(1)", opacity: 0 },
    ],
    {
      duration,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "forwards",
    },
  );

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
  };

  ringAnim.onfinish = cleanup;
  setTimeout(cleanup, duration + 150);
}

/**
 * Triggers the circular reveal ripple effect.
 * Provided for backwards compatibility and test harnesses.
 */
export function triggerCircularThemeReveal(
  themeId: ThemeId,
  origin?: RevealOrigin,
): void {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const x = origin?.x ?? Math.round(vw / 2);
  const y = origin?.y ?? Math.round(vh / 2);
  const endRadius =
    Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 30;
  triggerCrestRing(themeId, x, y, endRadius, 450);
}

/**
 * Live theme preview controller.
 *
 * Manages transient theme previews for the theme picker without dirtying
 * persisted settings until the user explicitly commits.
 *
 * - Browsing candidates updates `document.documentElement` attributes live
 *   via `useLayoutEffect` for zero-flash morphing.
 * - `commit(origin)` uses native View Transitions API with a circular clip-path
 *   reveal that carries the new theme and primary accent crest ring across the screen.
 * - `revert()` (or Escape/backdrop/unmount) restores the initial theme.
 */
export const useLiveThemePreviewStore = create<LiveThemePreviewStore>()(
  devtools(
    (set, get) => ({
      isOpen: false,
      initialThemeId: null,
      candidateThemeId: null,

      open: (currentThemeId: ThemeId) => {
        set({
          isOpen: true,
          initialThemeId: currentThemeId,
          candidateThemeId: currentThemeId,
        });
        // Apply immediately so the first frame matches
        applyThemeToDOM(currentThemeId);
      },

      close: () => {
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },

      setCandidate: (id: ThemeId) => {
        if (!isValidThemeId(id)) return;
        const { isOpen } = get();
        if (!isOpen) return;
        // Browsing stays static on the background for zero-lag 120fps carousel
        set({ candidateThemeId: id });
      },

      commit: (origin?: RevealOrigin) => {
        const { candidateThemeId, initialThemeId } = get();
        if (!candidateThemeId || !initialThemeId) return;

        // Origin coordinates: click position or viewport middle
        const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
        const vh = typeof window !== "undefined" ? window.innerHeight : 768;
        const x = origin?.x ?? Math.round(vw / 2);
        const y = origin?.y ?? Math.round(vh / 2);
        const endRadius =
          Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 30;

        const duration = 450;
        const easing = "cubic-bezier(0.16, 1, 0.3, 1)";

        const supportsReducedMotion =
          typeof window !== "undefined" &&
          Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
          );

        const rootEl =
          typeof document !== "undefined"
            ? document.getElementById("root")
            : null;
        const supportsAnimate =
          typeof document !== "undefined" &&
          typeof document.body?.animate === "function" &&
          !supportsReducedMotion &&
          Boolean(rootEl);

        // Hide modal DOM immediately so neither snapshot nor live view shows the picker
        const modalEl =
          typeof document !== "undefined"
            ? document.getElementById("basalt-theme-picker-modal")
            : null;
        if (modalEl) {
          modalEl.style.display = "none";
        }

        if (supportsAnimate && rootEl) {
          try {
            // Clone the live workspace in its current state
            const clone = rootEl.cloneNode(true) as HTMLElement;
            clone.id = "basalt-theme-reveal-clone";
            clone.setAttribute("data-theme", candidateThemeId);
            clone.dataset.themeMode = themeMode(candidateThemeId);

            // Remove modal from clone if present
            const clonedModal = clone.querySelector(
              "#basalt-theme-picker-modal",
            );
            if (clonedModal) {
              clonedModal.remove();
            }

            Object.assign(clone.style, {
              position: "fixed",
              inset: "0",
              zIndex: "99990",
              pointerEvents: "none",
              overflow: "hidden",
              clipPath: `circle(0px at ${x}px ${y}px)`,
              willChange: "clip-path",
            });

            document.body.appendChild(clone);

            // Animate the primary accent crest ring along the circular boundary
            triggerCrestRing(candidateThemeId, x, y, endRadius, duration);

            // Animate the clone's clip-path: reveals new theme workspace outward from epicenter
            const anim = clone.animate(
              [
                { clipPath: `circle(0px at ${x}px ${y}px)` },
                { clipPath: `circle(${endRadius}px at ${x}px ${y}px)` },
              ],
              {
                duration,
                easing,
                fill: "forwards",
              },
            );

            let finalized = false;
            const finalize = () => {
              if (finalized) return;
              finalized = true;
              setSetting("theme", candidateThemeId);
              applyThemeToDOM(candidateThemeId);
              if (clone.parentNode) {
                clone.parentNode.removeChild(clone);
              }
            };

            anim.onfinish = finalize;
            setTimeout(finalize, duration + 100);
          } catch {
            setSetting("theme", candidateThemeId);
            applyThemeToDOM(candidateThemeId);
          }
        } else {
          // Synchronous fallback (reduced motion or test environments)
          setSetting("theme", candidateThemeId);
          applyThemeToDOM(candidateThemeId);
          if (!supportsReducedMotion) {
            triggerCrestRing(candidateThemeId, x, y, endRadius, duration);
          }
        }

        // Close store state
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },

      revert: () => {
        const { initialThemeId } = get();
        if (!initialThemeId) return;
        // Restore the original theme on DOM
        applyThemeToDOM(initialThemeId);
        // Close without persisting
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },
    }),
    { name: "live-theme-preview" },
  ),
);

/** Alias hook for useLiveThemePreviewStore. */
export const useLiveThemePreview = useLiveThemePreviewStore;
