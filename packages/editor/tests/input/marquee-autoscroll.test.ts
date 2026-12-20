/**
 * ADR-0142 — marquee edge auto-scroll and scroll-space / document-position
 * anchoring across CodeMirror's virtualized viewport. Mounted EditorView tests
 * through the real `createEditorExtensions` stack.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import {
  MARQUEE_ACTIVE_CLASS,
  MARQUEE_BOX_CLASS,
} from "../../src/input/marquee-theme";
import {
  MARQUEE_AUTOSCROLL_EDGE,
  marqueeAutoScrollVelocity,
} from "../../src/input/marquee-autoscroll";
import {
  WIDGET_SELECTION_CLASS,
  WIDGET_SELECTION_LEGACY_CLASS,
  WIDGET_SELECTION_OVERLAY_CLASS,
} from "../../src/input/widget-selection-overlay";
import type { FrontmatterModel, ParseFrontmatterFn } from "../../src/types";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { focusPreview } from "../_helpers/keymap-harness";

const ASSETS: Record<string, string> = {
  "photo.png": "asset:///vault/photo.png",
};

function resolveAsset(target: string): string | null {
  return ASSETS[target] ?? null;
}

const stubParser: ParseFrontmatterFn = (
  text: string,
): FrontmatterModel | null => {
  if (!text.startsWith("---\n") || !text.endsWith("\n")) return null;
  const lines = text.split("\n");
  const closeIdx = lines.findIndex(
    (line, i) => i > 0 && (line.trim() === "---" || line.trim() === "..."),
  );
  if (closeIdx < 0) return null;
  const entries: FrontmatterModel["entries"] = [];
  for (let i = 1; i < closeIdx; i++) {
    const match = lines[i].match(/^([a-zA-Z_][\w-]*)(\s*):(.*)$/);
    if (!match) continue;
    const lineStart = lines.slice(0, i).join("\n").length + 1;
    entries.push({
      key: match[1],
      value: { type: "text", value: match[3].trim() },
      keySpan: { start: lineStart, end: lineStart + match[1].length },
      valueSpan: {
        start: lineStart + match[1].length + 1,
        end: lineStart + lines[i].length,
      },
    });
  }
  return {
    entries,
    diagnostics: [],
    blockSpan: { start: 0, end: text.length },
  };
};

function config(overrides: Record<string, unknown> = {}) {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    resolveAsset,
    getDrawingSvg: async () => "<svg><rect width='10' height='10'/></svg>",
    isMermaidTrusted: () => true,
    ...overrides,
  };
}

const mounted: EditorView[] = [];

function mount(
  doc: string,
  options: {
    selection?: number | { anchor: number; head: number };
    overrides?: Record<string, unknown>;
    extensions?: Extension[];
  } = {},
): EditorView {
  const selection = options.selection ?? doc.length;
  const state = EditorState.create({
    doc,
    selection:
      typeof selection === "number" ? { anchor: selection } : selection,
    extensions: [
      ...createEditorExtensions(config(options.overrides)),
      ...(options.extensions ?? []),
    ],
  });
  ensureCompleteParse(state);
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  focusPreview(view);
  view.posAndSideAtCoords = (() => ({
    pos: 0,
    assoc: 1,
    side: 1,
  })) as unknown as EditorView["posAndSideAtCoords"];
  view.posAtCoords = (() => 0) as unknown as EditorView["posAtCoords"];
  mounted.push(view);
  return view;
}

function disposeView(view: EditorView): void {
  const index = mounted.indexOf(view);
  if (index >= 0) mounted.splice(index, 1);
  const parent = view.dom.parentElement;
  view.destroy();
  parent?.remove();
}

afterEach(() => {
  for (const view of mounted.splice(0)) {
    const parent = view.dom.parentElement;
    view.destroy();
    parent?.remove();
  }
});

interface RectSpec {
  left: number;
  top: number;
  width: number;
  height: number;
}

function makeRect(spec: RectSpec): DOMRect {
  return {
    left: spec.left,
    top: spec.top,
    width: spec.width,
    height: spec.height,
    right: spec.left + spec.width,
    bottom: spec.top + spec.height,
    x: spec.left,
    y: spec.top,
    toJSON: () => spec,
  } as DOMRect;
}

function setElementRect(el: Element, spec: RectSpec): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => makeRect(spec),
  });
}

const rangeSpecs = new WeakMap<Element, () => RectSpec>();
let originalRangeRect: typeof Range.prototype.getBoundingClientRect | null = null;

beforeAll(() => {
  originalRangeRect = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = function () {
    const node = this.startContainer;
    const el =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
    const provider = el ? rangeSpecs.get(el) : undefined;
    const spec = provider ? provider() : undefined;
    return makeRect(spec ?? { left: 0, top: 0, width: 0, height: 0 });
  };
});

afterAll(() => {
  if (originalRangeRect) {
    Range.prototype.getBoundingClientRect = originalRangeRect;
  }
});

const CONTENT_LEFT = 100;
const CONTENT_WIDTH = 600;
const SCROLLER_TOP = 50;
const SCROLLER_HEIGHT = 300;
const SCROLLER_BOTTOM = SCROLLER_TOP + SCROLLER_HEIGHT;
const SCROLLER_WIDTH = 800;
const FIRST_TOP = 100;
const ROW_HEIGHT = 30;

function bodyElements(view: EditorView): HTMLElement[] {
  return Array.from(
    view.contentDOM.querySelectorAll<HTMLElement>(
      ".cm-line, .cm-block-frame",
    ),
  ).filter((el) => {
    if (el.classList.contains("cm-block-frame")) {
      return !el.parentElement?.closest(".cm-block-frame");
    }
    return !el.closest(".cm-block-frame");
  });
}

interface LaidOutBlock {
  el: HTMLElement;
  spec: RectSpec;
  text: string;
}

/**
 * Content-space layout that shifts element client rects with the scroller's
 * scroll offset, mimicking real browser scrolling in jsdom.
 */
function scrollableLayout(view: EditorView): LaidOutBlock[] {
  const scroller: RectSpec = {
    left: 0,
    top: SCROLLER_TOP,
    width: SCROLLER_WIDTH,
    height: SCROLLER_HEIGHT,
  };
  const content: RectSpec = {
    left: CONTENT_LEFT,
    top: FIRST_TOP,
    width: CONTENT_WIDTH,
    height: 20_000,
  };
  setElementRect(view.scrollDOM, scroller);
  setElementRect(view.contentDOM, content);

  const laid: LaidOutBlock[] = [];
  let top = FIRST_TOP;
  const elements = bodyElements(view);
  for (const el of elements) {
    const spec: RectSpec = {
      left: CONTENT_LEFT,
      top,
      width: CONTENT_WIDTH,
      height: ROW_HEIGHT,
    };
    const toClient = (): RectSpec => {
      const scrollLeft = view.scrollDOM.scrollLeft || 0;
      const scrollTop = view.scrollDOM.scrollTop || 0;
      return {
        ...spec,
        left: spec.left - scrollLeft,
        top: spec.top - scrollTop,
      };
    };
    Object.defineProperty(el, "getBoundingClientRect", {
      configurable: true,
      value: () => makeRect(toClient()),
    });
    const text = el.textContent ?? "";
    if (el.classList.contains("cm-line")) {
      rangeSpecs.set(el, () => {
        const client = toClient();
        return {
          left: client.left,
          top: client.top,
          width: Math.min(client.width, text.length * 8),
          height: client.height,
        };
      });
    }
    laid.push({ el, spec, text });
    top += ROW_HEIGHT;
  }
  return laid;
}

function blockFor(
  laid: LaidOutBlock[],
  predicate: (block: LaidOutBlock) => boolean,
  label: string,
): LaidOutBlock {
  const block = laid.find(predicate);
  if (!block) throw new Error(`missing block: ${label}`);
  return block;
}

function frameFor(view: EditorView, selector: string): HTMLElement {
  const frame = view.dom
    .querySelector(selector)
    ?.closest<HTMLElement>(".cm-block-frame");
  if (!frame) throw new Error(`missing widget frame for ${selector}`);
  return frame;
}

function spanOf(doc: string, needle: string): { from: number; to: number } {
  const from = doc.indexOf(needle);
  if (from < 0) throw new Error(`missing ${needle}`);
  return { from, to: from + needle.length };
}

function isSelected(el: Element | null): boolean {
  return (
    !!el &&
    el.classList.contains(WIDGET_SELECTION_CLASS) &&
    el.classList.contains(WIDGET_SELECTION_OVERLAY_CLASS) &&
    el.classList.contains(WIDGET_SELECTION_LEGACY_CLASS) &&
    el.getAttribute("data-widget-selected") === "true"
  );
}

function pointerHarness(view: EditorView) {
  const dispatch = (
    target: EventTarget,
    type: "mousedown" | "mousemove" | "mouseup",
    x: number,
    y: number,
  ) => {
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === "mouseup" ? 0 : 1,
        detail: 1,
        clientX: x,
        clientY: y,
      }),
    );
  };
  return {
    down(target: EventTarget, x: number, y: number) {
      dispatch(target, "mousedown", x, y);
    },
    move(x: number, y: number, target: EventTarget = view.scrollDOM) {
      dispatch(target, "mousemove", x, y);
    },
    up(x: number, y: number, target: EventTarget = view.scrollDOM) {
      dispatch(target, "mouseup", x, y);
    },
  };
}

function selectionOf(view: EditorView): { from: number; to: number } {
  const main = view.state.selection.main;
  return { from: main.from, to: main.to };
}

interface FrameHarness {
  runFrame(time?: number): number;
  runFrames(count: number): number;
  pending(): number;
  restore(): void;
}

const frameRestorers: Array<() => void> = [];

function installAnimationFrames(): FrameHarness {
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const savedRaf = Object.getOwnPropertyDescriptor(
    window,
    "requestAnimationFrame",
  );
  const savedCaf = Object.getOwnPropertyDescriptor(
    window,
    "cancelAnimationFrame",
  );
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: (cb: FrameRequestCallback) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    },
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    writable: true,
    value: (id: number) => {
      frames.delete(id);
    },
  });
  const restore = () => {
    if (savedRaf) {
      Object.defineProperty(window, "requestAnimationFrame", savedRaf);
    } else {
      delete (window as unknown as { requestAnimationFrame?: unknown })
        .requestAnimationFrame;
    }
    if (savedCaf) {
      Object.defineProperty(window, "cancelAnimationFrame", savedCaf);
    } else {
      delete (window as unknown as { cancelAnimationFrame?: unknown })
        .cancelAnimationFrame;
    }
  };
  frameRestorers.push(restore);
  return {
    runFrame(time = 0) {
      const batch = Array.from(frames.values());
      frames.clear();
      for (const cb of batch) cb(time);
      return batch.length;
    },
    runFrames(count: number) {
      let ran = 0;
      for (let i = 0; i < count; i++) ran += this.runFrame(i * 16);
      return ran;
    },
    pending: () => frames.size,
    restore,
  };
}

afterEach(() => {
  for (const restore of frameRestorers.splice(0)) restore();
});

function longDoc(count = 20): string {
  return Array.from(
    { length: count },
    (_, i) => `line ${String(i).padStart(2, "0")} body text`,
  ).join("\n");
}

describe("marquee edge auto-scroll", () => {
  it("scales velocity smoothly with proximity to the top/bottom edge", () => {
    const top = 50;
    const bottom = 350;
    expect(marqueeAutoScrollVelocity(top + 80, top, bottom)).toBe(0);
    expect(
      marqueeAutoScrollVelocity(bottom - MARQUEE_AUTOSCROLL_EDGE, top, bottom),
    ).toBe(0);
    const near = marqueeAutoScrollVelocity(bottom - 30, top, bottom);
    const closer = marqueeAutoScrollVelocity(bottom - 10, top, bottom);
    const edge = marqueeAutoScrollVelocity(bottom, top, bottom);
    expect(near).toBeGreaterThan(0);
    expect(closer).toBeGreaterThan(near);
    expect(edge).toBeGreaterThan(closer);
    expect(marqueeAutoScrollVelocity(top + 80, top, bottom)).toBe(0);

    const topNear = marqueeAutoScrollVelocity(top + 30, top, bottom);
    const topCloser = marqueeAutoScrollVelocity(top + 10, top, bottom);
    const topEdge = marqueeAutoScrollVelocity(top, top, bottom);
    expect(topNear).toBeLessThan(0);
    expect(topCloser).toBeLessThan(topNear);
    expect(topEdge).toBeLessThan(topCloser);
  });

  it("auto-scrolls down near the bottom edge and updates box + selection", () => {
    const doc = longDoc(20);
    const view = mount(doc);
    const laid = scrollableLayout(view);
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const first = blockFor(laid, (b) => b.text.includes("line 00"), "line 00");

    pointer.down(first.el, 450, first.spec.top + ROW_HEIGHT / 2);
    pointer.move(450, SCROLLER_BOTTOM - 15);

    const box = view.dom.querySelector<HTMLElement>(`.${MARQUEE_BOX_CLASS}`);
    expect(box).not.toBeNull();
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(frames.pending()).toBe(1);
    const initialHeight = parseFloat(box!.style.height);
    const initialTop = parseFloat(box!.style.top);
    const initialTo = selectionOf(view).to;

    frames.runFrames(12);

    expect(view.scrollDOM.scrollTop).toBeGreaterThan(0);
    expect(frames.pending()).toBe(1);
    expect(parseFloat(box!.style.top)).toBeCloseTo(initialTop, 5);
    expect(parseFloat(box!.style.height)).toBeGreaterThan(initialHeight);
    const after = selectionOf(view);
    expect(after.to).toBeGreaterThan(initialTo);
    expect(after.from).toBe(0);

    pointer.up(450, SCROLLER_BOTTOM - 15);
    expect(frames.pending()).toBe(0);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
  });

  it("auto-scrolls up near the top edge", () => {
    const doc = longDoc(20);
    const view = mount(doc);
    scrollableLayout(view);
    view.scrollDOM.scrollTop = 120;
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);

    pointer.down(view.contentDOM, 450, 200);
    pointer.move(450, SCROLLER_TOP + 10);

    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(frames.pending()).toBe(1);
    const initialFrom = selectionOf(view).from;
    const box = view.dom.querySelector<HTMLElement>(`.${MARQUEE_BOX_CLASS}`)!;
    const initialBottom =
      parseFloat(box.style.top) + parseFloat(box.style.height);

    frames.runFrames(8);

    expect(view.scrollDOM.scrollTop).toBeLessThan(120);
    expect(frames.pending()).toBe(1);
    const after = selectionOf(view);
    expect(after.from).toBeLessThan(initialFrom);
    expect(
      parseFloat(box.style.top) + parseFloat(box.style.height),
    ).toBeCloseTo(initialBottom, 5);

    pointer.up(450, SCROLLER_TOP + 10);
    expect(frames.pending()).toBe(0);
  });

  it("does not auto-scroll outside the edge zone and stops when leaving it", () => {
    const doc = longDoc(20);
    const view = mount(doc);
    const laid = scrollableLayout(view);
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const first = blockFor(laid, (b) => b.text.includes("line 00"), "line 00");

    pointer.down(first.el, 450, first.spec.top + ROW_HEIGHT / 2);
    // Center of the scroller: more than 40 px from both edges.
    pointer.move(450, 200);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(frames.pending()).toBe(0);

    pointer.move(450, SCROLLER_BOTTOM - 8);
    expect(frames.pending()).toBe(1);
    frames.runFrame();
    expect(view.scrollDOM.scrollTop).toBeGreaterThan(0);
    const scrollAtStop = view.scrollDOM.scrollTop;

    pointer.move(450, 200);
    expect(frames.pending()).toBe(0);
    expect(frames.runFrame()).toBe(0);
    expect(view.scrollDOM.scrollTop).toBe(scrollAtStop);

    pointer.up(450, 200);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
  });

  it("stops immediately on pointerup, pointercancel, blur, Escape, and destroy", () => {
    const cases: Array<{
      name: string;
      stop: (view: EditorView) => void;
      destroysView?: boolean;
    }> = [
      {
        name: "pointerup",
        stop: () => {
          window.dispatchEvent(new Event("pointerup"));
        },
      },
      {
        name: "pointercancel",
        stop: () => {
          window.dispatchEvent(new Event("pointercancel"));
        },
      },
      {
        name: "window blur",
        stop: () => {
          window.dispatchEvent(new Event("blur"));
        },
      },
      {
        name: "Escape",
        stop: () => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Escape",
              bubbles: true,
              cancelable: true,
            }),
          );
        },
      },
      {
        name: "view.destroy()",
        stop: (view) => {
          disposeView(view);
        },
        destroysView: true,
      },
    ];

    for (const testCase of cases) {
      const doc = longDoc(20);
      const view = mount(doc);
      const laid = scrollableLayout(view);
      const frames = installAnimationFrames();
      const pointer = pointerHarness(view);
      const first = blockFor(
        laid,
        (b) => b.text.includes("line 00"),
        "line 00",
      );

      pointer.down(first.el, 450, first.spec.top + ROW_HEIGHT / 2);
      pointer.move(450, SCROLLER_BOTTOM - 10);
      expect(frames.pending(), `${testCase.name}: loop armed`).toBe(1);

      testCase.stop(view);

      expect(frames.pending(), `${testCase.name}: rAF cancelled`).toBe(0);
      expect(
        view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS),
        `${testCase.name}: active class cleared`,
      ).toBe(false);
      expect(
        view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`),
        `${testCase.name}: box removed`,
      ).toBeNull();
      const scrollTop = view.scrollDOM.scrollTop;
      expect(frames.runFrame(), `${testCase.name}: no frame queued`).toBe(0);
      expect(view.scrollDOM.scrollTop).toBe(scrollTop);
      frames.restore();
      if (!testCase.destroysView) disposeView(view);
    }
  });
});

describe("scroll-space and document-position anchoring", () => {
  it("retains virtualized off-screen blocks in the selection range across scroll offsets", () => {
    const doc = longDoc(20);
    const view = mount(doc);
    const laid = scrollableLayout(view);
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const line0 = blockFor(laid, (b) => b.text.includes("line 00"), "line 00");
    const line1 = blockFor(laid, (b) => b.text.includes("line 01"), "line 01");
    const line2 = blockFor(laid, (b) => b.text.includes("line 02"), "line 02");

    pointer.down(line0.el, 450, line0.spec.top + ROW_HEIGHT / 2);
    pointer.move(450, SCROLLER_BOTTOM - 12);
    const initialTo = selectionOf(view).to;
    expect(initialTo).toBeGreaterThan(spanOf(doc, "line 02 body text").to);

    // Simulate CodeMirror unmounting lines that scrolled above the viewport.
    line0.el.remove();
    line1.el.remove();
    line2.el.remove();

    frames.runFrames(12);

    expect(view.scrollDOM.scrollTop).toBeGreaterThan(0);
    const selected = selectionOf(view);
    expect(selected.from).toBe(0);
    expect(selected.to).toBeGreaterThan(initialTo);
    const slice = doc.slice(selected.from, selected.to);
    expect(slice).toContain("line 00 body text");
    expect(slice).toContain("line 01 body text");
    expect(slice).toContain("line 02 body text");
    expect(slice).toContain("line 05 body text");

    pointer.up(450, SCROLLER_BOTTOM - 12);
    expect(frames.pending()).toBe(0);
  });

  it("upward auto-scroll keeps off-screen lower blocks selected", () => {
    const doc = longDoc(20);
    const view = mount(doc);
    const laid = scrollableLayout(view);
    view.scrollDOM.scrollTop = 300;
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const last = blockFor(laid, (b) => b.text.includes("line 19"), "line 19");
    const lastSpan = spanOf(doc, "line 19 body text");

    // Drag starts below the last line (empty canvas) and moves upward.
    pointer.down(
      view.contentDOM,
      450,
      last.spec.top - view.scrollDOM.scrollTop + ROW_HEIGHT + 40,
    );
    pointer.move(450, SCROLLER_TOP + 10);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(frames.pending()).toBe(1);
    const initialFrom = selectionOf(view).from;

    // Virtualize the bottom lines while auto-scrolling upward.
    last.el.remove();

    frames.runFrames(6);
    expect(view.scrollDOM.scrollTop).toBeLessThan(300);
    const selected = selectionOf(view);
    expect(selected.to).toBe(lastSpan.to);
    expect(selected.from).toBeLessThan(initialFrom);
    pointer.up(450, SCROLLER_TOP + 10);
  });

  it("excludes Frontmatter and keeps atomic callout/fence expansion when scrolling", () => {
    const doc = [
      "---",
      "title: Hello",
      "---",
      "",
      "intro body",
      "",
      "> [!note]",
      "> callout one",
      "> callout two",
      "",
      "between text",
      "",
      "```js",
      "const a = 1;",
      "const b = 2;",
      "```",
      "",
      "tail body",
    ].join("\n");
    const view = mount(doc, { overrides: { parseFrontmatter: stubParser } });
    const laid = scrollableLayout(view);
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const frontmatter = frameFor(view, ".cm-frontmatter-properties");
    const frontTo = Number(frontmatter.dataset.widgetTo);
    const calloutSpan = spanOf(
      doc,
      "> [!note]\n> callout one\n> callout two",
    );
    const fenceSpan = spanOf(doc, "```js\nconst a = 1;\nconst b = 2;\n```");
    const calloutLine = blockFor(
      laid,
      (b) => b.text.includes("callout two"),
      "callout line",
    );

    pointer.down(view.scrollDOM, 20, SCROLLER_TOP + 10);
    pointer.move(450, calloutLine.spec.top + ROW_HEIGHT / 2);

    const partial = selectionOf(view);
    expect(partial.from).toBeGreaterThanOrEqual(frontTo);
    expect(partial.to).toBe(calloutSpan.to);
    expect(partial.to - partial.from).toBeGreaterThanOrEqual(
      calloutSpan.to - calloutSpan.from,
    );
    expect(doc.slice(partial.from, partial.to)).not.toContain("title: Hello");
    expect(doc.slice(partial.from, partial.to)).toContain("intro body");
    expect(doc.slice(partial.from, partial.to)).toContain(
      "> [!note]\n> callout one\n> callout two",
    );
    pointer.up(450, calloutLine.spec.top + ROW_HEIGHT / 2);

    // Anchor directly on the callout so the persisted anchor is its expanded
    // atomic span; then scroll it off-screen and advance to the fence.
    pointer.down(calloutLine.el, 450, calloutLine.spec.top + ROW_HEIGHT / 2);
    pointer.move(450, SCROLLER_BOTTOM - 14);
    expect(frames.pending()).toBe(1);
    expect(selectionOf(view).from).toBe(calloutSpan.from);
    frames.runFrames(4);
    for (const line of Array.from(
      view.contentDOM.querySelectorAll<HTMLElement>(".cm-line"),
    )) {
      if (line.textContent?.includes("callout")) line.remove();
    }
    for (let i = 0; i < 20 && selectionOf(view).to < fenceSpan.to; i++) {
      frames.runFrame((i + 5) * 16);
    }
    const withFence = selectionOf(view);
    expect(withFence.from).toBe(calloutSpan.from);
    expect(withFence.to).toBeGreaterThanOrEqual(fenceSpan.to);
    expect(doc.slice(withFence.from, withFence.to)).toContain(
      "```js\nconst a = 1;\nconst b = 2;\n```",
    );
    expect(doc.slice(withFence.from, withFence.to)).toContain(
      "> [!note]\n> callout one\n> callout two",
    );
    expect(doc.slice(withFence.from, withFence.to)).not.toContain(
      "title: Hello",
    );
    pointer.up(450, SCROLLER_BOTTOM - 14);
  });

  it("keeps widgets selected off-screen and highlights them when back in view", () => {
    const doc = [
      "intro line",
      "",
      "$$",
      "x^2",
      "$$",
      "",
      "middle line one",
      "middle line two",
      "middle line three",
      "tail line",
    ].join("\n");
    const view = mount(doc);
    const laid = scrollableLayout(view);
    const frames = installAnimationFrames();
    const pointer = pointerHarness(view);
    const intro = blockFor(
      laid,
      (b) => b.text.includes("intro line"),
      "intro line",
    );
    const mathFrame = frameFor(view, ".cm-math-block");
    const mathSpan = spanOf(doc, "$$\nx^2\n$$");

    pointer.down(intro.el, 450, intro.spec.top + ROW_HEIGHT / 2);
    pointer.move(450, SCROLLER_BOTTOM - 12);
    frames.runFrames(10);
    expect(frames.pending()).toBe(1);

    const selected = selectionOf(view);
    expect(selected.from).toBe(0);
    expect(selected.from).toBeLessThanOrEqual(mathSpan.from);
    expect(selected.to).toBeGreaterThanOrEqual(mathSpan.to);
    expect(isSelected(mathFrame)).toBe(true);

    // Scrolling away leaves the widget covered by the anchored range.
    view.scrollDOM.scrollTop = 500;
    view.scrollDOM.dispatchEvent(new Event("scroll"));
    expect(selectionOf(view).to).toBeGreaterThanOrEqual(mathSpan.to);
    expect(isSelected(mathFrame)).toBe(true);

    // Scrolling back into view keeps the highlight on the selected widget.
    view.scrollDOM.scrollTop = 0;
    view.scrollDOM.dispatchEvent(new Event("scroll"));
    expect(isSelected(mathFrame)).toBe(true);
    expect(view.state.selection.main.from).toBeLessThanOrEqual(mathSpan.from);
    expect(view.state.selection.main.to).toBeGreaterThanOrEqual(mathSpan.to);

    pointer.up(450, SCROLLER_BOTTOM - 12);
    expect(frames.pending()).toBe(0);
  });
});
