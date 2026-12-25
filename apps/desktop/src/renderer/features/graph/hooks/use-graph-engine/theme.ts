//! Recolor: recomputes + uploads the active subset's palette when the color
//! mode, color groups, or theme change. The color inputs live in
//! `colorContext.ts`; the reveal-aware alpha upload lives in `reveal.ts`.
import { useEffect } from "react";
import type { EngineContext } from "./context";
import { buildColorContext } from "./colorContext";
import { applyTimelapseReveal } from "./reveal";
import {
  buildAlphaArray,
  buildColorArray,
  readThemeColors,
} from "../../lib/themeColors";

/**
 * Recompute the color array for the active subset and upload it. Fired from
 * the leaf when the color mode changes (or the theme changes).
 */
export function setRecolor(ctx: EngineContext): void {
  const renderer = ctx.rendererRef.current;
  const map = ctx.activeMapRef.current;
  if (!renderer || !map.length) return;
  const colorContext = buildColorContext(ctx);
  renderer.setColors(buildColorArray(map, colorContext));
  const base = buildAlphaArray(map, colorContext);
  ctx.nodeAlphaBaseRef.current = base;
  if (ctx.timelapseRevealRef.current) {
    applyTimelapseReveal(ctx);
  } else {
    renderer.setNodeAlphas(base);
  }
  if (ctx.flagsRef.current.length === map.length) {
    ctx.flagsRef.current.fill(0);
    ctx.flagsDirtyRef.current = true;
  }
  ctx.dirtyRef.current = true;
}

/**
 * Re-derive theme colors when the mode flips and reflect new edge/hover
 * colors onto the renderer. Observes only the binary mode signal written by
 * ThemeProvider; `readThemeColors` resolves the computed vars.
 */
export function attachThemeObserver(ctx: EngineContext): {
  destroy: () => void;
} {
  const ro = new MutationObserver(() => {
    ctx.themeColorsRef.current = readThemeColors();
    const tc = ctx.themeColorsRef.current;
    ctx.rendererRef.current?.setEdgeColor(tc.edge);
    ctx.rendererRef.current?.setHoverInk(tc.light ? 0.55 : 1);
    ctx.rendererRef.current?.setHoverColors(tc.hoverFill, tc.hoverRing);
    ctx.recolorRef.current?.();
  });
  // `data-theme` too: switching between two themes of the same mode used to
  // leave the canvas on the previous palette until the leaf remounted.
  ro.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-theme-mode"],
  });
  return { destroy: () => ro.disconnect() };
}

export function useThemeObserver(ctx: EngineContext): void {
  useEffect(() => {
    const observer = attachThemeObserver(ctx);
    return () => observer.destroy();
    // ctx is composed solely of stable refs/setters — never identity-changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ctx identity is stable; resubscribing would disconnect/reconnect the theme observer
  }, []);
}
