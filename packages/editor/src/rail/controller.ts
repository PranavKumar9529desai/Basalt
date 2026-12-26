import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import {
  buildRailSnapshot,
  railItemVisible,
  resolveActiveRailItem,
} from "./model";
import {
  EMPTY_RAIL_SNAPSHOT,
  type DocumentItemScan,
  type RailActiveContext,
  type RailConfig,
  type RailItem,
  type RailSnapshot,
} from "./types";

export const RAIL_DEBOUNCE_MS = 300;

interface IdleTask {
  cancel(): void;
}

function scheduleIdle(run: () => void): IdleTask {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(run, { timeout: 200 });
    return { cancel: () => cancelIdleCallback(handle) };
  }
  const handle = setTimeout(run, 0);
  return { cancel: () => clearTimeout(handle) };
}

const controllersByView = new WeakMap<EditorView, RailController>();
const controllerOwners = new WeakMap<RailController, object>();

function fallbackLine(view: EditorView): number {
  const doc = view.state.doc;
  const from = Math.max(0, Math.min(view.viewport.from, doc.length));
  return doc.lineAt(from).number;
}

/** One rail controller per editor view. Owns scanning, coalescing, snapshot
 *  state, active-section resolution and subscriber notification. */
export class RailController {
  private snapshot: RailSnapshot = EMPTY_RAIL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private initialTask: IdleTask | null = null;
  private destroyed = false;
  private pinnedItemId: string | null = null;
  private pinnedAwaitingReveal = false;
  private activeScheduled = false;

  constructor(
    private readonly view: EditorView,
    private readonly config: RailConfig,
  ) {
    this.scheduleInitialScan();
  }

  /** Defer the first full-document outline scan off the note-open critical
   *  path; the rail renders its snapshot when the idle task completes. */
  scheduleInitialScan(): void {
    if (this.destroyed || this.initialTask || this.timer !== null) return;
    this.initialTask = scheduleIdle(() => {
      this.initialTask = null;
      if (!this.destroyed) this.scanNow();
    });
  }

  private cancelInitialScan(): void {
    if (!this.initialTask) return;
    this.initialTask.cancel();
    this.initialTask = null;
  }

  readonly getSnapshot = (): RailSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.destroyed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  scheduleScan(): void {
    if (this.destroyed || this.timer !== null || this.initialTask !== null) return;
    const delay = Math.max(0, this.config.debounceMs ?? RAIL_DEBOUNCE_MS);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.scanNow();
    }, delay);
  }

  scanNow(): void {
    if (this.destroyed) return;
    this.cancelInitialScan();
    const text = this.view.state.doc.toString();
    let scan: DocumentItemScan = { items: [] };
    try {
      const result = this.config.scanDocumentItems(text);
      if (result) scan = { items: result.items ?? [] };
    } catch {
      scan = { items: [] };
    }
    let built: RailSnapshot;
    try {
      built = buildRailSnapshot(this.config.providers, scan);
    } catch {
      built = EMPTY_RAIL_SNAPSHOT;
    }
    this.snapshot = {
      items: built.items,
      activeItemId: this.resolveActive(built.items),
    };
    this.notify();
  }

  /** Schedule one active-section recompute after the current measure cycle. */
  scheduleActive(): void {
    if (this.destroyed || this.activeScheduled) return;
    this.activeScheduled = true;
    queueMicrotask(() => {
      this.activeScheduled = false;
      this.updateActive();
    });
  }

  /** Recompute the active rail item from the viewport without rescanning. */
  updateActive(): void {
    if (this.destroyed) return;
    const activeItemId = this.resolveActive(this.snapshot.items);
    if (activeItemId === this.snapshot.activeItemId) return;
    this.snapshot = { ...this.snapshot, activeItemId };
    this.notify();
  }

  activate(item: RailItem): void {
    if (this.destroyed) return;
    const lineNumber = item.anchor.line;
    const doc = this.view.state.doc;
    if (lineNumber < 1 || lineNumber > doc.lines) return;
    const line = doc.line(lineNumber);
    this.pinnedItemId = item.id;
    this.pinnedAwaitingReveal = true;
    if (this.snapshot.activeItemId !== item.id) {
      this.snapshot = { ...this.snapshot, activeItemId: item.id };
      this.notify();
    }
    this.view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, {
        y: "start",
        yMargin: 48,
      }),
    });
    this.view.focus();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pinnedItemId = null;
    this.pinnedAwaitingReveal = false;
    this.cancelInitialScan();
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.listeners.clear();
  }

  private resolveActive(items: readonly RailItem[]): string | null {
    const context = this.activeContext();
    if (this.pinnedItemId !== null) {
      const pinned = items.find((item) => item.id === this.pinnedItemId);
      if (!pinned) {
        this.pinnedItemId = null;
        this.pinnedAwaitingReveal = false;
      } else if (
        railItemVisible(pinned, context.visibleFrom, context.visibleTo)
      ) {
        this.pinnedAwaitingReveal = false;
        return pinned.id;
      } else if (this.pinnedAwaitingReveal) {
        return pinned.id;
      } else {
        this.pinnedItemId = null;
      }
    }
    return resolveActiveRailItem(items, context);
  }

  private fallbackContext(line: number): RailActiveContext {
    return {
      anchorLine: line,
      visibleFrom: 1,
      visibleTo: this.view.state.doc.lines,
      atBottom: false,
    };
  }

  private activeContext(): RailActiveContext {
    const doc = this.view.state.doc;
    const line = fallbackLine(this.view);
    try {
      const rect = this.view.scrollDOM.getBoundingClientRect();
      if (rect.height <= 0) return this.fallbackContext(line);
      const scale = this.view.scaleY || 1;
      const top = Math.max(0, (rect.top - this.view.documentTop) / scale);
      const bottom = Math.max(top, top + rect.height / scale);
      const lineAtHeight = (height: number): number => {
        try {
          const block = this.view.lineBlockAtHeight(
            Math.max(0, height) + 1,
          );
          return doc.lineAt(
            Math.max(0, Math.min(block.from, doc.length)),
          ).number;
        } catch {
          return line;
        }
      };
      const maxScroll =
        this.view.scrollDOM.scrollHeight -
        this.view.scrollDOM.clientHeight;
      return {
        anchorLine: lineAtHeight(top),
        visibleFrom: lineAtHeight(top),
        visibleTo: lineAtHeight(Math.max(top, bottom - 1)),
        atBottom:
          maxScroll > 1 &&
          this.view.scrollDOM.scrollTop >= maxScroll - 1,
      };
    } catch {
      return this.fallbackContext(line);
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        continue;
      }
    }
  }
}

/** The rail controller installed for `view`, if the rail extension is active. */
export function railControllerFor(
  view: EditorView | null | undefined,
): RailController | undefined {
  return view ? controllersByView.get(view) : undefined;
}

/** CodeMirror extension that installs one rail controller for the view. */
export function railExtension(config: RailConfig): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      private readonly controller: RailController;

      constructor(private readonly view: EditorView) {
        const existing = controllersByView.get(view);
        this.controller = existing ?? new RailController(view, config);
        controllersByView.set(view, this.controller);
        controllerOwners.set(this.controller, this);
        if (existing) existing.scheduleInitialScan();
      }

      update(update: ViewUpdate): void {
        if (update.docChanged) {
          this.controller.scheduleScan();
        } else if (update.viewportChanged || update.geometryChanged) {
          this.controller.scheduleActive();
        }
      }

      destroy(): void {
        const controller = this.controller;
        const view = this.view;
        queueMicrotask(() => {
          if (controllerOwners.get(controller) !== this) return;
          controllersByView.delete(view);
          controller.destroy();
        });
      }
    },
  );
  const scrollObserver = EditorView.domEventHandlers({
    scroll(_event, view) {
      controllersByView.get(view)?.scheduleActive();
      return false;
    },
  });
  return [plugin, scrollObserver];
}
