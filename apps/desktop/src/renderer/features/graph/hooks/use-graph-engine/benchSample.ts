// The `graph_state.sample` implementation, split out of the engine hook so the
// hook registration stays within its line budget. Reads the live refs only.
import type { EngineContext } from "./context";
import type { GraphSample } from "../../lib/benchState";

/** Cap matching the `graph_state` tool schema so a bad caller cannot ask for
 *  a 25k-entry CDP payload. */
const SAMPLE_MAX = 2000;

/** Sample active nodes by path (when given) or the first `count` active nodes;
 *  `revealedOnly` limits the count path to visible timelapse nodes. */
export function sampleGraphNodes(
  ctx: EngineContext,
  paths: readonly string[],
  count: number,
  revealedOnly?: boolean,
): GraphSample[] {
  const frame = ctx.frameRef.current;
  if (!frame) return [];
  const activeMap = ctx.activeMapRef.current;
  const allPaths = ctx.pathsRef.current;
  const view = ctx.viewRef.current;
  const reveal = ctx.timelapseRevealRef.current;
  const sample: GraphSample[] = [];
  const add = (full: number, sub: number) => {
    const path = allPaths[full];
    if (!path) return;
    sample.push({
      path,
      x: frame.positions[sub * 2],
      y: frame.positions[sub * 2 + 1],
      screenX: frame.positions[sub * 2] * view.scale + view.ox,
      screenY: frame.positions[sub * 2 + 1] * view.scale + view.oy,
      alpha: reveal ? reveal[full] : 1,
    });
  };
  if (paths.length > 0) {
    const fullByPath = new Map<string, number>();
    for (let full = 0; full < allPaths.length; full++) {
      fullByPath.set(allPaths[full], full);
    }
    for (const path of paths) {
      const full = fullByPath.get(path);
      if (full === undefined) continue;
      const sub = activeMap.indexOf(full);
      if (sub === -1) continue;
      add(full, sub);
    }
    return sample;
  }
  const limit = Math.min(
    Math.max(0, Math.floor(count)),
    SAMPLE_MAX,
    activeMap.length,
  );
  for (let sub = 0; sub < activeMap.length; sub++) {
    if (revealedOnly && reveal && (reveal[activeMap[sub]] ?? 0) <= 0) continue;
    add(activeMap[sub], sub);
    if (sample.length >= limit) break;
  }
  return sample;
}
