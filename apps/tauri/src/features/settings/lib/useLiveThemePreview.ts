import { create } from "zustand";
import { devtools } from "zustand/middleware";
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import {
  getSetting,
  setSetting,
  type ThemeTransitionShape,
} from "./settings-data";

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
 * The DOM id the picker renders its root with. Owned here because the commit
 * path below (and the theme-carousel benchmark) both have to find that exact
 * node — `ThemePickerModal` imports it for the element itself.
 */
export const THEME_PICKER_MODAL_ID = "basalt-theme-picker-modal";

/**
 * Apply a theme to the document element immediately.
 * Used for live morphing during preview.
 */
export function applyThemeToDOM(themeId: ThemeId): void {
  applyThemeAttributes(document.documentElement, themeId);
}

/**
 * Validate that a theme ID exists in the manifest.
 */
function isValidThemeId(id: string): id is ThemeId {
  return themes.some((t) => t.id === id);
}

/**
 * Timing constants for the pure geometric circular theme reveal (Magic UI style).
 * Clean, borderless circular clip-path expansion from click origin.
 */
export const THEME_TRANSITION_DURATION_MS = 500;
export const THEME_TRANSITION_EASING = "ease-in-out";

function polygonCollapsed(point: string, vertexCount: number): string {
  return `polygon(${Array(vertexCount).fill(point).join(", ")})`;
}

/**
 * Generates initial and final clip-path definitions for geometric reveal shapes (Magic UI).
 * Coordinates are formatted as percentage strings for fractional display scale resilience.
 */
export function getThemeTransitionClipPaths(
  variant: ThemeTransitionShape,
  cx: number,
  cy: number,
  maxRadius: number,
  viewportWidth: number,
  viewportHeight: number,
): [string, string] {
  const toPoint = (x: number, y: number) =>
    `${((x / viewportWidth) * 100).toFixed(3)}% ${((y / viewportHeight) * 100).toFixed(3)}%`;

  switch (variant) {
    case "square": {
      const halfW = Math.max(cx, viewportWidth - cx);
      const halfH = Math.max(cy, viewportHeight - cy);
      const half = Math.max(halfW, halfH) * 1.05;
      const end = [
        toPoint(cx - half, cy - half),
        toPoint(cx + half, cy - half),
        toPoint(cx + half, cy + half),
        toPoint(cx - half, cy + half),
      ].join(", ");
      return [polygonCollapsed(toPoint(cx, cy), 4), `polygon(${end})`];
    }
    case "rectangle": {
      const hw = Math.max(cx, viewportWidth - cx);
      const hh = Math.max(cy, viewportHeight - cy);
      const end = [
        toPoint(cx - hw, cy - hh),
        toPoint(cx + hw, cy - hh),
        toPoint(cx + hw, cy + hh),
        toPoint(cx - hw, cy + hh),
      ].join(", ");
      return [polygonCollapsed(toPoint(cx, cy), 4), `polygon(${end})`];
    }
    case "diamond": {
      const R = maxRadius * Math.SQRT2;
      const end = [
        toPoint(cx, cy - R),
        toPoint(cx + R, cy),
        toPoint(cx, cy + R),
        toPoint(cx - R, cy),
      ].join(", ");
      return [polygonCollapsed(toPoint(cx, cy), 4), `polygon(${end})`];
    }
    case "triangle": {
      const scale = maxRadius * 2.2;
      const dx = (Math.sqrt(3) / 2) * scale;
      const end = [
        toPoint(cx, cy - scale),
        toPoint(cx + dx, cy + 0.5 * scale),
        toPoint(cx - dx, cy + 0.5 * scale),
      ].join(", ");
      return [polygonCollapsed(toPoint(cx, cy), 3), `polygon(${end})`];
    }
    case "hexagon": {
      const R = maxRadius * Math.SQRT2;
      const verts = Array.from({ length: 6 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        return toPoint(cx + R * Math.cos(a), cy + R * Math.sin(a));
      }).join(", ");
      return [polygonCollapsed(toPoint(cx, cy), 6), `polygon(${verts})`];
    }
    case "star": {
      const R = maxRadius * Math.SQRT2 * 1.05;
      const star = (radius: number) =>
        Array.from({ length: 10 }, (_, i) => {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rad = i % 2 === 0 ? radius : radius * 0.42;
          return toPoint(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
        }).join(", ");
      return [`polygon(${star(Math.max(2, R * 0.025))})`, `polygon(${star(R)})`];
    }
    case "circle":
    default: {
      const toRadius = `${((maxRadius / (Math.hypot(viewportWidth, viewportHeight) / Math.SQRT2)) * 100).toFixed(3)}%`;
      return [
        `circle(0% at ${toPoint(cx, cy)})`,
        `circle(${toRadius} at ${toPoint(cx, cy)})`,
      ];
    }
  }
}

/**
 * Animate the primary accent color ring that rides the expanding crest of the circular wipe,
 * accompanied by an epicenter flare and a harmonic echo ripple.
 */
export function triggerCrestRing(
  themeId: ThemeId,
  x: number,
  y: number,
  endRadius: number,
  duration = THEME_TRANSITION_DURATION_MS,
  easing = THEME_TRANSITION_EASING,
): void {
  if (typeof document === "undefined" || !document.body) return;
  document.getElementById("basalt-theme-ripple-overlay")?.remove();

  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  if (typeof document.body.animate !== "function") return;

  const overlay = document.createElement("div");
  overlay.id = "basalt-theme-ripple-overlay";
  applyThemeAttributes(overlay, themeId);
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "99999",
    overflow: "hidden",
  });

  const diameter = endRadius * 2;
  const makeLayer = (
    tag: string,
    size: number,
    border: string,
    boxShadow: string,
    bg = "",
  ) => {
    const el = document.createElement("div");
    el.setAttribute("data-element", tag);
    Object.assign(el.style, {
      position: "absolute",
      left: `${x}px`,
      top: `${y}px`,
      width: `${size}px`,
      height: `${size}px`,
      marginLeft: `-${Math.round(size / 2)}px`,
      marginTop: `-${Math.round(size / 2)}px`,
      borderRadius: "50%",
      border,
      boxShadow,
      background: bg,
      pointerEvents: "none",
      transformOrigin: "center center",
      willChange: "transform, opacity",
    });
    overlay.appendChild(el);
    return el;
  };

  const primaryRing = makeLayer(
    "crest-ring-primary",
    diameter,
    "2.5px solid var(--sat-accent-primary)",
    "0 0 20px var(--sat-accent-primary), 0 0 45px var(--sat-accent-primary), inset 0 0 12px var(--sat-accent-primary)",
  );
  const echoRing = makeLayer(
    "crest-ring-echo",
    Math.round(diameter * 0.88),
    "1.5px solid var(--sat-accent-primary)",
    "0 0 16px var(--sat-accent-primary)",
  );
  const flare = makeLayer(
    "epicenter-flare",
    120,
    "",
    "",
    "radial-gradient(circle, var(--sat-accent-primary) 0%, transparent 70%)",
  );

  document.body.appendChild(overlay);

  const ringAnim = primaryRing.animate(
    [
      { transform: "scale(0)", opacity: 1 },
      { transform: "scale(0.45)", opacity: 0.95, offset: 0.35 },
      { transform: "scale(0.85)", opacity: 0.65, offset: 0.75 },
      { transform: "scale(1)", opacity: 0 },
    ],
    { duration, easing, fill: "forwards" },
  );

  echoRing.animate(
    [
      { transform: "scale(0)", opacity: 0.5 },
      { transform: "scale(0.5)", opacity: 0.35, offset: 0.4 },
      { transform: "scale(1)", opacity: 0 },
    ],
    { duration: Math.round(duration * 1.05), easing, fill: "forwards" },
  );

  flare.animate(
    [
      { transform: "scale(0.2)", opacity: 0.85 },
      { transform: "scale(2.2)", opacity: 0 },
    ],
    { duration: Math.round(duration * 0.6), easing, fill: "forwards" },
  );

  const cleanup = () => {
    overlay.parentNode?.removeChild(overlay);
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
  triggerCrestRing(
    themeId,
    x,
    y,
    endRadius,
    THEME_TRANSITION_DURATION_MS,
    THEME_TRANSITION_EASING,
  );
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
          Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 10;

        const shape =
          (getSetting("themeTransitionShape") as ThemeTransitionShape) ||
          "circle";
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
            ? document.getElementById(THEME_PICKER_MODAL_ID)
            : null;
        if (modalEl) {
          modalEl.style.display = "none";
        }

        if (supportsAnimate && rootEl) {
          try {
            // Clone the live workspace in its current state (safe DOM snapshot without WebKitGTK ViewTransition freezes)
            const clone = rootEl.cloneNode(true) as HTMLElement;
            clone.id = "basalt-theme-reveal-clone";
            applyThemeAttributes(clone, candidateThemeId);

            // Remove modal from clone if present
            const clonedModal = clone.querySelector(
              `#${THEME_PICKER_MODAL_ID}`,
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
              clipPath: startClip,
              willChange: "clip-path",
            });

            document.body.appendChild(clone);

            // Animate geometric reveal clip-path outward from epicenter (Magic UI style)
            const anim = clone.animate(
              [{ clipPath: startClip }, { clipPath: endClip }],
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
            setTimeout(finalize, duration + 50);
          } catch {
            setSetting("theme", candidateThemeId);
            applyThemeToDOM(candidateThemeId);
          }
        } else {
          // Synchronous fallback (reduced motion or test environments)
          setSetting("theme", candidateThemeId);
          applyThemeToDOM(candidateThemeId);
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
