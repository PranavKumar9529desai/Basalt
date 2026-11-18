// Obsidian's graph timelapse: reveal notes in `min(ctime, mtime)` order,
// counting links, until the sorted files reach the current progression. The
// recovered view paced this at `clamp(0.5 * sqrt(numLinks), 5, 100)` links/s;
// Basalt keeps the ordering but runs `clamp(2 * sqrt(numLinks), 20, 500)`
// links/s, so a 1k vault animates in seconds instead of a minute.
//
// The animation runs as a reveal mask over one stable active graph. The layout
// and camera stay put; only node/edge/label alpha changes as the reveal set
// grows. Rebuilding the subset on every tick re-sorted the active map and
// re-seeded the layout, which is what made the old animation wobble.
import { buildVisible } from "../../lib/filters";
import { buildAlphaArray } from "../../lib/themeColors";
import type { EngineContext } from "./context";
import { buildColorContext } from "./theme";

const TICK_MS = 33;
const FADE_MS = 180;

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

export function stopTimelapse(ctx: EngineContext): void {
  const timer = ctx.timelapseTimerRef.current;
  if (timer !== null) {
    window.clearTimeout(timer);
    ctx.timelapseTimerRef.current = null;
  }
  ctx.timelapseSetRef.current = null;
  const progress = ctx.timelapseProgressRef.current;
  if (progress?.running) {
    ctx.timelapseProgressRef.current = { ...progress, running: false };
  }
  if (ctx.timelapseRevealRef.current) {
    ctx.timelapseRevealRef.current = null;
    applyTimelapseReveal(ctx);
  }
}

export function startTimelapse(ctx: EngineContext): void {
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
  noteIndices.sort((a, b) => {
    const ta = revealTime[a] ?? Number.POSITIVE_INFINITY;
    const tb = revealTime[b] ?? Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return (paths[a] ?? "").localeCompare(paths[b] ?? "");
  });

  const targets = new Map<number, number[]>();
  const counts = new Map<number, number>();
  let total = 0;
  for (const i of noteIndices) {
    const links = (forwardAdj[i] ?? []).filter(
      (j) => j !== i && visibleSet.has(j),
    );
    targets.set(i, links);
    const count = (c.showOrphans ? 1 : 0) + links.length;
    counts.set(i, count);
    total += count;
  }
  if (total === 0) return;

  const setFor = (p: number): Set<number> => {
    const set = new Set<number>();
    let acc = 0;
    for (const note of noteIndices) {
      if (acc >= p) break;
      set.add(note);
      for (const target of targets.get(note) ?? []) set.add(target);
      acc += counts.get(note) ?? 0;
    }
    return set;
  };

  // The active map is already the visible graph; the reveal starts from it
  // without a rebuild, so the settled layout and camera are preserved.
  ctx.timelapseSetRef.current = null;
  const reveal = new Float32Array(paths.length);
  ctx.timelapseRevealRef.current = reveal;
  const initial = setFor(1);
  for (const full of initial) reveal[full] = 0.001;
  ctx.timelapseProgressRef.current = {
    total,
    revealed: initial.size,
    p: 1,
    running: true,
  };
  applyTimelapseReveal(ctx);

  const speed = Math.min(500, Math.max(20, 2 * Math.sqrt(total)));
  const started = performance.now();
  let lastTick = started;
  let last = 1;
  const tick = () => {
    const now = performance.now();
    const dt = now - lastTick;
    lastTick = now;
    const p = Math.min(
      total,
      Math.floor(1 + (speed * (now - started)) / 1000),
    );
    if (p !== last) last = p;
    let fading = false;
    const target = setFor(p);
    for (const full of target) {
      const value = reveal[full];
      if (value < 1) {
        reveal[full] = value === 0 ? 0.001 : Math.min(1, value + dt / FADE_MS);
        fading = true;
      }
    }
    applyTimelapseReveal(ctx);
    const running = last < total || fading;
    ctx.timelapseProgressRef.current = {
      total,
      revealed: target.size,
      p,
      running,
    };
    if (running) {
      ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
    } else {
      ctx.timelapseTimerRef.current = null;
    }
  };
  ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
}
