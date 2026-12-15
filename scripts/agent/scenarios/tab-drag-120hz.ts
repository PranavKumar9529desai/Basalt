/**
 * Live 120Hz tab-drag probe (#489): a many-tab main pane, dragged with
 * pointer moves every ~8ms from inside the page. Asserts the pane keeps
 * dropping no frames, that pointer handling stays inside the 120Hz budget,
 * and that the tab actually reorders inside its own pane.
 *
 *   bun run agent:run scripts/agent/scenarios/tab-drag-120hz.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();
// A backgrounded/off-screen window throttles rAF (frame samples come back 0).
await api.cdp.send("Page.bringToFront");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 1. Seed 30 fixture notes, each opened as its own tab in the main pane.
for (let i = 0; i < 30; i += 1) {
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: `dragprobe-${String(i).padStart(2, "0")}`,
    content: `# dragprobe-${i}\n\nbody text ${i}\n`,
    open: true,
  });
}
await sleep(2000);

// 2. Collapse both docks so the main pane owns the full width: a narrow pane
//    fits too few pills for a drag to cross them (and the edge is a dock
//    target). Restored after the probe.
await api.call("command_execute", { id: "dock:toggle-both" }).catch(() => undefined);
await sleep(700);

// 3. Real pointer drag at ~120Hz over the main pane tab strip, driven from
//    inside the page (synthetic PointerEvents, as frame_probe does: the tab
//    strip owns the pointer lifecycle, so CDP mouse events alone bypass it).
//    Handler cost is measured per move; frames/layout reads are instrumented.
const probe = await api.cdp.evaluate<{
  stripCount: number;
  stripAfter?: number;
  counts: Record<string, number>;
  moves: number;
  frames: number;
  medianGapMs: number;
  p95GapMs: number;
  maxGapMs: number;
  gbcrDuringDrag: number;
  longTasks: number;
  moveP50: number;
  moveP95: number;
  moveMax: number;
  draggedTitle: string;
  newIndex: number;
  dstIdx: number;
  titlesBefore: string[];
  titlesAfter: string[];
  vision: { hidden: boolean; focused: boolean };
}>(`(async () => {
  const SEL = ".workspace-split.mod-root .workspace-tab-header[data-leaf-id]";
  const headers = () => [...document.querySelectorAll(SEL)].filter((el) => !el.hidden);
  const counts = {
    root: document.querySelectorAll(SEL).length,
    all: document.querySelectorAll(".workspace-tab-header[data-leaf-id]").length,
    sidedock: document.querySelectorAll(".workspace-split.mod-sidedock .workspace-tab-header[data-leaf-id]").length,
  };
  const els = headers();
  const titlesBefore = els.map((el) => (el.textContent ?? "").trim().slice(0, 24));
  if (els.length < 12) return { stripCount: els.length, counts, moves: 0, frames: 0, medianGapMs: -1, p95GapMs: -1, maxGapMs: -1, gbcrDuringDrag: 0, longTasks: 0, moveP50: -1, moveP95: -1, moveMax: -1, draggedTitle: "", newIndex: -1, dstIdx: -1, titlesBefore, titlesAfter: titlesBefore, vision: { hidden: document.hidden, focused: document.hasFocus() } };

  const strip = document.querySelector(".workspace-split.mod-root");
  const stripRect = strip ? strip.getBoundingClientRect() : null;
  const stripRight = stripRect ? stripRect.right : 0;
  const src = els[2];
  // Aim 85% of the way from the grabbed pill to the pane's right edge: the
  // strip reflows mid-drag, and a drop on the edge is claimed by the sidedock.
  const srcRect = src.getBoundingClientRect();
  const startX = srcRect.left + srcRect.width / 2;
  const startY = srcRect.top + srcRect.height / 2;
  const endX = startX + Math.max(0, stripRight - startX) * 0.45;
  const endY = startY;
  const dstIdx = Math.max(
    3,
    els.findIndex((el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 >= endX),
  );
  const titles = titlesBefore;
  const srcLeafId = src.dataset.leafId;

  // instrumentation
  const gbcrOrig = Element.prototype.getBoundingClientRect;
  const probeState = { gbcr: 0, frames: [], longTasks: 0, on: true };
  Element.prototype.getBoundingClientRect = function (...args) {
    if (probeState.on) probeState.gbcr += 1;
    return gbcrOrig.apply(this, args);
  };
  const rafLoop = (t) => { if (probeState.on) probeState.frames.push(t); requestAnimationFrame(rafLoop); };
  requestAnimationFrame(rafLoop);
  try {
    new PerformanceObserver((l) => { probeState.longTasks += l.getEntries().length; }).observe({ entryTypes: ["longtask"] });
  } catch {}

  const pointer = {
    bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse",
    isPrimary: true, button: 0, buttons: 1, clientX: startX, clientY: startY,
  };
  const setCapture = src.setPointerCapture;
  src.setPointerCapture = () => {};
  const moveCosts = [];
  const MOVES = 90;
  try {
    src.dispatchEvent(new PointerEvent("pointerdown", pointer));
    for (let i = 1; i <= MOVES; i += 1) {
      const t = i / MOVES;
      const t0 = performance.now();
      window.dispatchEvent(new PointerEvent("pointermove", {
        ...pointer,
        clientX: startX + (endX - startX) * t,
        clientY: endY,
      }));
      moveCosts.push(performance.now() - t0);
      // ~120Hz cadence
      await new Promise((r) => setTimeout(r, 8));
    }
    window.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: endX }));
  } finally {
    src.setPointerCapture = setCapture;
    probeState.on = false;
    Element.prototype.getBoundingClientRect = gbcrOrig;
  }
  await new Promise((r) => setTimeout(r, 400));

  const afterHeaders = headers();
  const stripAfter = afterHeaders.length;
  const after = afterHeaders.map((el) => (el.textContent ?? "").trim().slice(0, 24));
  const afterIds = afterHeaders.map((el) => el.dataset.leafId ?? "");
  const gaps = [];
  for (let i = 1; i < probeState.frames.length; i += 1) gaps.push(probeState.frames[i] - probeState.frames[i - 1]);
  const g = [...gaps].sort((a, b) => a - b);
  const m = [...moveCosts].sort((a, b) => a - b);
  const pick = (arr, q) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] : -1);
  const draggedTitle = titles[2];
  const newIndex = afterIds.indexOf(srcLeafId ?? "");
  return {
    stripCount: els.length,
    counts,
    moves: MOVES,
    frames: probeState.frames.length,
    medianGapMs: pick(g, 0.5),
    p95GapMs: pick(g, 0.95),
    maxGapMs: g.length ? g[g.length - 1] : -1,
    gbcrDuringDrag: probeState.gbcr,
    longTasks: probeState.longTasks,
    moveP50: pick(m, 0.5),
    moveP95: pick(m, 0.95),
    moveMax: m.length ? m[m.length - 1] : -1,
    draggedTitle,
    newIndex,
    dstIdx,
    titlesBefore: titles.slice(0, 14),
    stripAfter,
    titlesAfter: after.slice(0, 14),
    vision: { hidden: document.hidden, focused: document.hasFocus() },
  };
})()`);


check(
  "many tabs open in one main pane",
  probe.stripCount >= 25 && probe.counts.sidedock <= 12,
  `root=${probe.stripCount} all=${probe.counts.all} sidedock=${probe.counts.sidedock}`,
);

// rAF samples only exist while the window is on screen. When another window
// covers it fullscreen, Chromium stops compositing and every frame metric
// reads 0 — an environment result, not an app result. Fail with the fix.
const windowVisible = probe.frames > 0;
check(
  "app window is on screen (frame sampling available)",
  windowVisible,
  windowVisible
    ? `frames=${probe.frames} hidden=${probe.vision.hidden} focused=${probe.vision.focused}`
    : "0 rAF frames: the Electron window is covered or off screen. Un-fullscreen the window on top of it (or focus the app) and rerun.",
);

if (windowVisible) {
  check(
    "no long frame gaps during drag",
    probe.maxGapMs >= 0 && probe.maxGapMs <= 50,
    `maxGap=${probe.maxGapMs.toFixed(1)}ms p95=${probe.p95GapMs.toFixed(1)}ms median=${probe.medianGapMs.toFixed(1)}ms longTasks=${probe.longTasks}`,
  );
  check(
    "pointer-move handling fits a 120Hz budget",
    probe.moveP95 >= 0 && probe.moveP95 < 8,
    `p50=${probe.moveP50.toFixed(2)}ms p95=${probe.moveP95.toFixed(2)}ms max=${probe.moveMax.toFixed(2)}ms for ${probe.moves} moves`,
  );
  check("no per-move layout-read storm", probe.gbcrDuringDrag <= 600, `gbcr=${probe.gbcrDuringDrag} for ${probe.moves} moves`);
  check(
    "drag reordered the tab inside the same pane",
    probe.newIndex >= 4 &&
      Math.abs(probe.newIndex - probe.dstIdx) <= 4 &&
      probe.stripAfter === probe.stripCount,
    `"${probe.draggedTitle}" 2 -> ${probe.newIndex} (target ${probe.dstIdx}); strip ${probe.stripCount} -> ${probe.stripAfter}; before=${JSON.stringify(probe.titlesBefore.slice(0, 7))} after=${JSON.stringify(probe.titlesAfter.slice(0, 7))}`,
  );
}

console.log(
  JSON.stringify({
    tabsInPane: probe.stripCount,
    moves: probe.moves,
    frames: probe.frames,
    gapMs: { median: probe.medianGapMs, p95: probe.p95GapMs, max: probe.maxGapMs },
    moveCostMs: { p50: probe.moveP50, p95: probe.moveP95, max: probe.moveMax },
    layoutReads: probe.gbcrDuringDrag,
    longTasks: probe.longTasks,
    reorder: { from: 2, to: probe.newIndex, target: probe.dstIdx },
  }),
);

await api.call("command_execute", { id: "dock:toggle-both" }).catch(() => undefined);
await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
process.exitCode = report("tab-drag-120hz", Date.now() - started);
