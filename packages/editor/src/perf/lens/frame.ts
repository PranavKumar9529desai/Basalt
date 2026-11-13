/**
 * Frame sampler — groups observer events by sampled animation frame.
 *
 * Why not `performance.now()` per update: a keystroke can produce several
 * updates in one frame (dispatch + measure), and only the frame grouping makes
 * "5 updates for one keystroke" visible. Frames advance on rAF, so the tool
 * works without patching CM and costs one rAF callback while attached.
 */
import type { ViewUpdate } from "@codemirror/view";
import type { FrameRecord } from "./types";

/** Kept frames, not sampled frames: an idle editor draws 60 empty frames a
 *  second, so empty frames are dropped rather than evicting the window the
 *  developer just reproduced. */
const MAX_FRAMES = 600;

let enabled = false;
let frameIndex = 0;
let rafId = 0;
let current = blank(0);
const ring: FrameRecord[] = [];
/** Survives ring eviction: a developer who pauses before dumping must still see
 *  the work they just did, not the empty frames that evicted it. */
const cumulative = {
  updates: 0,
  measureUpdates: 0,
  transactions: 0,
  docChanges: 0,
};

function blank(index: number): FrameRecord {
  return {
    frame: index,
    updates: 0,
    measureUpdates: 0,
    transactions: 0,
    docChanges: 0,
    selectionSets: 0,
    geometryChanges: 0,
    heightChanges: 0,
    viewportChanges: 0,
    widgetEvents: 0,
  };
}

export function frameNow(): number {
  return frameIndex;
}

/** Called once per `ViewUpdate` (both phases). */
export function noteViewUpdate(update: ViewUpdate): void {
  if (!enabled) return;
  if (update.transactions.length === 0) {
    current.measureUpdates += 1;
    cumulative.measureUpdates += 1;
  } else {
    current.updates += 1;
    cumulative.updates += 1;
  }
  current.transactions += update.transactions.length;
  cumulative.transactions += update.transactions.length;
  if (update.docChanged) {
    current.docChanges += 1;
    cumulative.docChanges += 1;
  }
  if (update.selectionSet) current.selectionSets += 1;
  if (update.geometryChanged) current.geometryChanges += 1;
  if (update.heightChanged) current.heightChanges += 1;
  if (update.viewportChanged) current.viewportChanges += 1;
}

/** Attribute a widget-ledger event to the current frame. */
export function noteWidgetEvent(): void {
  if (enabled) current.widgetEvents += 1;
}

/** Close the current frame and start the next. Exported for tests and for the
 *  report path, so a dump does not depend on the next paint arriving. */
export function flushFrame(): void {
  if (!enabled) return;
  const empty =
    current.updates === 0 &&
    current.measureUpdates === 0 &&
    current.widgetEvents === 0;
  if (!empty) {
    ring.push(current);
    if (ring.length > MAX_FRAMES) ring.shift();
  }
  frameIndex += 1;
  current = blank(frameIndex);
}

function tick(): void {
  flushFrame();
  rafId = requestAnimationFrame(tick);
}

export function startFrames(): void {
  if (enabled) return;
  enabled = true;
  frameIndex = 0;
  current = blank(0);
  ring.length = 0;
  cumulative.updates = 0;
  cumulative.measureUpdates = 0;
  cumulative.transactions = 0;
  cumulative.docChanges = 0;
  rafId = requestAnimationFrame(tick);
}

export function stopFrames(): void {
  if (!enabled) return;
  // Keep the last frame: it holds the work done immediately before detaching.
  flushFrame();
  enabled = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

export function frames(): readonly FrameRecord[] {
  return ring;
}

export function cumulativeTotals(): typeof cumulative {
  return { ...cumulative };
}
