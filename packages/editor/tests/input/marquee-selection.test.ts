/**
 * ADR-0142 — empty-space and non-interactive-widget marquee selection.
 * Mounted EditorView tests through the real `createEditorExtensions` stack.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EditorState, StateEffect, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { renderModeFacet } from "../../src/preview/render-mode";
import { pointerHoldField } from "../../src/preview/pointer-hold";
import {
  MARQUEE_ACTIVE_CLASS,
  MARQUEE_BOX_CLASS,
} from "../../src/input/marquee-theme";
import { isSelected } from "../_helpers/widget-selection";
import type { FrontmatterModel, ParseFrontmatterFn } from "../../src/types";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { dispatchKeyEvent, focusPreview } from "../_helpers/keymap-harness";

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

const textRects = new WeakMap<Element, RectSpec>();
let originalRangeRect: typeof Range.prototype.getBoundingClientRect | null = null;

beforeAll(() => {
  originalRangeRect = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = function () {
    const node = this.startContainer;
    const el =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
    const spec = el ? textRects.get(el) : undefined;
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
const SCROLLER_WIDTH = 800;
const FIRST_TOP = 100;
const ROW_HEIGHT = 30;

interface LayoutOptions {
  scroller?: Partial<RectSpec>;
  content?: Partial<RectSpec>;
  firstTop?: number;
  rowHeight?: number;
  widthFor?: (el: HTMLElement, index: number) => number | undefined;
  heightFor?: (el: HTMLElement, index: number) => number | undefined;
  leftFor?: (el: HTMLElement, index: number) => number | undefined;
}

interface LaidOutBlock {
  el: HTMLElement;
  spec: RectSpec;
  text: string;
}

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

function layout(
  view: EditorView,
  options: LayoutOptions = {},
): LaidOutBlock[] {
  const scroller: RectSpec = {
    left: 0,
    top: 50,
    width: SCROLLER_WIDTH,
    height: 800,
    ...options.scroller,
  };
  const content: RectSpec = {
    left: CONTENT_LEFT,
    top: FIRST_TOP,
    width: CONTENT_WIDTH,
    height: 800,
    ...options.content,
  };
  setElementRect(view.scrollDOM, scroller);
  setElementRect(view.contentDOM, content);

  const laidOut: LaidOutBlock[] = [];
  let top = options.firstTop ?? FIRST_TOP;
  const elements = bodyElements(view);
  elements.forEach((el, index) => {
    const height =
      options.heightFor?.(el, index) ??
      options.rowHeight ??
      ROW_HEIGHT;
    const left = options.leftFor?.(el, index) ?? content.left;
    const width =
      options.widthFor?.(el, index) ?? content.width;
    const spec: RectSpec = { left, top, width, height };
    setElementRect(el, spec);
    const text = el.textContent ?? "";
    if (el.classList.contains("cm-line")) {
      const textRect: RectSpec = {
        left,
        top,
        width: Math.min(width, text.length * 8),
        height,
      };
      textRects.set(el, textRect);
    }
    laidOut.push({ el, spec, text });
    top += height;
  });
  return laidOut;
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

function lineFor(view: EditorView, needle: string): HTMLElement {
  const line = Array.from(
    view.dom.querySelectorAll<HTMLElement>(".cm-line"),
  ).find((candidate) => candidate.textContent?.includes(needle));
  if (!line) throw new Error(`missing line containing ${needle}`);
  return line;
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

interface PointerHarness {
  down(target: EventTarget, x: number, y: number): void;
  move(x: number, y: number, target?: EventTarget): void;
  up(x: number, y: number, target?: EventTarget): void;
  drag(
    target: EventTarget,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): void;
}

function pointerHarness(view: EditorView): PointerHarness {
  let downTarget: EventTarget = view.scrollDOM;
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
  const liveTarget = (target?: EventTarget): EventTarget => {
    const candidate = target ?? downTarget;
    if (candidate instanceof Node && !candidate.isConnected) {
      return view.scrollDOM;
    }
    return candidate;
  };
  return {
    down(target, x, y) {
      downTarget = target;
      dispatch(target, "mousedown", x, y);
    },
    move(x, y, target) {
      dispatch(liveTarget(target), "mousemove", x, y);
    },
    up(x, y, target) {
      dispatch(liveTarget(target), "mouseup", x, y);
    },
    drag(target, fromX, fromY, toX, toY) {
      this.down(target, fromX, fromY);
      this.move(toX, toY);
      this.up(toX, toY);
    },
  };
}

function selectionOf(view: EditorView): { from: number; to: number } {
  const main = view.state.selection.main;
  return { from: main.from, to: main.to };
}

function cloneClipboardEvent(type: "copy" | "cut") {
  const data: Record<string, string> = {};
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      clearData: () => {
        for (const key of Object.keys(data)) delete data[key];
      },
      setData: (format: string, text: string) => {
        data[format] = text;
      },
    },
  });
  return { event, data };
}

describe("marquee trigger zones", () => {
  it("starts from the outer scroller margin and selects once it enters the column", () => {
    const doc = "first line\nsecond line\nthird line";
    const view = mount(doc);
    const laid = layout(view);
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    const midY = second.spec.top + second.spec.height / 2;
    const pointer = pointerHarness(view);

    pointer.down(view.scrollDOM, 20, midY);
    pointer.move(130, midY);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).not.toBeNull();
    const secondLine = lineFor(view, "second line");
    const expected = view.state.doc.lineAt(view.posAtDOM(secondLine, 0));
    expect(selectionOf(view)).toEqual({ from: expected.from, to: expected.to });
    pointer.up(130, midY);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
  });

  it("selects nothing while the drag stays strictly inside the outer margin", () => {
    const doc = "first line\nsecond line\nthird line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first"), "first");
    const last = blockFor(laid, (b) => b.text.includes("third"), "third");
    const pointer = pointerHarness(view);

    pointer.down(view.scrollDOM, 20, first.spec.top + 10);
    pointer.move(30, last.spec.top + 10);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(view.state.selection.main.empty).toBe(true);
    pointer.up(30, last.spec.top + 10);
    expect(view.state.selection.main.empty).toBe(true);
  });

  it("starts below the last line and drags upward into the body", () => {
    const doc = "first line\nsecond line\nthird line";
    const view = mount(doc);
    const laid = layout(view);
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    const last = blockFor(laid, (b) => b.text.includes("third"), "third");
    const pointer = pointerHarness(view);

    pointer.down(view.contentDOM, 250, last.spec.top + last.spec.height + 60);
    pointer.move(250, second.spec.top + 5);
    const secondLine = lineFor(view, "second line");
    const thirdLine = lineFor(view, "third line");
    const start = view.state.doc.lineAt(view.posAtDOM(secondLine, 0));
    const end = view.state.doc.lineAt(view.posAtDOM(thirdLine, 0));
    expect(selectionOf(view)).toEqual({ from: start.from, to: end.to });
    pointer.up(250, second.spec.top + 5);
  });

  it("starts in empty horizontal space beside a narrower widget", () => {
    const doc = "lead paragraph\n\n![[photo.png]]\n\ntail paragraph";
    const view = mount(doc);
    const mediaFrame = frameFor(view, ".cm-embed-media");
    const laid = layout(view, {
      widthFor: (el) => (el === mediaFrame ? 80 : undefined),
    });
    const media = blockFor(laid, (b) => b.el === mediaFrame, "media frame");
    const mediaSpan = spanOf(doc, "![[photo.png]]");
    const pointer = pointerHarness(view);

    pointer.down(view.contentDOM, 320, media.spec.top + media.spec.height / 2);
    pointer.move(335, media.spec.top + media.spec.height / 2);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(selectionOf(view)).toEqual(mediaSpan);
    pointer.up(335, media.spec.top + media.spec.height / 2);
  });

  it("starts past the end of a short text line", () => {
    const doc = "short\nnext line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("short"), "short");
    const pointer = pointerHarness(view);

    const y = first.spec.top + first.spec.height / 2;
    pointer.down(first.el, 500, y);
    pointer.move(520, y);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    const firstLine = lineFor(view, "short");
    const lineInfo = view.state.doc.lineAt(view.posAtDOM(firstLine, 0));
    expect(selectionOf(view)).toEqual({
      from: lineInfo.from,
      to: lineInfo.to,
    });
    pointer.up(520, y);
  });

  it.each([
    {
      name: "embed image",
      doc: "before\n\n![[photo.png]]\n\nafter",
      selector: ".cm-embed-media",
      span: "![[photo.png]]",
    },
    {
      name: "Mermaid diagram",
      doc: "before\n\n```mermaid\ngraph TD\nA-->B\n```\n\nafter",
      selector: ".cm-mermaid-container",
      span: "```mermaid\ngraph TD\nA-->B\n```",
    },
    {
      name: "math block",
      doc: "before\n\n$$\nx^2\n$$\n\nafter",
      selector: ".cm-math-block",
      span: "$$\nx^2\n$$",
    },
    {
      name: "drawing preview",
      doc: "before\n\n![[sketch.excalidraw]]\n\nafter",
      selector: ".cm-embed-drawing",
      span: "![[sketch.excalidraw]]",
    },
    {
      name: "HTML card",
      doc: "before\n\n<div class=\"card\">html card</div>\n\nafter",
      selector: ".cm-live-html-block",
      span: "<div class=\"card\">html card</div>",
    },
  ])("starts directly on a non-interactive widget surface: $name", ({ doc, selector, span }) => {
    const view = mount(doc);
    const surface = view.dom.querySelector<HTMLElement>(selector);
    expect(surface).not.toBeNull();
    const frame = surface!.closest<HTMLElement>(".cm-block-frame");
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, `frame for ${selector}`);
    const pointer = pointerHarness(view);
    const y = block.spec.top + block.spec.height / 2;

    pointer.down(surface!, block.spec.left + 20, y);
    pointer.move(block.spec.left + 40, y + 6);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(selectionOf(view)).toEqual(spanOf(doc, span));
    pointer.up(block.spec.left + 40, y + 6);
  });
});

describe("4 px threshold and interactive passthrough", () => {
  it("does not enter marquee below the threshold and places the caret normally", () => {
    const doc = "short\nnext line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("short"), "short");
    const firstLine = lineFor(view, "short");
    const linePos = view.state.doc.lineAt(view.posAtDOM(firstLine, 0)).from;
    view.posAndSideAtCoords = ((_coords: { x: number; y: number }) => ({
      pos: linePos,
      assoc: 1,
      side: 1,
    })) as EditorView["posAndSideAtCoords"];
    view.posAtCoords = (() => linePos) as EditorView["posAtCoords"];
    const pointer = pointerHarness(view);
    const y = first.spec.top + first.spec.height / 2;

    pointer.down(first.el, 500, y);
    pointer.move(502, y);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    pointer.up(502, y);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(linePos);
  });

  it("keeps a short click on a widget surface selecting the widget normally", () => {
    const doc = "line\n\n![[photo.png]]\n\ntail";
    const view = mount(doc);
    const image = view.dom.querySelector<HTMLImageElement>(
      ".cm-embed-media img",
    );
    expect(image).not.toBeNull();
    const frame = frameFor(view, ".cm-embed-media");
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, "media frame");
    const pointer = pointerHarness(view);

    pointer.down(image!, block.spec.left + 10, block.spec.top + 10);
    pointer.move(block.spec.left + 12, block.spec.top + 10);
    pointer.up(block.spec.left + 12, block.spec.top + 10);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    expect(view.state.selection.main.empty).toBe(true);

    image!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(selectionOf(view)).toEqual(spanOf(doc, "![[photo.png]]"));
    expect(isSelected(frame)).toBe(true);
  });

  it("leaves table cell drags owned by the table widget", () => {
    const doc = [
      "lead",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "tail",
    ].join("\n");
    const view = mount(doc);
    const tableFrame = frameFor(view, ".cm-table-block");
    const cell = tableFrame.querySelector<HTMLElement>("td");
    expect(cell).not.toBeNull();
    const laid = layout(view);
    const block = blockFor(
      laid,
      (b) => b.el === tableFrame,
      "table frame",
    );
    const pointer = pointerHarness(view);
    const before = view.state.selection.main;

    pointer.drag(
      cell!,
      block.spec.left + 10,
      block.spec.top + 10,
      block.spec.left + 80,
      block.spec.top + 30,
    );
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    expect(view.state.selection.main.eq(before)).toBe(true);
  });

  it("leaves embed resize handles, buttons, and links owned by their widgets", () => {
    const mediaDoc = "lead\n\n![[photo.png]]\n\ntail";
    const mediaView = mount(mediaDoc);
    const handle = mediaView.dom.querySelector<HTMLElement>(
      ".cm-embed-resize-handle",
    );
    const button = mediaView.dom.querySelector<HTMLElement>(
      ".cm-embed-media button",
    );
    expect(handle).not.toBeNull();
    expect(button).not.toBeNull();
    const mediaFrame = frameFor(mediaView, ".cm-embed-media");
    const mediaLayout = layout(mediaView);
    const mediaBlock = blockFor(
      mediaLayout,
      (b) => b.el === mediaFrame,
      "media frame",
    );
    const mediaPointer = pointerHarness(mediaView);
    const mediaBefore = mediaView.state.selection.main;
    mediaPointer.drag(
      handle!,
      mediaBlock.spec.left + 5,
      mediaBlock.spec.top + 5,
      mediaBlock.spec.left + 40,
      mediaBlock.spec.top + 25,
    );
    expect(mediaView.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(
      false,
    );
    expect(mediaView.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    expect(mediaView.state.selection.main.eq(mediaBefore)).toBe(true);

    mediaPointer.drag(
      button!,
      mediaBlock.spec.left + 5,
      mediaBlock.spec.top + 5,
      mediaBlock.spec.left + 40,
      mediaBlock.spec.top + 25,
    );
    expect(mediaView.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(
      false,
    );
    expect(mediaView.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();

    const htmlDoc =
      "lead\n\n<div><button>Action</button><a href=\"#\">link</a></div>\n\ntail";
    const htmlView = mount(htmlDoc);
    const htmlSurface = htmlView.dom.querySelector<HTMLElement>(
      ".cm-live-html-block",
    );
    expect(htmlSurface).not.toBeNull();
    const clickable = htmlSurface!.querySelector<HTMLElement>("a, button");
    expect(clickable).not.toBeNull();
    const htmlFrame = htmlSurface!.closest<HTMLElement>(".cm-block-frame")!;
    const htmlLayout = layout(htmlView);
    const htmlBlock = blockFor(
      htmlLayout,
      (b) => b.el === htmlFrame,
      "html frame",
    );
    const htmlPointer = pointerHarness(htmlView);
    htmlPointer.drag(
      clickable!,
      htmlBlock.spec.left + 5,
      htmlBlock.spec.top + 5,
      htmlBlock.spec.left + 60,
      htmlBlock.spec.top + 20,
    );
    expect(htmlView.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(
      false,
    );
    expect(htmlView.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
  });

  it("leaves code block text owned by the code block", () => {
    const doc = "lead\n\n```js\nconst value = 1;\nconst other = 2;\n```\n\ntail";
    const view = mount(doc);
    const codeLine = lineFor(view, "const value");
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === codeLine, "code line");
    const pointer = pointerHarness(view);

    pointer.down(codeLine, block.spec.left + 5, block.spec.top + 8);
    pointer.move(block.spec.left + 60, block.spec.top + 8);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    pointer.up(block.spec.left + 60, block.spec.top + 8);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
  });

  it.each([
    { name: "DQL", fence: "```dql\nTABLE file\n```", selector: ".cm-dql-result" },
    {
      name: "tasks",
      fence: "```tasks\nnot done\n```",
      selector: ".cm-task-result",
    },
  ])("leaves $name query widget internals owned by the widget", ({ fence, selector }) => {
    const doc = `lead\n\n${fence}\n\ntail`;
    const view = mount(doc);
    const root = view.dom.querySelector<HTMLElement>(selector);
    expect(root).not.toBeNull();
    const frame = root!.closest<HTMLElement>(".cm-block-frame")!;
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, `${selector} frame`);
    const pointer = pointerHarness(view);
    const before = view.state.selection.main;
    pointer.drag(
      root!,
      block.spec.left + 5,
      block.spec.top + 5,
      block.spec.left + 60,
      block.spec.top + 30,
    );
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    expect(view.state.selection.main.eq(before)).toBe(true);
  });

  it("suppresses native ghost-image dragstart on non-interactive widget surfaces", () => {
    const doc = "before\n\n![[photo.png]]\n\nafter";
    const view = mount(doc);
    const image = view.dom.querySelector<HTMLImageElement>(
      ".cm-embed-media img",
    );
    expect(image).not.toBeNull();
    const frame = frameFor(view, ".cm-embed-media");
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, "media frame");
    const pointer = pointerHarness(view);

    pointer.down(image!, block.spec.left + 10, block.spec.top + 10);
    const dragstart = new Event("dragstart", { bubbles: true, cancelable: true });
    image!.dispatchEvent(dragstart);
    expect(dragstart.defaultPrevented).toBe(true);
    pointer.up(block.spec.left + 10, block.spec.top + 10);
  });
});

describe("sub-threshold click placement", () => {
  it("never replays a synthetic mousedown inside mouseup", () => {
    const doc = "short\nnext line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("short"), "short");
    const pointer = pointerHarness(view);
    const mousedowns: MouseEvent[] = [];
    view.dom.addEventListener(
      "mousedown",
      (event) => mousedowns.push(event as MouseEvent),
      true,
    );
    const y = first.spec.top + first.spec.height / 2;

    pointer.down(first.el, 500, y);
    expect(mousedowns).toHaveLength(1);
    pointer.up(502, y);
    expect(mousedowns).toHaveLength(1);
  });

  it("extends the selection on a shift-click off text", () => {
    const doc = "first line\nsecond line";
    const view = mount(doc, { selection: { anchor: 2, head: 2 } });
    const laid = layout(view);
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    view.posAtCoords = (() => 8) as EditorView["posAtCoords"];
    const y = second.spec.top + second.spec.height / 2;

    second.el.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        detail: 1,
        clientX: 500,
        clientY: y,
        shiftKey: true,
      }),
    );
    window.dispatchEvent(
      new MouseEvent("mouseup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        detail: 1,
        clientX: 500,
        clientY: y,
        shiftKey: true,
      }),
    );

    expect(view.state.selection.main.anchor).toBe(2);
    expect(view.state.selection.main.head).toBe(8);
  });
});

describe("marquee selection range", () => {
  it("selects a contiguous vertical band including narrow embeds sandwiched between wide paragraphs", () => {
    const doc = "wide paragraph one\n\n![[photo.png]]\n\nwide paragraph two";
    const view = mount(doc);
    const mediaFrame = frameFor(view, ".cm-embed-media");
    const laid = layout(view, {
      widthFor: (el) => (el === mediaFrame ? 70 : undefined),
    });
    const first = blockFor(laid, (b) => b.text.includes("wide paragraph one"), "first");
    const last = blockFor(laid, (b) => b.text.includes("wide paragraph two"), "last");
    const pointer = pointerHarness(view);

    pointer.down(first.el, 450, first.spec.top + 10);
    pointer.move(450, last.spec.top + last.spec.height - 5);
    expect(selectionOf(view)).toEqual(spanOf(doc, doc));
    const mediaLine = first.el;
    expect(mediaLine).not.toBeNull();
    expect(isSelected(mediaFrame)).toBe(true);
    pointer.up(450, last.spec.top + last.spec.height - 5);
  });

  it("expands a partial marquee hit on a callout atomically to the whole callout", () => {
    const doc = [
      "intro",
      "",
      "> [!note]",
      "> first body line",
      "> second body line",
      "",
      "outro",
    ].join("\n");
    const view = mount(doc);
    const laid = layout(view);
    const bodyLine = blockFor(
      laid,
      (b) => b.text.includes("second body line"),
      "callout body",
    );
    const pointer = pointerHarness(view);
    const y = bodyLine.spec.top + bodyLine.spec.height / 2;

    pointer.down(view.contentDOM, 450, y);
    pointer.move(465, y);
    const callout = spanOf(doc, "> [!note]\n> first body line\n> second body line");
    expect(selectionOf(view)).toEqual(callout);
    pointer.up(465, y);
  });

  it("expands a partial marquee hit on a fenced code block atomically", () => {
    const doc = [
      "intro",
      "",
      "```js",
      "const a = 1;",
      "const b = 2;",
      "```",
      "",
      "outro",
    ].join("\n");
    const view = mount(doc);
    const laid = layout(view);
    const codeLine = blockFor(
      laid,
      (b) => b.text.includes("const b"),
      "code line",
    );
    const pointer = pointerHarness(view);
    const y = codeLine.spec.top + codeLine.spec.height / 2;

    pointer.down(view.contentDOM, 450, y);
    pointer.move(465, y);
    const fenced = spanOf(doc, "```js\nconst a = 1;\nconst b = 2;\n```");
    expect(selectionOf(view)).toEqual(fenced);
    pointer.up(465, y);
  });

  it("excludes Frontmatter / Properties from marquee selection", () => {
    const doc = "---\ntitle: Hello\n---\n\nBody text\n\nSecond body line";
    const view = mount(doc, {
      overrides: { parseFrontmatter: stubParser },
    });
    const frontmatter = frameFor(view, ".cm-frontmatter-properties");
    const from = Number(frontmatter.dataset.widgetFrom);
    const to = Number(frontmatter.dataset.widgetTo);
    expect(from).toBe(0);
    expect(to).toBeGreaterThan(0);
    const laid = layout(view);
    const body = blockFor(
      laid,
      (b) => b.el.classList.contains("cm-line") && b.text.includes("Second body line"),
      "second body",
    );
    const pointer = pointerHarness(view);
    const y = body.spec.top + body.spec.height / 2;

    pointer.down(view.scrollDOM, 20, 60);
    pointer.move(450, y);
    const selected = selectionOf(view);
    expect(selected.from).toBeGreaterThanOrEqual(to);
    const slice = doc.slice(selected.from, selected.to);
    expect(slice).not.toContain("title: Hello");
    expect(slice).toContain("Body text");
    expect(slice).toContain("Second body line");
    expect(isSelected(frontmatter)).toBe(false);
    pointer.up(450, y);

    // A marquee intersecting only the Frontmatter panel selects nothing.
    const frontBlock = blockFor(
      laid,
      (b) => b.el === frontmatter,
      "frontmatter frame",
    );
    const onlyFrontY =
      frontBlock.spec.top + frontBlock.spec.height / 2;
    pointer.down(view.scrollDOM, 20, onlyFrontY);
    pointer.move(450, onlyFrontY);
    expect(view.state.selection.main.empty).toBe(true);
    pointer.up(450, onlyFrontY);
  });

  it("does not hijack text-origin drags inside callouts or fenced code blocks", () => {
    const calloutDoc = "> [!note]\n> body line one\n> body line two";
    const calloutView = mount(calloutDoc);
    const calloutLayout = layout(calloutView);
    const body = blockFor(
      calloutLayout,
      (b) => b.text.includes("body line one"),
      "callout line",
    );
    const calloutPointer = pointerHarness(calloutView);
    const y = body.spec.top + body.spec.height / 2;
    calloutPointer.down(body.el, body.spec.left + 5, y);
    calloutPointer.move(body.spec.left + 60, y);
    expect(
      calloutView.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS),
    ).toBe(false);
    expect(calloutView.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    calloutPointer.up(body.spec.left + 60, y);

    const codeDoc = "```js\nconst a = 1;\nconst b = 2;\n```";
    const codeView = mount(codeDoc);
    const codeLayout = layout(codeView);
    const codeLine = blockFor(
      codeLayout,
      (b) => b.text.includes("const a"),
      "code line",
    );
    const codePointer = pointerHarness(codeView);
    const codeY = codeLine.spec.top + codeLine.spec.height / 2;
    codePointer.down(codeLine.el, codeLine.spec.left + 5, codeY);
    codePointer.move(codeLine.spec.left + 60, codeY);
    expect(codeView.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(
      false,
    );
    expect(codeView.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    codePointer.up(codeLine.spec.left + 60, codeY);
  });
});

describe("marquee selection integration with CodeMirror", () => {
  const DOC = "first line\n\n$$\nx^2\n$$\n\nlast line";

  function marqueeAll(view: EditorView) {
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first line"), "first");
    const last = blockFor(laid, (b) => b.text.includes("last line"), "last");
    const pointer = pointerHarness(view);
    const y1 = first.spec.top + first.spec.height / 2;
    const y2 = last.spec.top + last.spec.height / 2;
    pointer.down(first.el, 450, y1);
    pointer.move(450, y2);
    pointer.up(450, y2);
    return { line: 1 };
  }

  it("Delete and Backspace remove the exact marquee span and a single Undo restores it", () => {
    const view = mount(DOC);
    const mathSpan = spanOf(DOC, "$$\nx^2\n$$");
    marqueeAll(view);
    expect(selectionOf(view)).toEqual({ from: 0, to: DOC.length });
    const mathFrame = frameFor(view, ".cm-math-block");
    expect(isSelected(mathFrame)).toBe(true);

    expect(dispatchKeyEvent(view, "Delete")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
    expect(frameFor(view, ".cm-math-block")).not.toBeNull();
    expect(mathSpan.from).toBeGreaterThan(0);

    marqueeAll(view);
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("Copy and Cut use the exact raw Markdown span", () => {
    const view = mount(DOC);
    view.focus();
    marqueeAll(view);
    const selected = view.state.doc.sliceString(
      view.state.selection.main.from,
      view.state.selection.main.to,
    );
    expect(selected).toBe(DOC);

    const copy = cloneClipboardEvent("copy");
    view.contentDOM.dispatchEvent(copy.event);
    expect(copy.data["text/plain"]).toBe(DOC);
    expect(copy.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);

    const cut = cloneClipboardEvent("cut");
    view.contentDOM.dispatchEvent(cut.event);
    expect(cut.data["text/plain"]).toBe(DOC);
    expect(cut.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("typing replaces the marquee selection in one undo step", () => {
    const view = mount(DOC);
    marqueeAll(view);
    const selected = selectionOf(view);
    view.dispatch({
      changes: { from: selected.from, to: selected.to, insert: "Z" },
      selection: { anchor: 1 },
      userEvent: "input.type",
    });
    expect(view.state.doc.toString()).toBe("Z");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("Escape collapses the marquee selection and clears the widget overlay", () => {
    const view = mount(DOC);
    marqueeAll(view);
    const mathFrame = frameFor(view, ".cm-math-block");
    expect(isSelected(mathFrame)).toBe(true);
    expect(dispatchKeyEvent(view, "Escape")).toBe(true);
    expect(view.state.selection.main.empty).toBe(true);
    expect(isSelected(mathFrame)).toBe(false);
  });

  it("clicking outside the marquee clears it through CodeMirror", () => {
    const doc = "first line\nsecond line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first"), "first");
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    const pointer = pointerHarness(view);
    const y1 = first.spec.top + first.spec.height / 2;
    const y2 = second.spec.top + second.spec.height / 2;
    pointer.drag(first.el, 450, y1, 450, y2);
    expect(view.state.selection.main.empty).toBe(false);

    const clickPos = view.state.doc.lineAt(
      view.posAtDOM(second.el, 0),
    ).from;
    view.posAndSideAtCoords = ((_coords: { x: number; y: number }) => ({
      pos: clickPos,
      assoc: 1,
      side: 1,
    })) as EditorView["posAndSideAtCoords"];
    view.posAtCoords = (() => clickPos) as EditorView["posAtCoords"];
    const clickY = second.spec.top + second.spec.height / 2;
    pointer.down(second.el, second.spec.left + 5, clickY);
    pointer.up(second.spec.left + 5, clickY);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(clickPos);
  });

  it("clicking the left or right outer scroller margin clears the selection to that block edge", () => {
    const doc = "first line\nsecond line";
    const view = mount(doc);
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first"), "first");
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    const pointer = pointerHarness(view);
    const firstLine = view.state.doc.line(1);
    const secondLine = view.state.doc.line(2);

    // Drag to create a marquee selection across both lines.
    pointer.drag(
      view.scrollDOM,
      20,
      first.spec.top + first.spec.height / 2,
      450,
      second.spec.top + second.spec.height / 2,
    );
    expect(view.state.selection.main.empty).toBe(false);

    // Left margin beside line 2 collapses to line 2's start.
    const y2 = second.spec.top + second.spec.height / 2;
    pointer.down(view.scrollDOM, 20, y2);
    pointer.up(20, y2);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(secondLine.from);

    // Select again, then click the right margin beside line 1 -> line 1's end.
    pointer.drag(
      view.scrollDOM,
      750,
      first.spec.top + first.spec.height / 2,
      450,
      second.spec.top + second.spec.height / 2,
    );
    expect(view.state.selection.main.empty).toBe(false);
    const y1 = first.spec.top + first.spec.height / 2;
    pointer.down(view.scrollDOM, 750, y1);
    pointer.up(750, y1);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(firstLine.to);

    // Select again, then click the margin below the last block -> doc end.
    pointer.drag(
      view.scrollDOM,
      20,
      first.spec.top + first.spec.height / 2,
      450,
      second.spec.top + second.spec.height / 2,
    );
    expect(view.state.selection.main.empty).toBe(false);
    const belowY = second.spec.top + second.spec.height + 80;
    pointer.down(view.scrollDOM, 20, belowY);
    pointer.up(20, belowY);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(doc.length);
  });

  it("does not collapse selection when clicking inside the inline title slot", () => {
    const view = mount("first line\nsecond line");
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first"), "first");
    const second = blockFor(laid, (b) => b.text.includes("second"), "second");
    const titleSlot = document.createElement("div");
    titleSlot.className = "cm-scroller-title";
    view.scrollDOM.insertBefore(titleSlot, view.scrollDOM.firstChild);

    const pointer = pointerHarness(view);
    pointer.drag(
      view.scrollDOM,
      20,
      first.spec.top + first.spec.height / 2,
      450,
      second.spec.top + second.spec.height / 2,
    );
    expect(view.state.selection.main.empty).toBe(false);

    pointer.down(titleSlot, 20, 10);
    pointer.up(20, 10);
    expect(view.state.selection.main.empty).toBe(false);
  });
});

describe("marquee mode scope", () => {
  it("leaves source mode unchanged", () => {
    const doc = "first line\nsecond line";
    const view = mount(doc, {
      selection: 0,
      extensions: [renderModeFacet.of("source")],
    });
    const laid = layout(view);
    const first = blockFor(laid, (b) => b.text.includes("first"), "first");
    const pointer = pointerHarness(view);
    const y = first.spec.top + first.spec.height / 2;
    pointer.down(first.el, 450, y);
    pointer.move(470, y + 10);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    pointer.up(470, y + 10);
    expect(view.state.selection.main.empty).toBe(true);
  });

  it("leaves reading mode unchanged", () => {
    const doc = "alpha beta\n\n$$\nx^2\n$$\n\ntail";
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: readingExtensions(config()),
    });
    ensureCompleteParse(state);
    const view = new EditorView({ state, parent });
    forceCompleteParse(view);
    view.posAndSideAtCoords = (() => ({
      pos: 0,
      assoc: 1,
      side: 1,
    })) as unknown as EditorView["posAndSideAtCoords"];
    view.posAtCoords = (() => 0) as unknown as EditorView["posAtCoords"];
    mounted.push(view);
    const surface = view.dom.querySelector<HTMLElement>(".cm-math-block");
    expect(surface).not.toBeNull();
    const frame = surface!.closest<HTMLElement>(".cm-block-frame")!;
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, "math frame");
    const pointer = pointerHarness(view);
    const y = block.spec.top + block.spec.height / 2;
    pointer.drag(surface!, block.spec.left + 10, y, block.spec.left + 30, y);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.dom.querySelector(`.${MARQUEE_BOX_CLASS}`)).toBeNull();
    expect(view.state.selection.main.empty).toBe(true);
  });
});

describe("marquee teardown and widget clicks", () => {
  it("tears down mid-drag when render mode switches to reading and releases pointer hold after the microtask", async () => {
    const doc = "first line\nsecond line\nthird line";
    const view = mount(doc);
    layout(view);
    const pointer = pointerHarness(view);

    pointer.down(view.scrollDOM, 20, 110);
    pointer.move(130, 110);
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(true);
    expect(view.state.field(pointerHoldField)).toBe(true);

    // Switching the facet mid-update runs the plugin's update(): dispatching
    // from there is rejected by CodeMirror, so the hold release is deferred.
    expect(() =>
      view.dispatch({
        effects: StateEffect.appendConfig.of(renderModeFacet.of("reading")),
      }),
    ).not.toThrow();
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    expect(view.state.field(pointerHoldField)).toBe(true);

    await Promise.resolve();
    expect(view.state.field(pointerHoldField)).toBe(false);
  });

  it("does not capture mousedown on a revealed beside-source preview", () => {
    const doc = "intro\n\n$$\nx^2\n$$\n\noutro";
    const view = mount(doc, { selection: doc.indexOf("x^2") + 1 });
    const preview = view.dom.querySelector<HTMLElement>(
      '.cm-math-block[aria-hidden="true"]',
    );
    expect(preview).not.toBeNull();
    layout(view);
    const pointer = pointerHarness(view);

    pointer.down(preview!, 110, 110);
    // Controller.bindPreviewClick maps the press to "select the source".
    expect(selectionOf(view)).toEqual(spanOf(doc, "x^2"));
    expect(view.scrollDOM.classList.contains(MARQUEE_ACTIVE_CLASS)).toBe(false);
    pointer.up(110, 110);
  });

  it("keeps an already-selected media widget selected on a sub-threshold press so click opens the viewer", () => {
    const doc = "line\n\n![[photo.png]]\n\ntail";
    const openImageLightbox = vi.fn();
    const view = mount(doc, { overrides: { openImageLightbox } });
    const frame = frameFor(view, ".cm-embed-media");
    const image = frame.querySelector<HTMLImageElement>("img");
    expect(image).not.toBeNull();
    const laid = layout(view);
    const block = blockFor(laid, (b) => b.el === frame, "media frame");
    const pointer = pointerHarness(view);
    const x = block.spec.left + 10;
    const y = block.spec.top + 10;

    pointer.down(image!, x, y);
    pointer.up(x, y);
    image!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(isSelected(frame)).toBe(true);
    expect(openImageLightbox).not.toHaveBeenCalled();

    // The second press leaves the selection alone: the media click
    // handler opens the lightbox only while the widget is still selected.
    pointer.down(image!, x, y);
    pointer.up(x, y);
    image!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(openImageLightbox).toHaveBeenCalledTimes(1);
  });
});
