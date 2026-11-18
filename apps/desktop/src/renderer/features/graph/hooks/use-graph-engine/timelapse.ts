// Obsidian's graph timelapse: reveal notes in `min(ctime, mtime)` order,
// counting links, until the sorted files reach the current progression. The
// recovered view paced this at `clamp(0.5 * sqrt(numLinks), 5, 100)` links/s;
// Basalt keeps the ordering but runs `clamp(2 * sqrt(numLinks), 20, 500)`
// links/s, so large vaults animate in minutes instead of tens of minutes.
//
// The animation runs as a reveal mask over one stable active graph. The layout
// and camera stay put; only node/edge/label alpha changes as the reveal set
// grows. Rebuilding the subset on every tick re-sorted the active map and
// re-seeded the layout, which is what made the old animation wobble.
import { buildVisible } from "../../lib/filters";
import type { EngineContext } from "./context";
import { applyTimelapseReveal } from "./reveal";

const TICK_MS = 33;
const FADE_MS = 180;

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

  // The reveal set only grows (the pacing p is monotone), so one set and a
  // cursor replace the per-tick `Set` rebuild + O(total) rescan at 25k scale.
  const revealed = new Set<number>();
  let cursor = 0;
  let acc = 0;
  const advanceTo = (p: number): Set<number> => {
    while (cursor < noteIndices.length && acc < p) {
      const note = noteIndices[cursor];
      revealed.add(note);
      for (const target of targets.get(note) ?? []) revealed.add(target);
      acc += counts.get(note) ?? 0;
      cursor++;
    }
    return revealed;
  };

  // The active map is already the visible graph; the reveal starts from it
  // without a rebuild, so the settled layout and camera are preserved.
  const reveal = new Float32Array(paths.length);
  ctx.timelapseRevealRef.current = reveal;
  const initial = advanceTo(1);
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
    const advanced = p !== last;
    if (advanced) last = p;
    let fading = false;
    const target = advanceTo(p);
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
      // Completion restores the full graph the way a manual stop does: notes
      // outside the final reveal set (count-0 orphans under the current
      // filters, tags, folders, unresolved nodes) would else stay masked by
      // rebuild's reapply for the life of the leaf.
      stopTimelapse(ctx);
    }
  };
  ctx.timelapseTimerRef.current = window.setTimeout(tick, TICK_MS);
}
