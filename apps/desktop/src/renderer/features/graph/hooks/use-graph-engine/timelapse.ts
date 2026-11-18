// Graph timelapse reveal: two orderings over one stable active graph.
//
// "time" replays Obsidian's graph history: notes in `min(ctime, mtime)` order,
// counting links, paced at `clamp(2 * sqrt(numLinks), 20, 500)` links/s (the
// recovered view used `clamp(0.5 * sqrt(numLinks), 5, 100)`; Basalt runs the
// same ordering faster so large vaults animate in minutes, not tens).
//
// "radial" is a theme-apply style ripple: a wavefront expands from a seed
// point (the focused note when it is on-screen, else the viewport centre) and
// reveals notes as it crosses them, paced by world distance so zoom state
// leaves the ring geometry untouched. The trailing edge is the shared 180ms
// fade — nodes are
// consumed in distance order, so the band behind the front is semi-transparent.
//
// Both modes run as a reveal mask over one stable active graph: the layout and
// camera stay put; only node/edge/label alpha changes as the reveal set grows.
// Rebuilding the subset on every tick re-sorted the active map and re-seeded
// the layout, which is what made the old animation wobble.
import { toScreen, toWorld } from "../../lib/geometry";
import { buildVisible } from "../../lib/filters";
import type { EngineContext, GraphEngineControls } from "./context";
import { applyTimelapseReveal } from "./reveal";

const TICK_MS = 33;
const FADE_MS = 180;
/** Radial wavefront speed target; the duration clamps to 4–20s either side. */
const RADIAL_SPEED_PX_S = 600;

export type TimelapseMode = "time" | "radial";

export function stopTimelapse(ctx: EngineContext): void {
  const timer = ctx.timelapseTimerRef.current;
  if (timer !== null) {
    window.clearTimeout(timer);
    ctx.timelapseTimerRef.current = null;
  }
  const progress = ctx.timelapseProgressRef.current;
  if (progress?.running) {
    ctx.timelapseProgressRef.current = { ...progress, running: false };
  }
  if (ctx.timelapseRevealRef.current) {
    ctx.timelapseRevealRef.current = null;
    applyTimelapseReveal(ctx);
  }
}

/** Wavefront origin for the radial mode: the focused note when it sits inside
 *  the viewport, else the viewport centre in world coordinates. */
function radialSeed(
  ctx: EngineContext,
  c: GraphEngineControls,
  paths: string[],
  subByFull: Map<number, number>,
): [number, number] | null {
  const view = ctx.viewRef.current;
  const canvas = ctx.glRef.current as HTMLCanvasElement | null;
  const frame = ctx.frameRef.current;
  if (!view || !canvas || !frame) return null;
  const active = c.activeNotePath;
  if (active) {
    const full = paths.indexOf(active);
    const sub = full >= 0 ? subByFull.get(full) : undefined;
    if (sub !== undefined) {
      const x = frame.positions[sub * 2];
      const y = frame.positions[sub * 2 + 1];
      const [sx, sy] = toScreen(x, y, view);
      if (sx >= 0 && sy >= 0 && sx <= canvas.clientWidth && sy <= canvas.clientHeight) {
        return [x, y];
      }
    }
  }
  return toWorld(canvas.clientWidth / 2, canvas.clientHeight / 2, view);
}

export function startTimelapse(ctx: EngineContext, mode: TimelapseMode = "time"): void {
  const c = ctx.controls.current;
  if (c.local) return;
  stopTimelapse(ctx);

  const paths = ctx.pathsRef.current;
  if (paths.length === 0) return;
  const tags = ctx.tagsRef.current;
  const isTag = ctx.isTagRef.current;
  const isUnresolved = ctx.isUnresolvedRef.current;
  const isFolder = ctx.isFolderRef.current;
  const attach = ctx.attachRef.current;
  const adj = ctx.adjRef.current;
  const forwardAdj = ctx.forwardAdjRef.current;
  const revealTime = ctx.revealRef.current;

  const visible = buildVisible(c.query, {
    paths,
    tags,
    isTag,
    isFolder,
    isUnresolved,
    adj,
    attach,
    showOrphans: c.showOrphans,
    showTags: !!c.showTags,
    showFolders: !!c.showFolders,
    showAttach: !!c.showAttach,
    hideUnresolved: !!c.hideUnresolved,
  });
  const visibleSet = new Set(visible);
  const noteIndices = visible.filter(
    (i) => !isTag[i] && !isUnresolved[i] && !isFolder[i],
  );
  if (noteIndices.length === 0) return;
  // Time mode only: targets ride along with their note (Obsidian's link-count
  // rule). Radial sweeps every visible node when the front crosses it — a
  // target dragged ahead of the ring would poke "ships" through the wavefront.

  // Per-mode ordering + pacing. `pace` is a link budget in time mode and a
  // world radius in radial mode; the cursor consumes notes while the mode's
  // gate holds, so both share one incremental set with no per-tick rescan.
  let paceAt: (elapsedMs: number) => number;
  let finalPace: number;
  let total: number;
  let counts: Map<number, number> | null = null;
  let timeTargets: Map<number, number[]> | null = null;
  let dist: Float64Array | null = null;
  let order: number[] = [];
  let maxRadius: number | undefined;
  let radiusStart = 0;
  let seed: [number, number] | undefined;

  if (mode === "radial") {
    const frame = ctx.frameRef.current;
    if (!frame) return;
    const subByFull = new Map<number, number>();
    const activeMap = ctx.activeMapRef.current;
    for (let sub = 0; sub < activeMap.length; sub++) {
      subByFull.set(activeMap[sub], sub);
    }
    const origin = radialSeed(ctx, c, paths, subByFull);
    if (!origin) return;
    seed = origin;
    // Infinity default: a node that lost its map slot sits outside every
    // radius, so the front can not pull it in.
    const radialDist = new Float64Array(paths.length).fill(
      Number.POSITIVE_INFINITY,
    );
    dist = radialDist;
    let radiusMax = 0;
    for (const full of visible) {
      const sub = subByFull.get(full);
      if (sub === undefined) continue;
      const d = Math.hypot(
        frame.positions[sub * 2] - origin[0],
        frame.positions[sub * 2 + 1] - origin[1],
      );
      radialDist[full] = d;
      if (d > radiusMax) radiusMax = d;
    }
    maxRadius = radiusMax;
    // The cursor walks every visible node — notes, tags, attachments — so the
    // ring reveals exactly what it crosses; edges join via the min() rule.
    const sweepOrder = [...visible];
    sweepOrder.sort((a, b) => {
      if (radialDist[a] !== radialDist[b]) return radialDist[a] - radialDist[b];
      return (paths[a] ?? "").localeCompare(paths[b] ?? "");
    });
    order = sweepOrder;
    // The front starts at the nearest node, not at radius 0: nothing sits
    // exactly on the seed point, and a blank graph beat before the first ring
    // would read as a bug instead of a ripple.
    const radius0 = Math.max(0, radialDist[sweepOrder[0]] ?? 0);
    const span = radiusMax - radius0;
    const durationMs = Math.min(
      20_000,
      Math.max(4_000, (span / RADIAL_SPEED_PX_S) * 1000),
    );
    const radiusPerMs = span / durationMs;
    paceAt = (elapsedMs) =>
      Math.min(radiusMax, radius0 + radiusPerMs * elapsedMs);
    finalPace = radiusMax;
    total = noteIndices.length;
    radiusStart = radius0;
  } else {
    const targets = new Map<number, number[]>();
    for (const i of noteIndices) {
      targets.set(
        i,
        (forwardAdj[i] ?? []).filter((j) => j !== i && visibleSet.has(j)),
      );
    }
    counts = new Map<number, number>();
    total = 0;
    for (const i of noteIndices) {
      const count = (c.showOrphans ? 1 : 0) + (targets.get(i)?.length ?? 0);
      counts.set(i, count);
      total += count;
    }
    if (total === 0) return;
    noteIndices.sort((a, b) => {
      const ta = revealTime[a] ?? Number.POSITIVE_INFINITY;
      const tb = revealTime[b] ?? Number.POSITIVE_INFINITY;
      if (ta !== tb) return ta - tb;
      return (paths[a] ?? "").localeCompare(paths[b] ?? "");
    });
    order = noteIndices;
    timeTargets = targets;
    const speed = Math.min(500, Math.max(20, 2 * Math.sqrt(total)));
    paceAt = (elapsedMs) =>
      Math.min(
        total,
        Math.floor(1 + (speed * elapsedMs) / 1000),
      );
    finalPace = total;
  }

  // The reveal set only grows (the pacing value is monotone), so one set and
  // a cursor replace the per-tick `Set` rebuild + O(total) rescan at 25k.
  const revealed = new Set<number>();
  let cursor = 0;
  let acc = 0;
  const advanceTo = (pace: number): Set<number> => {
    while (cursor < order.length) {
      const full = order[cursor];
      if (mode === "radial") {
        if ((dist?.[full] ?? Number.POSITIVE_INFINITY) > pace) break;
      } else if (acc >= pace) {
        break;
      }
      revealed.add(full);
      if (timeTargets) {
        for (const target of timeTargets.get(full) ?? []) revealed.add(target);
      }
      acc += counts?.get(full) ?? 1;
      cursor++;
    }
    return revealed;
  };

  // The active map is already the visible graph; the reveal starts from it
  // without a rebuild, so the settled layout and camera are preserved.
  const reveal = new Float32Array(paths.length);
  ctx.timelapseRevealRef.current = reveal;
  const initial = advanceTo(mode === "radial" ? radiusStart : 1);
  for (const full of initial) reveal[full] = 0.001;
  ctx.timelapseProgressRef.current = {
    mode,
    total,
    revealed: initial.size,
    p: mode === "radial" ? radiusStart : 1,
    ...(mode === "radial" ? { radius: radiusStart, maxRadius, seed } : {}),
    running: true,
  };
  applyTimelapseReveal(ctx);

  const started = performance.now();
  let lastTick = started;
  let last = mode === "radial" ? radiusStart : 1;
  const tick = () => {
    const now = performance.now();
    const dt = now - lastTick;
    lastTick = now;
    const pace = paceAt(now - started);
    const advanced = pace !== last;
    if (advanced) last = pace;
    let fading = false;
    const target = advanceTo(pace);
    for (const full of target) {
      const value = reveal[full];
      if (value < 1) {
        reveal[full] = value === 0 ? 0.001 : Math.min(1, value + dt / FADE_MS);
        fading = true;
      }
    }
    // Idle ticks between pacing steps change no reveal value; skip the
    // 25k-node + 180k-edge recompute and upload.
    if (fading || advanced) applyTimelapseReveal(ctx);
    const running = last < finalPace || fading;
    ctx.timelapseProgressRef.current = {
      mode,
      total,
      revealed: target.size,
      p: pace,
      ...(mode === "radial" ? { radius: pace, maxRadius, seed } : {}),
      running,
    };
    if (running) {
      ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
    } else {
      // Completion restores the full graph the way a manual stop does: notes
      // outside the final reveal set (count-0 orphans under the current
      // filters, tags, folders, unresolved nodes) would else stay masked by
      // rebuild's reapply for the life of the leaf.
      stopTimelapse(ctx);
    }
  };
  ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
}
