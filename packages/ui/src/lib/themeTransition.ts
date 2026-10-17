import type { ThemeId } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "./theme";

export type ThemeTransitionShape =
  | "circle"
  | "square"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "star"
  | "rectangle";

/** Coordinates for anchoring the geometric ripple reveal animation. */
export interface RevealOrigin {
  x: number;
  y: number;
}

/** Timing constants for the geometric circular theme and workspace reveal. */
export const THEME_TRANSITION_DURATION_MS = 500;
export const THEME_TRANSITION_EASING = "ease-in-out";

function polygonCollapsed(point: string, vertexCount: number): string {
  return `polygon(${Array(vertexCount).fill(point).join(", ")})`;
}

/**
 * Generates initial and final clip-path definitions for geometric reveal shapes.
 * Coordinates are percentages for fractional display scale resilience.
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
    case "rectangle" as unknown as ThemeTransitionShape: {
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
 * Animate the primary accent color ring on the expanding circular wipe,
 * accompanied by an epicenter flare and harmonic echo ripple.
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

/** Triggers the circular reveal ripple effect for callers and test harnesses. */
export function triggerCircularThemeReveal(
  themeId?: string,
  origin?: RevealOrigin,
): void {
  const currentThemeId = (themeId ??
    (typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-theme")
      : null) ??
    "dark") as ThemeId;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const x = origin?.x ?? Math.round(vw / 2);
  const y = origin?.y ?? Math.round(vh / 2);
  const endRadius =
    Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 30;
  triggerCrestRing(
    currentThemeId,
    x,
    y,
    endRadius,
    THEME_TRANSITION_DURATION_MS,
    THEME_TRANSITION_EASING,
  );
}

/**
 * Runs the geometric expanding circular workspace reveal on the mounted root.
 * Clones the live workspace, fires the epicenter flare and accent crest ring,
 * and expands the clone outward before cleanly finishing.
 */
export function runWorkspaceReveal(
  themeId?: string,
  onComplete?: () => void,
  origin?: RevealOrigin,
): void {
  const currentThemeId = (themeId ??
    (typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-theme")
      : null) ??
    "dark") as ThemeId;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const x = origin?.x ?? Math.round(vw / 2);
  const y = origin?.y ?? Math.round(vh / 2);
  const endRadius =
    Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y))) + 10;
  const [startClip, endClip] = getThemeTransitionClipPaths(
    "circle",
    x,
    y,
    endRadius,
    vw,
    vh,
  );

  const duration = THEME_TRANSITION_DURATION_MS;
  const easing = THEME_TRANSITION_EASING;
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

  if (supportsAnimate && rootEl) {
    try {
      const clone = rootEl.cloneNode(true) as HTMLElement;
      clone.id = "basalt-theme-reveal-clone";
      clone.querySelector("#basalt-vault-transition-overlay")?.remove();
      applyThemeAttributes(clone, currentThemeId);

      Object.assign(clone.style, {
        position: "fixed",
        inset: "0",
        zIndex: "99995",
        pointerEvents: "none",
        overflow: "hidden",
        clipPath: startClip,
        willChange: "clip-path",
      });

      document.body.appendChild(clone);

      triggerCircularThemeReveal(currentThemeId, { x, y });

      const anim = clone.animate(
        [{ clipPath: startClip }, { clipPath: endClip }],
        { duration, easing, fill: "forwards" },
      );

      let finalized = false;
      const finalize = () => {
        if (finalized) return;
        finalized = true;
        onComplete?.();
        if (clone.parentNode) {
          clone.parentNode.removeChild(clone);
        }
      };

      anim.onfinish = finalize;
      setTimeout(finalize, duration + 50);
    } catch {
      onComplete?.();
    }
  } else {
    onComplete?.();
  }
}
