// The timelapse reveal applier: multiplies the cached base node alpha by the
// per-full-node reveal mask and derives per-edge reveal = min(endpoints).
// Split out of timelapse.ts so theme.ts can reuse it without an import cycle.
import { buildAlphaArray } from "../../lib/themeColors";
import type { EngineContext } from "./context";
import { buildColorContext } from "./colorContext";

/** Apply the current reveal mask to nodes, edges, and labels. */
export function applyTimelapseReveal(ctx: EngineContext): void {
  const renderer = ctx.rendererRef.current;
  const map = ctx.activeMapRef.current;
  const reveal = ctx.timelapseRevealRef.current;
  if (!renderer) return;
  let base = ctx.nodeAlphaBaseRef.current;
  if (base.length !== map.length) {
    base = buildAlphaArray(map, buildColorContext(ctx));
    ctx.nodeAlphaBaseRef.current = base;
  }
  if (!reveal) {
    renderer.setNodeAlphas(base);
    const edgeCount = ctx.activeEdgesRef.current.length / 2;
    if (edgeCount > 0) {
      const scratch = ctx.edgeRevealScratchRef.current;
      const opaque =
        scratch.length === edgeCount ? scratch : new Float32Array(edgeCount);
      ctx.edgeRevealScratchRef.current = opaque;
      opaque.fill(1);
      renderer.setEdgeReveal(opaque);
    }
    ctx.dirtyRef.current = true;
    return;
  }
  const nodeScratch = ctx.nodeAlphaScratchRef.current;
  const nodeAlphas =
    nodeScratch.length === map.length ? nodeScratch : new Float32Array(map.length);
  ctx.nodeAlphaScratchRef.current = nodeAlphas;
  for (let sub = 0; sub < map.length; sub++) {
    nodeAlphas[sub] = base[sub] * (reveal[map[sub]] ?? 0);
  }
  renderer.setNodeAlphas(nodeAlphas);
  const edges = ctx.activeEdgesRef.current;
  const edgeCount = edges.length / 2;
  if (edgeCount > 0) {
    const edgeScratch = ctx.edgeRevealScratchRef.current;
    const edgeReveal =
      edgeScratch.length === edgeCount ? edgeScratch : new Float32Array(edgeCount);
    ctx.edgeRevealScratchRef.current = edgeReveal;
    for (let e = 0; e < edgeCount; e++) {
      const a = reveal[map[edges[e * 2]]] ?? 0;
      const b = reveal[map[edges[e * 2 + 1]]] ?? 0;
      edgeReveal[e] = Math.min(a, b);
    }
    renderer.setEdgeReveal(edgeReveal);
  }
  ctx.dirtyRef.current = true;
}
