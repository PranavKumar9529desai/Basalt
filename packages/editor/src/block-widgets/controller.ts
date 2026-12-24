/**
 * One controller per mounted widget DOM. Holds the descriptor, the mounted
 * handle, the data state, and the teardown hooks. Lifetime is keyed by the
 * element (see the WeakMap rationale in `kernel.ts`).
 */
import { noteMeasure } from "../perf/lens/measures";
import { EditorSelection, type ChangeDesc } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  openImageLightboxFacet,
  resolveAssetFacet,
} from "../facets";
import { collectDocumentImages } from "../input/embed-images";
import { isObjectFocused, setObjectFocus } from "../input/object-focus";
import {
  setEditSession,
  type EditSessionKind,
} from "../preview/edit-session";
import {
  extractContextMenuState,
  openContextMenuFacet,
  type ContextMenuEmbedTarget,
} from "../input/context-menu";
import { resetEmbedSyntaxWidth } from "../input/embed-resize";
import { DisposableStore } from "@workspace/utils/pure";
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
import { BLOCK_WIDGET_FRAME_CLASS } from "./frame-theme";

export interface Descriptor {
  readonly spec: AnyBlockWidgetSpec;
  readonly specId: string;
  readonly key: string;
  readonly mode: "live" | "reading" | "document";
  readonly source: BlockSource;
  /** Decoration range this widget was emitted for. For wikilink embeds it
   *  starts at the `!`, one position before the node the source describes. */
  readonly span: { readonly from: number; readonly to: number };
  readonly height: number;
  readonly events: "own" | "editor";
  readonly reveal: "caret" | "line" | "never";
  readonly inline?: boolean;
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
  // A div keeps this element out of the `.sat-prose pre` content recipe. It is
  // the frame's content on a failed mount, not the measured element.
  const root = document.createElement("div");
  root.dataset.widgetError = "";
  root.className = "cm-block-widget-error";
  root.textContent = text;
  return root;
}

function sameSource(a: BlockSource, b: BlockSource): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.mode === b.mode &&
    a.raw === b.raw &&
    a.revealed === b.revealed &&
    a.text === b.text
  );
}

/** One shared `ResizeObserver` per `EditorView`. Every mounted widget of a
 *  view reports into the same observer, and all of their resize callbacks in
 *  one frame collapse into a single `view.requestMeasure()`: a note with many
 *  images/tables/diagrams pays one observer and one measure per frame, not one
 *  per widget. */
interface ViewResizeBatcher {
  readonly observer: ResizeObserver;
  readonly observed: Set<HTMLElement>;
  measureFrame?: number;
}

const resizeBatchers = new WeakMap<EditorView, ViewResizeBatcher>();

function resizeBatcherFor(view: EditorView): ViewResizeBatcher | null {
  if (typeof ResizeObserver === "undefined") return null;
  const existing = resizeBatchers.get(view);
  if (existing) return existing;
  const batcher: ViewResizeBatcher = {
    observed: new Set(),
    observer: new ResizeObserver(() => {
      if (batcher.measureFrame !== undefined) return;
      batcher.measureFrame = requestAnimationFrame(() => {
        batcher.measureFrame = undefined;
        if (batcher.observed.size > 0 && view.dom.isConnected) {
          view.requestMeasure();
        }
      });
    }),
  };
  resizeBatchers.set(view, batcher);
  return batcher;
}

function observeViewSize(view: EditorView, el: HTMLElement): void {
  const batcher = resizeBatcherFor(view);
  if (!batcher) return;
  batcher.observed.add(el);
  batcher.observer.observe(el, { box: "border-box" });
}

function unobserveViewSize(view: EditorView, el: HTMLElement): void {
  const batcher = resizeBatchers.get(view);
  if (!batcher) return;
  batcher.observed.delete(el);
  batcher.observer.unobserve(el);
  if (batcher.observed.size > 0) return;
  batcher.observer.disconnect();
  if (batcher.measureFrame !== undefined) {
    cancelAnimationFrame(batcher.measureFrame);
    batcher.measureFrame = undefined;
  }
  resizeBatchers.delete(view);
}

export class Controller implements BlockUi<unknown> {
  descriptor: Descriptor;
  mounted: Mounted<unknown> | null = null;
  /** The kernel-owned frame CM measures. One element per mount; it carries
   *  the shell classes as well when a container claimed the widget. */
  element: HTMLElement | null = null;
  dataState: DataState<unknown> = { status: "idle" };

  private flight: Flight | null = null;
  private subscription: Subscription | null = null;
  private generation = 0;
  private disposed = false;
  private errored = false;
  private remounts = 0;
  private shellClass: string | null = null;
  private observedEl: HTMLElement | null = null;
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
    const doc = this.view.state.doc;
    // Block-relative only: an absolute offset captured by a widget would be
    // stale as soon as text is typed above it. One bounded allowance: a
    // widget may read/replace the line immediately after the block (the
    // `<!-- TBLFM:` line a table commit rewrites with its formula result).
    const limit = doc.lineAt(Math.min(source.to + 1, doc.length)).to;
    if (
      change.from < 0 ||
      change.to < change.from ||
      change.to > limit - source.from
    ) {
      return false;
    }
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
    // Focus first: caret reveal is focus-gated, so a selection dispatched on
    // an unfocused editor would not reveal anything until the next frame.
    this.view.focus();
    this.view.dispatch({
      selection: { anchor: source.from + at },
      scrollIntoView: true,
    });
  }

  /** Open the image lightbox at this target's place in the note's image list.
   *  One scan feeds both the click and the keyboard path, so the carousel
   *  index cannot disagree between them. */
  openImage(target: string, rect?: DOMRect): void {
    if (this.disposed) return;
    const open = this.view.state.facet(openImageLightboxFacet);
    if (!open) return;
    const images = collectDocumentImages(
      this.view.state,
      this.view.state.facet(resolveAssetFacet),
    );
    const index = images.findIndex((item) => item.target === target);
    if (index < 0) return;
    open(images, index, rect);
  }

  /** Enter an explicit `edit session` for this block/embed and select its
   *  editable interior (`contentSpan`, `head: from, anchor: to`), falling back
   *  to a collapsed caret inside the span when no `contentSpan` is declared. */
  openEditSession(opts?: {
    selection?: { from: number; to: number } | { anchor: number; head: number };
    reservedHeight?: number | null;
    textRowHeight?: number;
  }): void {
    if (this.disposed) return;
    const span = this.descriptor.span;
    const kind = this.editSessionKind();
    let selection: { anchor: number; head: number };
    if (opts?.selection) {
      if ("anchor" in opts.selection) {
        selection = opts.selection;
      } else {
        selection = { anchor: opts.selection.to, head: opts.selection.from };
      }
    } else {
      const content = this.computeContentSpan();
      if (content && content.from < content.to) {
        selection = { anchor: content.to, head: content.from };
      } else {
        const at = Math.min(span.from + 1, span.to);
        selection = { anchor: at, head: at };
      }
    }
    this.view.focus();
    this.view.dispatch({
      effects: [
        setObjectFocus.of(null),
        setEditSession.of({
          from: span.from,
          to: span.to,
          kind,
          ...(opts?.reservedHeight !== undefined
            ? { reservedHeight: opts.reservedHeight }
            : {}),
          textRowHeight: opts?.textRowHeight ?? this.view.defaultLineHeight,
        }),
      ],
      selection,
      scrollIntoView: true,
    });
  }

  private editSessionKind(): EditSessionKind {
    const spec = this.descriptor.spec;
    if (spec.editSessionKind) {
      return typeof spec.editSessionKind === "function"
        ? spec.editSessionKind(this.descriptor.source)
        : spec.editSessionKind;
    }
    if (spec.id === "table-block") return "table";
    if (spec.id === "note-embed") return "note-embed";
    if (spec.id === "drawing") return "drawing";
    if (spec.id === "math-block") return "math";
    return "block";
  }

  private computeContentSpan(): { from: number; to: number } | null {
    const spanFn = this.descriptor.spec.contentSpan;
    if (!spanFn) return null;
    try {
      return spanFn(this.descriptor.source);
    } catch {
      return null;
    }
  }

  isSelected(): boolean {
    const span = this.descriptor.span;
    return isObjectFocused(this.view.state, span.from, span.to);
  }

  /** Focus a single `image embed` via parallel `object focus` state (ADR-0146):
   *  parks a collapsed caret at its start edge so accidental typing inserts
   *  before the image and status-bar counts ignore it. */
  select(): void {
    if (this.disposed) return;
    const isSelectable =
      typeof this.descriptor.spec.selectable === "function"
        ? this.descriptor.spec.selectable(this.descriptor.source)
        : this.descriptor.spec.selectable === true;
    if (!isSelectable) return;
    const span = this.descriptor.span;
    this.view.focus();
    this.view.dispatch({
      selection: EditorSelection.cursor(span.from),
      effects: [setEditSession.of(null), setObjectFocus.of({ from: span.from, to: span.to })],
      userEvent: "select.pointer",
    });
  }

  /** Widget events are ignored by the editor's DOM handlers (`ignoreEvent`),
   *  so a selectable widget forwards its own gesture through the menu facet. */
  contextMenu(event: MouseEvent, kind?: string): void {
    const span = this.descriptor.span;
    const isSelectable =
      typeof this.descriptor.spec.selectable === "function"
        ? this.descriptor.spec.selectable(this.descriptor.source)
        : this.descriptor.spec.selectable === true;
    if (
      this.disposed ||
      (!isSelectable && kind !== "audio" && kind !== "video" && kind !== "pdf")
    ) {
      return;
    }
    const open = this.view.state.facet(openContextMenuFacet);
    if (!open) return;
    event.preventDefault();
    event.stopPropagation();
    const text = this.view.state.doc.sliceString(span.from, span.to);
    const reset = resetEmbedSyntaxWidth(text);
    const embed: ContextMenuEmbedTarget = {
      from: span.from,
      to: span.to,
      kind:
        kind === "image" || kind === "audio" || kind === "video" || kind === "pdf"
          ? kind
          : undefined,
      resetText: reset === text ? undefined : reset,
    };
    open({
      ...extractContextMenuState(
        this.view,
        event.clientX,
        event.clientY,
        event.target as HTMLElement | null,
      ),
      embed,
    });
  }

  measure(): void {
    if (this.disposed) return;
    noteMeasure("block-controller");
    this.view.requestMeasure();
  }

  onDispose(fn: () => void): void {
    if (this.disposed) return;
    this.disposers.add(fn);
  }

  mount(shellClass: string | null = null): HTMLElement {
    this.shellClass = shellClass;
    this.dataState = this.descriptor.request
      ? { status: "loading" }
      : { status: "idle" };
    let content: HTMLElement;
    try {
      const mounted = this.descriptor.spec.mount(this.descriptor.source, this);
      if (!mounted?.el) {
        return this.frame(errorElement(this.descriptor.source.text));
      }
      this.mounted = mounted;
      content = mounted.el;
    } catch {
      return this.frame(errorElement(this.descriptor.source.text));
    }
    const el = this.frame(content);
    controllers.set(el, this);
    this.bindPreviewClick(el);
    this.observeSize(el);
    controllersFor(this.view).add(this);
    if (this.descriptor.request) this.load(false);
    return el;
  }

  /** Content range the beside-source preview stands for; `null` when this is
   *  not the revealed mount or the spec declares no content span. */
  contentSpan(): { from: number; to: number } | null {
    const source = this.descriptor.source;
    const span = this.descriptor.spec.contentSpan;
    if (!source.revealed || !span) return null;
    try {
      return span(source);
    } catch {
      return null;
    }
  }

  /** A click on a beside-source preview selects the source it renders. The
   *  preview is not editable text, so the click is mapped to "edit this".
   *  Read the descriptor at event time: block spans move with every change. */
  private bindPreviewClick(el: HTMLElement): void {
    if (!this.descriptor.source.revealed) return;
    if (!this.descriptor.spec.contentSpan) return;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const span = this.contentSpan();
      if (!span || span.from >= span.to) return;
      event.preventDefault();
      event.stopPropagation();
      this.openEditSession({ selection: span });
    };
    this.disposers.addEventListener(el, "mousedown", onMouseDown);
  }

  /** Build the one element CM measures. A container shell is this same
   *  element, not a wrapper: background/padding stay outside the widget's own
   *  layout without adding a DOM level, and container-only selectors keep
   *  matching only widgets a container claimed. */
  private frame(content: HTMLElement): HTMLElement {
    const frame = document.createElement("div");
    const base = this.descriptor.inline
      ? `${BLOCK_WIDGET_FRAME_CLASS} cm-block-frame-inline`
      : BLOCK_WIDGET_FRAME_CLASS;
    frame.className = this.shellClass
      ? `${base} cm-block-shell ${this.shellClass}`
      : base;
    frame.appendChild(content);
    this.element = frame;
    return frame;
  }

  /** Adopt a fresh descriptor for the same id+key; re-render only when the
   *  source moved. Never remounts on a data change. */
  adopt(descriptor: Descriptor): void {
    if (this.disposed) return;
    const previous = this.descriptor;
    this.descriptor = descriptor;
    if (
      previous.key !== descriptor.key &&
      descriptor.source.revealed &&
      descriptor.request
    ) {
      // The beside-source preview keeps its DOM across edits, so its data
      // request must follow the new content instead of staying on the old key.
      this.releaseLoad();
      this.load(false);
    }
    if (sameSource(previous.source, descriptor.source)) return;
    if (!this.mounted?.update) return;
    this.notify();
  }

  /** Track a document change above the block: the content is unchanged, only
   *  the absolute span moved. No repaint, no rebuild. */
  remap(changes: ChangeDesc): void {
    if (this.disposed) return;
    const source = this.descriptor.source;
    // Text inserted exactly at `from` lands before the block, so the start
    // moves after it (`assoc: 1`); text inserted exactly at `to` lands after
    // the block, so the end stays before it (`assoc: -1`).
    const from = changes.mapPos(source.from, 1);
    const to = changes.mapPos(source.to, -1);
    if (from === source.from && to === source.to) return;
    if (from >= to) {
      // The edit consumed the block: nothing valid left to render.
      this.dispose();
      return;
    }
    const spanFrom = changes.mapPos(this.descriptor.span.from, 1);
    const spanTo = changes.mapPos(this.descriptor.span.to, -1);
    this.descriptor = {
      ...this.descriptor,
      source: { ...source, from, to },
      span: { from: spanFrom, to: spanTo },
    };
    // `BlockWidget.eq` holds, so CM never calls `updateDOM` here; the mounted
    // widget must still learn the new span (table chrome, pending focus).
    this.notify();
  }

  /** Whether this widget displays any of the changed vault paths. A
   *  path-only invalidation uses it to refresh only the affected widgets. */
  displaysAnyPath(paths: ReadonlySet<string>): boolean {
    if (paths.size === 0) return false;
    try {
      const affected = this.descriptor.spec.affectedPaths?.(
        this.descriptor.source,
        this.descriptor.host,
      );
      return affected?.some((path) => paths.has(path)) ?? false;
    } catch {
      return false;
    }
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
    if (this.observedEl) {
      unobserveViewSize(this.view, this.observedEl);
      this.observedEl = null;
    }
    this.mounted = null;
    this.element = null;
  }

  /** Re-measure whenever the widget's own box changes. Image decode, KaTeX
   *  fonts and diagram layout all resize after mount, and CM's height map only
   *  learns about it through `requestMeasure`. All widgets of a view share one
   *  observer, so their resizes coalesce into one measure per frame; on a
   *  remount the previous frame is swapped out for the new one. */
  private observeSize(el: HTMLElement): void {
    if (this.observedEl === el) return;
    const previous = this.observedEl;
    this.observedEl = el;
    // Observe the replacement before releasing the old frame: the batcher
    // tears itself down when its set empties, so the reverse order would
    // churn a fresh observer on every remount.
    observeViewSize(this.view, el);
    if (previous) unobserveViewSize(this.view, previous);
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
    // The replaced DOM's listeners and shared load belong to a handle that is
    // about to leave the screen; release them before the new mount.
    this.disposers.dispose();
    this.releaseLoad();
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
    this.mounted = mounted;
    const el = this.frame(mounted.el);
    controllers.set(el, this);
    this.bindPreviewClick(el);
    this.observeSize(el);
    if (old.parentNode) old.replaceWith(el);
    // `controllers` keeps `old → this`: CM destroys the tile through the
    // element it created, and that is the only path back to this controller
    // once the DOM has been swapped.
  }

  private toError(): void {
    this.errored = true;
    this.disposers.dispose();
    this.releaseLoad();
    // The frame this controller observed is leaving the screen: release it so
    // the shared observer can disconnect once no widget of the view remains.
    if (this.observedEl) {
      unobserveViewSize(this.view, this.observedEl);
      this.observedEl = null;
    }
    const old = this.element;
    const el = this.frame(errorElement(this.descriptor.source.text));
    if (old && old.parentNode) old.replaceWith(el);
    this.mounted = null;
    controllersFor(this.view).delete(this);
    // The old element stays mapped to this controller: CM still holds it as
    // the tile root and calls `destroy(old)` when the tile goes away.
  }
}
