import type { ChangeSpec, StateEffect } from "@codemirror/state";
import { noteMeasure } from "./perf/lens/measures";
import {
  ViewPlugin,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { DisposableStore } from "@workspace/utils/pure";

/**
 * The one capability bundle handed to consumers that must read or write the
 * document but must not hold the `EditorView`.
 *
 * Two consumers exist, and both used to reach through a hole in the kernel:
 * the frontmatter panel / table `</>` toggle (which need a change sink and a
 * scroll snapshot) and the composer (which needs a document-anchored position
 * it can re-measure, plus a focus sink). One shape, one implementation, so a
 * third accessor never becomes the easy fix for a new caller (ADR-099 known
 * debt, ADR-099 §2).
 *
 * Every position is a document offset. Nothing here caches a screen point:
 * `trackRange` re-measures on the editor's own measure cycle, and the listener
 * receives a rect that is only valid until the next measure.
 */
export interface EditorCapabilities {
  /** Current document length. */
  readonly length: number;
  /** Resolve a position to its line, in document coordinates. */
  lineAt(pos: number): { from: number; to: number; number: number; text: string };
  /** Text in `[from, to)` of the current document. */
  sliceString(from: number, to: number): string;
  /** One transaction (one undo step). `addToHistory: false` is intentionally
   *  not expressible: a flow the user can stop mid-way must undo to where
   *  they stopped (ADR-099 §4). */
  dispatch(spec: EditorDispatchSpec): void;
  /** Move keyboard focus into the editor surface. */
  focus(): void;
  /** CodeMirror scroll snapshot, replayed with a later `dispatch` to keep a
   *  collapse from jumping the fold (table `</>` toggle). */
  scrollSnapshot(): StateEffect<unknown>;
  /**
   * Track the screen rect of a live document range. `read` is called on every
   * measure; return `null` when the range no longer exists. `listener` fires
   * once after the opening update flushes and then only when the rect changed — on scroll,
   * window resize, geometry changes and document edits. `null` means the range
   * is outside the viewport.
   */
  trackRange(
    read: () => CapabilityRange | null,
    listener: (rect: DOMRect | null) => void,
  ): () => void;
}

export interface CapabilityRange {
  from: number;
  to: number;
  /** Side of an insertion at `from`/`to` when the range is remeasured. */
  assoc?: -1 | 1;
}

export interface EditorDispatchSpec {
  changes?: ChangeSpec | readonly ChangeSpec[];
  selection?: { anchor: number; head?: number };
  effects?: StateEffect<unknown> | readonly StateEffect<unknown>[];
  userEvent?: string;
  scrollIntoView?: boolean;
}

interface Tracker {
  read(): CapabilityRange | null;
  listener: (rect: DOMRect | null) => void;
  last: DOMRect | null;
  emitted: boolean;
  retries: number;
}

const trackersByView = new WeakMap<EditorView, Set<Tracker>>();

function sameRect(a: DOMRect | null, b: DOMRect | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height
  );
}

function isTrackerActive(view: EditorView, tracker: Tracker): boolean {
  return trackersByView.get(view)?.has(tracker) ?? false;
}

function emitRect(
  tracker: Tracker,
  next: DOMRect | null,
): void {
  if (tracker.emitted && sameRect(tracker.last, next)) return;
  tracker.emitted = true;
  tracker.last = next;
  tracker.listener(next);
}

/** Returns false when layout is not ready yet; the caller retries on the
 *  next frame instead of publishing a transient `null`. */
function measureTracker(view: EditorView, tracker: Tracker): boolean {
  const range = tracker.read();
  let next: DOMRect | null = null;
  if (range) {
    const length = view.state.doc.length;
    const from = Math.max(0, Math.min(range.from, length));
    const to = Math.max(from, Math.min(range.to, length));
    const start = view.coordsAtPos(from, range.assoc ?? 1);
    const end = to === from ? start : view.coordsAtPos(to, -1);
    if (!start || !end) return false;
    const top = Math.min(start.top, end.top);
    const bottom = Math.max(start.bottom, end.bottom);
    next = new DOMRect(start.left, top, Math.max(0, end.right - start.left), bottom - top);
  }
  // `coordsAtPos` extrapolates for positions inside the document but outside
  // the rendered viewport, so a scrolled-away anchor would otherwise publish a
  // rect that puts the overlay over unrelated text. The contract is `null` when
  // the range is not visible; enforce it here, once.
  if (next) {
    const viewport = view.scrollDOM.getBoundingClientRect();
    const visible =
      next.bottom >= viewport.top &&
      next.top <= viewport.bottom &&
      next.right >= viewport.left &&
      next.left <= viewport.right;
    if (!visible) next = null;
  }
  emitRect(tracker, next);
  return true;
}

function onNextFrame(view: EditorView, callback: () => void): void {
  const win = view.dom.ownerDocument.defaultView;
  if (win && typeof win.requestAnimationFrame === "function") {
    win.requestAnimationFrame(callback);
  } else {
    setTimeout(callback, 0);
  }
}

/** Measure one tracker, retrying a short bounded number of frames when the
 *  first pass lands before layout exists; after that publish `null`. */
function runTrackerMeasure(view: EditorView, tracker: Tracker): void {
  if (!isTrackerActive(view, tracker)) return;
  if (measureTracker(view, tracker)) {
    tracker.retries = 0;
    return;
  }
  if (tracker.retries < 2) {
    tracker.retries += 1;
    onNextFrame(view, () => {
      if (!isTrackerActive(view, tracker)) return;
      view.requestMeasure({ read: () => runTrackerMeasure(view, tracker) });
    });
    return;
  }
  emitRect(tracker, null);
}

function measureAll(view: EditorView): void {
  const trackers = trackersByView.get(view);
  if (!trackers) return;
  // Snapshot: a listener may unsubscribe itself while the loop runs.
  for (const tracker of Array.from(trackers)) runTrackerMeasure(view, tracker);
}

/** Schedules the measure pass `trackRange` subscribers depend on. Scroll and
 *  window resize are DOM events CodeMirror's own update cycle does not report
 *  at frame rate. */
class CapabilityMeasurePlugin {
  private readonly disposers = new DisposableStore();

  private readonly schedule = (): void => {
    if (!trackersByView.get(this.view)?.size) return;
    noteMeasure("capabilities");
    this.view.requestMeasure({ read: () => measureAll(this.view) });
  };

  constructor(private readonly view: EditorView) {
    this.disposers.addEventListener(view.scrollDOM, "scroll", this.schedule, {
      passive: true,
    });
    this.disposers.addEventListener(window, "resize", this.schedule);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.geometryChanged || update.viewportChanged) {
      this.schedule();
    }
  }

  destroy(): void {
    this.disposers.dispose();
  }
}

export const editorCapabilitiesExtension =
  ViewPlugin.fromClass(CapabilityMeasurePlugin);

export function createEditorCapabilities(view: EditorView): EditorCapabilities {
  return {
    get length() {
      return view.state.doc.length;
    },
    lineAt(pos: number) {
      const line = view.state.doc.lineAt(pos);
      return {
        from: line.from,
        to: line.to,
        number: line.number,
        text: line.text,
      };
    },
    sliceString(from: number, to: number) {
      return view.state.doc.sliceString(from, to);
    },
    dispatch(spec: EditorDispatchSpec) {
      view.dispatch(spec);
    },
    focus() {
      view.focus();
    },
    scrollSnapshot() {
      return view.scrollSnapshot();
    },
    trackRange(read, listener) {
      if (!view.plugin(editorCapabilitiesExtension)) {
        throw new Error(
          "trackRange requires editorCapabilitiesExtension in the editor extensions",
        );
      }
      let trackers = trackersByView.get(view);
      if (!trackers) {
        trackers = new Set();
        trackersByView.set(view, trackers);
      }
      const tracker: Tracker = {
        read,
        listener,
        last: null,
        emitted: false,
        retries: 0,
      };
      trackers.add(tracker);
      noteMeasure("capabilities");
      view.requestMeasure({ read: () => runTrackerMeasure(view, tracker) });
      // The initial request is often queued from inside a plugin update. Once
      // that update has finished (this microtask), flush CodeMirror's pending
      // measure and read layout directly if the rAF measure has not delivered
      // yet — a backgrounded window can throttle animation frames, leaving the
      // step's overlay waiting on paint [hypothesis: backgrounded-window frame
      // throttling; derived: CodeMirror measure scheduling].
      queueMicrotask(() => {
        if (!isTrackerActive(view, tracker)) return;
        if (tracker.emitted && tracker.last !== null) return;
        runTrackerMeasure(view, tracker);
      });
      return () => {
        trackers.delete(tracker);
      };
    },
  };
}
