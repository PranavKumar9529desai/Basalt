// Live color inputs for the renderer's palette: reads theme/controls from refs
// so every caller (rebuild, recolor, the reveal applier) gets current values.
// Split out of theme.ts so the reveal applier can share it without a cycle.
import type { EngineContext } from "./context";
import type { ColorContext } from "../../lib/themeColors";

/** Build the renderer's color input from the live refs + controls. */
export function buildColorContext(ctx: EngineContext): ColorContext {
  return {
    colors: ctx.themeColorsRef.current,
    isTag: ctx.isTagRef.current,
    isUnresolved: ctx.isUnresolvedRef.current,
    focusedPath: ctx.controls.current.activeNotePath,
    paths: ctx.pathsRef.current,
    attach: ctx.attachRef.current,
    colorGroupIndices: ctx.colorGroupIndicesRef.current,
    colorGroups: ctx.controls.current.colorGroups,
  };
}
