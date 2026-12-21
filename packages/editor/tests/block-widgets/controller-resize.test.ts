/**
 * One shared `ResizeObserver` per `EditorView` (block-widget controller).
 *
 * A note with many images/tables/diagrams mounts many block widgets; each one
 * used to allocate its own observer and its own measure frame. These tests pin
 * the batcher contract: one observer per view, one `requestMeasure` per frame
 * no matter how many widgets resized, a clean swap on remount, and a full
 * teardown (unobserve, cancel, disconnect) when the last widget goes away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { buildPreviewState } from "../../src/preview/collector";
import {
  controllers,
  type Descriptor,
} from "../../src/block-widgets/controller";
import {
  defineBlockWidget,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import { createEditorState } from "../_helpers/parse-markdown";

interface WidgetHandle {
  toDOM(view: EditorView): HTMLElement;
  destroy(dom: HTMLElement): void;
}

function widgetsIn(
  decorations: ReturnType<typeof buildPreviewState>["decorations"],
): WidgetHandle[] {
  const out: WidgetHandle[] = [];
  decorations.between(0, 1e9, (_from, _to, deco) => {
    const widget = (deco.spec as { widget?: WidgetHandle }).widget;
    if (widget) out.push(widget);
  });
  return out;
}

/** The observer double. `trigger()` plays the browser's resize callback; the
 *  controller's callback ignores the entries, so an empty list is faithful. */
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  readonly observe = vi.fn((_el: Element, _options?: ResizeObserverOptions) => {});
  readonly unobserve = vi.fn((_el: Element) => {});
  readonly disconnect = vi.fn(() => {});
  readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

/** CodeMirror's own view also constructs a `ResizeObserver` when the global is
 *  a function, so views are created first and only widget mounting runs under
 *  the double. `vi.unstubAllGlobals` restores the real global in `afterEach`. */
function installResizeObserver(): void {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
}

interface FrameQueue {
  pending: FrameRequestCallback[];
  handles: number[];
  cancelled: number[];
  flush(): void;
}

function mockFrames(): FrameQueue {
  const pending: FrameRequestCallback[] = [];
  const handles: number[] = [];
  const cancelled: number[] = [];
  let next = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    pending.push(cb);
    const handle = ++next;
    handles.push(handle);
    return handle;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((handle) => {
    cancelled.push(handle);
  });
  return {
    pending,
    handles,
    cancelled,
    flush() {
      for (const cb of pending.splice(0)) cb(performance.now());
    },
  };
}

const spec: BlockWidgetSpec = {
  id: "resize-probe",
  claim: (probe) => probe.node === "FencedCode",
  mount: () => ({ el: document.createElement("div") }),
  height: () => -1,
  events: "own",
  editTrigger: "explicit",
};

function fencedBlocks(count: number): string {
  return Array.from(
    { length: count },
    (_, index) => `\`\`\`probe-${index}\nbody ${index}\n\`\`\``,
  ).join("\n\n");
}

const views: EditorView[] = [];
const parents: HTMLElement[] = [];
const mounts: { widget: WidgetHandle; el: HTMLElement }[] = [];

function makeView(doc: string, extensions: Extension[] = [defineBlockWidget(spec)]): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  parents.push(parent);
  const state = createEditorState(doc, {
    selection: doc.length,
    extensions,
  });
  const view = new EditorView({ state, parent });
  views.push(view);
  return view;
}

/** Mount `count` widgets into `view` through the kernel's real `toDOM` path. */
function mountWidgets(
  view: EditorView,
  count: number,
): { widget: WidgetHandle; el: HTMLElement }[] {
  const widgets = widgetsIn(buildPreviewState(view.state, false).decorations);
  expect(widgets).toHaveLength(count);
  return widgets.map((widget) => {
    const el = widget.toDOM(view);
    const entry = { widget, el };
    mounts.push(entry);
    return entry;
  });
}

beforeEach(() => {
  MockResizeObserver.instances = [];
});

afterEach(() => {
  for (const { widget, el } of mounts.splice(0)) widget.destroy(el);
  for (const view of views.splice(0)) view.destroy();
  for (const parent of parents.splice(0)) parent.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("shared block-widget resize observer", () => {
  it("constructs one ResizeObserver for five widgets in one view", () => {
    const view = makeView(fencedBlocks(5));
    installResizeObserver();

    mountWidgets(view, 5);

    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(MockResizeObserver.instances[0].observe).toHaveBeenCalledTimes(5);
  });

  it("coalesces three widget resizes in one frame into one requestMeasure", () => {
    const view = makeView(fencedBlocks(5));
    installResizeObserver();
    const frames = mockFrames();
    const measure = vi.spyOn(view, "requestMeasure").mockImplementation(() => {});
    mountWidgets(view, 5);
    const observer = MockResizeObserver.instances[0];

    observer.trigger();
    observer.trigger();
    observer.trigger();
    expect(frames.pending).toHaveLength(1);
    expect(measure).not.toHaveBeenCalled();

    frames.flush();
    expect(measure).toHaveBeenCalledTimes(1);

    // The next resize starts a fresh frame.
    observer.trigger();
    expect(frames.pending).toHaveLength(1);
    frames.flush();
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it("skips the measure when the view is detached", () => {
    const view = makeView(fencedBlocks(1));
    installResizeObserver();
    const frames = mockFrames();
    const measure = vi.spyOn(view, "requestMeasure").mockImplementation(() => {});
    mountWidgets(view, 1);
    view.dom.parentElement?.remove();
    const observer = MockResizeObserver.instances[0];

    observer.trigger();
    frames.flush();

    expect(measure).not.toHaveBeenCalled();
  });

  it("swaps the observed frame on remount without a second observer", () => {
    let mountCount = 0;
    const remounting: BlockWidgetSpec = {
      ...spec,
      id: "resize-remount",
      mount: () => {
        mountCount += 1;
        return {
          el: document.createElement("div"),
          update() {
            throw new Error("update failed");
          },
        };
      },
    };
    const view = makeView(fencedBlocks(1), [defineBlockWidget(remounting)]);
    installResizeObserver();
    const [{ el: oldFrame }] = mountWidgets(view, 1);
    const observer = MockResizeObserver.instances[0];
    expect(observer.observe).toHaveBeenCalledTimes(1);

    // A fresh descriptor fires `update` on the mounted handle; it throws and
    // the controller remounts, swapping the observed element.
    const controller = controllers.get(oldFrame);
    expect(controller).toBeDefined();
    const descriptor: Descriptor = {
      ...controller!.descriptor,
      source: {
        ...controller!.descriptor.source,
        text: "```probe\nchanged\n```",
      },
    };
    controller!.adopt(descriptor);

    expect(mountCount).toBe(2);
    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(observer.observe).toHaveBeenCalledTimes(2);
    const newFrame = observer.observe.mock.calls[1][0];
    expect(newFrame).not.toBe(oldFrame);
    expect(observer.unobserve).toHaveBeenCalledTimes(1);
    expect(observer.unobserve.mock.calls[0][0]).toBe(oldFrame);
  });

  it("unobserves the frame and disconnects the observer when a widget errors twice", () => {
    let mountCount = 0;
    const failing: BlockWidgetSpec = {
      ...spec,
      id: "resize-error",
      mount: () => {
        mountCount += 1;
        return {
          el: document.createElement("div"),
          update() {
            throw new Error("update failed");
          },
        };
      },
    };
    const view = makeView(fencedBlocks(1), [defineBlockWidget(failing)]);
    installResizeObserver();
    const [{ el: firstFrame }] = mountWidgets(view, 1);
    const observer = MockResizeObserver.instances[0];
    expect(observer.observe).toHaveBeenCalledTimes(1);

    const controller = controllers.get(firstFrame)!;
    const failWith = (text: string) => {
      controller.adopt({
        ...controller.descriptor,
        source: { ...controller.descriptor.source, text },
      });
    };

    // First throw: one remount, which swaps the observed frame.
    failWith("```probe\nfirst failure\n```");
    expect(mountCount).toBe(2);
    const remountedFrame = observer.observe.mock.calls[1][0];
    expect(remountedFrame).not.toBe(firstFrame);

    // Second throw: `toError` releases the remounted frame too.
    failWith("```probe\nsecond failure\n```");
    expect(MockResizeObserver.instances).toHaveLength(1);
    expect(observer.unobserve.mock.calls.map(([el]) => el)).toEqual([
      firstFrame,
      remountedFrame,
    ]);
    expect(observer.disconnect).toHaveBeenCalledTimes(1);
  });

  it("unobserves, cancels the pending frame and disconnects with the last widget", () => {
    const view = makeView(fencedBlocks(2));
    installResizeObserver();
    const frames = mockFrames();
    const entries = mountWidgets(view, 2);
    const observer = MockResizeObserver.instances[0];

    observer.trigger();
    expect(frames.pending).toHaveLength(1);
    const pendingHandle = frames.handles[0];

    for (const { widget, el } of entries) widget.destroy(el);

    expect(observer.unobserve.mock.calls.map(([el]) => el)).toEqual(
      entries.map((entry) => entry.el),
    );
    expect(observer.disconnect).toHaveBeenCalledTimes(1);
    expect(frames.cancelled).toEqual([pendingHandle]);
  });

  it("keeps one independent observer per EditorView", () => {
    const first = makeView(fencedBlocks(1));
    const second = makeView(fencedBlocks(1));
    installResizeObserver();
    const frames = mockFrames();
    const firstMeasure = vi
      .spyOn(first, "requestMeasure")
      .mockImplementation(() => {});
    const secondMeasure = vi
      .spyOn(second, "requestMeasure")
      .mockImplementation(() => {});
    mountWidgets(first, 1);
    mountWidgets(second, 1);

    expect(MockResizeObserver.instances).toHaveLength(2);
    const [firstObserver, secondObserver] = MockResizeObserver.instances;
    expect(firstObserver).not.toBe(secondObserver);

    firstObserver.trigger();
    frames.flush();
    expect(firstMeasure).toHaveBeenCalledTimes(1);
    expect(secondMeasure).not.toHaveBeenCalled();

    secondObserver.trigger();
    frames.flush();
    expect(secondMeasure).toHaveBeenCalledTimes(1);
  });
});
