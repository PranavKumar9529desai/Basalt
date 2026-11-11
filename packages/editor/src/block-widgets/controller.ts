/**
 * One controller per mounted widget DOM. Holds the descriptor, the mounted
 * handle, the data state, and the teardown hooks. Lifetime is keyed by the
 * element (see the WeakMap rationale in `kernel.ts`).
 */
import type { ChangeDesc } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { DisposableStore } from "@workspace/utils";
import {
  type AnyBlockWidgetSpec,
  type BlockHost,
  type BlockSource,
  type BlockUi,
  type DataRequest,
  type DataState,
  type Mounted,
} from "./contract";
import {
  subscribeFlight,
  unsubscribeFlight,
  type Flight,
  type Subscription,
} from "./data-plane";

export interface Descriptor {
  readonly spec: AnyBlockWidgetSpec;
  readonly specId: string;
  readonly key: string;
  readonly mode: "live" | "reading";
  readonly source: BlockSource;
  readonly height: number;
  readonly events: "own" | "editor";
  readonly reveal: "caret" | "never";
  readonly host: BlockHost;
  readonly request: DataRequest<unknown> | null;
}

const NEVER_ABORTED = new AbortController().signal;

export const controllers = new WeakMap<Element, Controller>();
export const controllersByView = new WeakMap<EditorView, Set<Controller>>();

export function controllersFor(view: EditorView): Set<Controller> {
  let set = controllersByView.get(view);
  if (!set) {
    set = new Set();
    controllersByView.set(view, set);
  }
  return set;
}

function previousValue(state: DataState<unknown>): unknown {
  if (state.status === "ready") return state.value;
  if (state.status === "loading" || state.status === "error") {
    return state.previous;
  }
  return undefined;
}

function errorElement(text: string): HTMLElement {
  const pre = document.createElement("pre");
  pre.dataset.widgetError = "";
  pre.className = "cm-block-widget-error";
  pre.textContent = text;
  return pre;
}

function sameSource(a: BlockSource, b: BlockSource): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.mode === b.mode &&
    a.raw === b.raw &&
    a.text === b.text
  );
}

export class Controller implements BlockUi<unknown> {
  descriptor: Descriptor;
  mounted: Mounted<unknown> | null = null;
  element: HTMLElement | null = null;
  dataState: DataState<unknown> = { status: "idle" };

  private flight: Flight | null = null;
  private subscription: Subscription | null = null;
  private generation = 0;
  private disposed = false;
  private errored = false;
  private remounts = 0;
  private readonly disposers = new DisposableStore();

  constructor(
    readonly view: EditorView,
    descriptor: Descriptor,
  ) {
    this.descriptor = descriptor;
  }

  get signal(): AbortSignal {
    // Shared by every subscriber of the key; fires when the last one leaves.
    return this.flight?.cts.token.signal ?? NEVER_ABORTED;
  }

  get state(): DataState<unknown> {
    return this.dataState;
  }

  get host(): BlockHost {
    return this.descriptor.host;
  }

  coords(pos: number): { x: number; y: number } | null {
    if (this.disposed) return null;
    try {
      const rect = this.view.coordsAtPos(pos);
      return rect ? { x: rect.left, y: rect.top } : null;
    } catch {
      return null;
    }
  }

  lineAt(pos: number) {
    const source = this.descriptor.source;
    const doc = this.view.state.doc;
    const line = doc.lineAt(
      Math.max(0, Math.min(source.from + pos, doc.length)),
    );
    return {
      from: line.from - source.from,
      to: line.to - source.from,
      number: line.number,
      text: line.text,
    };
  }

  edit(change: {
    from: number;
    to: number;
    insert: string;
    expect?: string;
  }): boolean {
    if (this.disposed) return false;
    const source = this.descriptor.source;
    const length = source.to - source.from;
    // Block-relative only: an absolute offset captured by a widget would be
    // stale as soon as text is typed above it.
    if (change.from < 0 || change.to < change.from || change.to > length) {
      return false;
    }
    const doc = this.view.state.doc;
    const from = source.from + change.from;
    const to = source.from + change.to;
    if (
      change.expect !== undefined &&
      doc.sliceString(from, to) !== change.expect
    ) {
      return false;
    }
    this.view.dispatch({ changes: { from, to, insert: change.insert } });
    return true;
  }

  reveal(pos?: number): void {
    if (this.disposed) return;
    const source = this.descriptor.source;
    const length = source.to - source.from;
    const at = pos ?? Math.min(1, length);
    if (at < 0 || at > length) return;
    this.view.dispatch({
      selection: { anchor: source.from + at },
      scrollIntoView: true,
    });
    this.view.focus();
  }

  measure(): void {
    if (this.disposed) return;
    this.view.requestMeasure();
  }

  onDispose(fn: () => void): void {
    if (this.disposed) return;
    this.disposers.add(fn);
  }

  mount(): HTMLElement {
    this.dataState = this.descriptor.request
      ? { status: "loading" }
      : { status: "idle" };
    let mounted: Mounted<unknown>;
    try {
      mounted = this.descriptor.spec.mount(this.descriptor.source, this);
    } catch {
      return errorElement(this.descriptor.source.text);
    }
    if (!mounted?.el) return errorElement(this.descriptor.source.text);
    this.mounted = mounted;
    this.element = mounted.el;
    controllers.set(mounted.el, this);
    controllersFor(this.view).add(this);
    if (this.descriptor.request) this.load(false);
    return mounted.el;
  }

  /** Adopt a fresh descriptor for the same id+key; re-render only when the
   *  source moved. Never remounts on a data change. */
  adopt(descriptor: Descriptor): void {
    if (this.disposed) return;
    const previous = this.descriptor;
    this.descriptor = descriptor;
    if (sameSource(previous.source, descriptor.source)) return;
    if (!this.mounted?.update) return;
    this.notify();
  }

  /** Track a document change above the block: the content is unchanged, only
   *  the absolute span moved. No repaint, no rebuild. */
  remap(changes: ChangeDesc): void {
    if (this.disposed) return;
    const source = this.descriptor.source;
    const from = changes.mapPos(source.from, -1);
    const to = changes.mapPos(source.to, 1);
    if (from === source.from && to === source.to) return;
    this.descriptor = {
      ...this.descriptor,
      source: { ...source, from, to },
    };
  }

  refresh(): void {
    if (this.disposed || this.errored) return;
    if (!this.descriptor.request) return;
    if (this.descriptor.host.isIndexing?.()) {
      this.setData(
        { status: "loading", previous: previousValue(this.dataState) },
        true,
      );
      return;
    }
    this.load(true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.releaseLoad();
    if (this.element) controllers.delete(this.element);
    controllersByView.get(this.view)?.delete(this);
    // LIFO teardown with per-hook exception isolation (ADR-090).
    this.disposers.dispose();
    this.mounted = null;
    this.element = null;
  }

  private releaseLoad(): void {
    unsubscribeFlight(this.flight, this.subscription);
    this.flight = null;
    this.subscription = null;
  }

  private load(notifyLoading: boolean): void {
    const request = this.descriptor.request;
    if (!request) return;
    if (this.descriptor.host.isIndexing?.()) {
      // Queries against a half-built index would return wrong results; stay
      // loading until the host dispatches `invalidateBlockWidgets`.
      this.setData(
        { status: "loading", previous: previousValue(this.dataState) },
        notifyLoading,
      );
      return;
    }
    const token = ++this.generation;
    const previous = previousValue(this.dataState);
    this.releaseLoad();
    this.setData({ status: "loading", previous }, notifyLoading);

    const subscription: Subscription = {
      active: true,
      receive: (value) => {
        if (this.disposed || token !== this.generation) return;
        this.setData({ status: "ready", value }, true);
      },
      fail: (error) => {
        if (this.disposed || token !== this.generation) return;
        this.setData({ status: "error", error, previous }, true);
      },
    };
    this.subscription = subscription;
    this.flight = subscribeFlight(
      request.key,
      (signal) => request.load(signal),
      subscription,
    );
  }

  private setData(next: DataState<unknown>, notify: boolean): void {
    this.dataState = next;
    if (notify) this.notify();
  }

  private notify(): void {
    if (this.disposed || this.errored) return;
    const mounted = this.mounted;
    if (!mounted?.update) return;
    try {
      mounted.update(this.descriptor.source, this);
    } catch {
      this.remount();
    }
  }

  /** One remount after an `update` throw, then a plain error box. */
  private remount(): void {
    const old = this.element;
    this.remounts += 1;
    if (this.remounts > 1 || !old) {
      this.toError();
      return;
    }
    let mounted: Mounted<unknown>;
    try {
      mounted = this.descriptor.spec.mount(this.descriptor.source, this);
    } catch {
      this.toError();
      return;
    }
    if (!mounted?.el) {
      this.toError();
      return;
    }
    controllers.delete(old);
    this.mounted = mounted;
    this.element = mounted.el;
    controllers.set(mounted.el, this);
    if (old.parentNode) old.replaceWith(mounted.el);
  }

  private toError(): void {
    this.errored = true;
    const old = this.element;
    const el = errorElement(this.descriptor.source.text);
    if (old) {
      controllers.delete(old);
      if (old.parentNode) old.replaceWith(el);
    }
    this.element = el;
    this.mounted = null;
    controllersFor(this.view).delete(this);
  }
}

/** The one internal `WidgetType`. Contributors never subclass it. */
