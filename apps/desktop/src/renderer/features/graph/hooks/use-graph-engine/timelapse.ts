// Obsidian's graph timelapse: reveal notes in `min(ctime, mtime)` order,
// counting links, until the sorted files reach the current progression. The
// speed is `clamp(0.5 * sqrt(numLinks), 5, 100)` links/second, matching
// `renderProgression()` in the recovered graph view.
import { buildVisible } from "../../lib/filters";
import type { EngineContext } from "./context";

const TICK_MS = 33;

export function stopTimelapse(ctx: EngineContext): void {
  const timer = ctx.timelapseTimerRef.current;
  if (timer !== null) {
    window.clearTimeout(timer);
    ctx.timelapseTimerRef.current = null;
  }
  ctx.timelapseSetRef.current = null;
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
  const reveal = ctx.revealRef.current;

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
    const ta = reveal[a] ?? Number.POSITIVE_INFINITY;
    const tb = reveal[b] ?? Number.POSITIVE_INFINITY;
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

  const speed = Math.min(100, Math.max(5, 0.5 * Math.sqrt(total)));
  const started = performance.now();
  let last = 1;
  ctx.timelapseSetRef.current = setFor(1);
  ctx.rebuildRef.current();

  const tick = () => {
    const p = Math.min(
      total,
      Math.floor(1 + (speed * (performance.now() - started)) / 1000),
    );
    if (p !== last) {
      last = p;
      ctx.timelapseSetRef.current = p >= total ? null : setFor(p);
      ctx.rebuildRef.current();
    }
    if (last < total) {
      ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
    } else {
      ctx.timelapseTimerRef.current = null;
    }
  };
  ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
}
