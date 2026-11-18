//! Color context + recolor. `buildColorContext` reads the live theme/controls
//! from refs so every caller (rebuild, draw, recolor) gets current values;
//! `setRecolor` recomputes + uploads the active subset's color array.

import { useEffect } from "react";
import type { EngineContext } from "./context";
import {
  buildAlphaArray,
  buildColorArray,
  readThemeColors,
  type ColorContext,
} from "../../lib/themeColors";

/** Build the renderer's color input from the live refs + controls. */
export function buildColorContext(ctx: EngineContext): ColorContext {
  return {
    colors: ctx.themeColorsRef.current,
    isTag: ctx.isTagRef.current,
    isUnresolved: ctx.isUnresolvedRef.current,
    focusedPath: ctx.controls.current.activeNotePath,
    paths: ctx.pathsRef.current,
    attach: ctx.attachRef.current,
    tags: ctx.tagsRef.current,
    colorGroups: ctx.controls.current.colorGroups,
  };
}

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
  const reveal = ctx.timelapseRevealRef.current;
  if (reveal) {
    const alphas = new Float32Array(map.length);
    for (let sub = 0; sub < map.length; sub++) {
      alphas[sub] = base[sub] * (reveal[map[sub]] ?? 0);
    }
    renderer.setNodeAlphas(alphas);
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
export function useThemeObserver(ctx: EngineContext): void {
  useEffect(() => {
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
    return () => ro.disconnect();
    // ctx is composed solely of stable refs/setters — never identity-changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ctx identity is stable; resubscribing would disconnect/reconnect the theme observer
  }, []);
}
