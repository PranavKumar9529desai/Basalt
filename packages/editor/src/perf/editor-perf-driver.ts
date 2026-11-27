/**
 * Shared editor perf plumbing. One implementation of frame pacing, viewport
 * anchoring, resource snapshots, percentile stats and `requestMeasure`
 * counting, consumed by the typing, deep and layout benchmarks.
 */
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface ResourceSnapshot {
  heapKB: number | null;
  domNodes: number;
}

let frameTimeouts = 0;

export function getFrameTimeouts(): number {
  return frameTimeouts;
}

export function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(finish);
    }
    setTimeout(() => {
      if (!done) frameTimeouts += 1;
      finish();
    }, 250);
  });
}

function clampPos(view: EditorView, pos: number): number {
  return Math.max(0, Math.min(pos, view.state.doc.length));
}

/** A detached view or jsdom has no layout to measure a viewport against. */
function containerHeight(view: EditorView): number {
  return view.scrollDOM.clientHeight || view.dom.clientHeight;
}

function assertAnchorInViewport(view: EditorView, pos: number): void {
  const vp = view.viewport;
  if (pos >= vp.from && pos <= vp.to) return;
  const slack =
    view.state.doc.lineAt(vp.from).length + view.state.doc.lineAt(vp.to).length;
  if (pos >= vp.from - slack && pos <= vp.to + slack) return;
  throw new Error(
    `benchmark anchor ${pos} is outside the viewport [${vp.from}, ${vp.to}] ` +
      `(scrollTop=${view.scrollDOM.scrollTop}, height=${containerHeight(view)}, docLength=${view.state.doc.length}) — ` +
      "the measurement would price unrendered text",
  );
}

/**
 * Put `pos` on screen and return it. CodeMirror materializes DOM only for the
 * viewport, so an off-screen anchor prices an unrendered document. The
 * selection is dispatched with `scrollIntoView`, a measure is requested, and a
 * frame is awaited before the viewport is read — a synchronous read here sees
 * the pre-scroll viewport and silently restores the bad measurement.
 */
export async function scrollAnchorIntoView(
  view: EditorView,
  pos: number,
): Promise<number> {
  const clamped = clampPos(view, pos);
  view.dispatch({ selection: { anchor: clamped }, scrollIntoView: true });
  view.requestMeasure();
  await nextFrame();

  const scroll = view.scrollDOM;
  if (containerHeight(view) <= 0) {
    scroll.scrollTop = view.lineBlockAt(clamped).top;
    return clamped;
  }

  for (let pass = 0; pass < 3; pass += 1) {
    const target = view.lineBlockAt(clamped).top;
    if (Math.abs(scroll.scrollTop - target) > 1) {
      scroll.scrollTop = target;
      view.requestMeasure();
      await nextFrame();
    }
    const vp = view.viewport;
    if (clamped >= vp.from && clamped <= vp.to) break;
    view.dispatch({ selection: { anchor: clamped }, scrollIntoView: true });
    view.requestMeasure();
    await nextFrame();
  }
  assertAnchorInViewport(view, clamped);
  return clamped;
}

/** Synchronous counterpart for the dispatch-only typing benchmark, which
 *  cannot await a frame. The async scroller owns the viewport assertion. */
export function scrollAnchorIntoViewSync(
  view: EditorView,
  pos: number,
): number {
  const clamped = clampPos(view, pos);
  view.dispatch({ selection: { anchor: clamped }, scrollIntoView: true });
  const scroll = view.scrollDOM;
  const target = view.lineBlockAt(clamped).top;
  if (Math.abs(scroll.scrollTop - target) > 1) scroll.scrollTop = target;
  view.requestMeasure();
  return clamped;
}

export function captureResources(view: EditorView): ResourceSnapshot {
  const mem = (
    performance as unknown as { memory?: { usedJSHeapSize: number } }
  ).memory;
  return {
    heapKB: mem ? mem.usedJSHeapSize / 1024 : null,
    domNodes: view.dom.querySelectorAll("*").length,
  };
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

/** Nearest rank selects the last sample at this n, so the percentile is the
 *  raw maximum rather than a tail estimate. */
export function nearestRankReachesMax(n: number, p: number): boolean {
  return n > 0 && Math.ceil(p * n) >= n;
}

let measureCount = 0;
const instrumented = new WeakSet<EditorView>();

export function resetMeasureCount(): void {
  measureCount = 0;
}

export function getMeasureCount(): number {
  return measureCount;
}

/** Count every `requestMeasure` issued through this view until restore. The
 *  wrapper is installed once per view so overlapping benchmarks cannot double
 *  count the same request. */
export function instrumentRequestMeasure(view: EditorView): () => void {
  if (instrumented.has(view)) return () => {};
  instrumented.add(view);
  const original = view.requestMeasure;
  view.requestMeasure = (...args: Parameters<EditorView["requestMeasure"]>) => {
    measureCount += 1;
    return original.apply(view, args);
  };
  return () => {
    view.requestMeasure = original;
    instrumented.delete(view);
  };
}

export function restoreEditorState(view: EditorView, state: EditorState): void {
  if (view.state === state) return;
  try {
    view.setState(state);
  } catch {
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: state.doc.toString(),
      },
      selection: {
        anchor: Math.min(state.selection.main.anchor, state.doc.length),
      },
    });
  }
}

export const editorPerfDriver = {
  nextFrame,
  getFrameTimeouts,
  scrollAnchorIntoView,
  scrollAnchorIntoViewSync,
  captureResources,
  percentile,
  nearestRankReachesMax,
  resetMeasureCount,
  getMeasureCount,
  instrumentRequestMeasure,
  restoreEditorState,
};
