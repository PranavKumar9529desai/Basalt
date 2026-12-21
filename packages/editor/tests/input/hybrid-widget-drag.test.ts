/**
 * ADR-0142 — hybrid text-origin drag across block widgets.
 * Mounted EditorView tests through the real `createEditorExtensions` stack.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { renderModeFacet } from "../../src/preview/render-mode";
import { HYBRID_WIDGET_DRAG_CLASS } from "../../src/input/hybrid-widget-drag";
import { WIDGET_SELECTION_CLASS } from "../../src/input/widget-selection-overlay";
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

function spanOf(doc: string, needle: string): { from: number; to: number } {
  const from = doc.indexOf(needle);
  if (from < 0) throw new Error(`missing ${needle}`);
  return { from, to: from + needle.length };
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

interface PointerHarness {
  setPos(pos: number): void;
  down(target: EventTarget, pos: number): void;
  move(target: EventTarget, pos?: number): void;
  up(target: EventTarget, pos?: number): void;
}

function pointerHarness(view: EditorView): PointerHarness {
  let pos = 0;
  const side = () => ({ pos, assoc: 1 });
  view.posAndSideAtCoords = ((_coords: { x: number; y: number }) =>
    side()) as EditorView["posAndSideAtCoords"];
  view.posAtCoords = (() => pos) as EditorView["posAtCoords"];
  const event = (
    target: EventTarget,
    type: "mousedown" | "mousemove" | "mouseup",
    at: number,
  ) => {
    pos = at;
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === "mouseup" ? 0 : 1,
        detail: 1,
        clientX: at,
        clientY: 0,
      }),
    );
  };
  return {
    setPos(next) {
      pos = next;
    },
    down(target, at) {
      event(target, "mousedown", at);
    },
    move(target, at = pos) {
      event(target, "mousemove", at);
    },
    up(target, at = pos) {
      event(target, "mouseup", at);
    },
  };
}

const DOC = [
  "alpha beta gamma",
  "",
  "$$",
  "x^2",
  "$$",
  "",
  "middle paragraph",
  "",
  "| A | B |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "tail line",
].join("\n");

describe("hybrid text-origin drag across block widgets", () => {
  it("drags forward across editor and own-event block widgets", () => {
    const doc = DOC;
    const math = spanOf(doc, "$$\nx^2\n$$");
    const table = spanOf(doc, "| A | B |\n|---|---|\n| 1 | 2 |");
    const anchor = doc.indexOf("gamma") + 1;
    const view = mount(doc);
    const firstLine = lineFor(view, "alpha beta gamma");
    const mathFrame = frameFor(view, ".cm-math-block");
    const tableFrame = frameFor(view, ".cm-table-block");
    expect(mathFrame.dataset.widgetFrom).toBe(String(math.from));
    expect(mathFrame.dataset.widgetTo).toBe(String(math.to));
    expect(tableFrame.dataset.widgetFrom).toBe(String(table.from));
    expect(tableFrame.dataset.widgetTo).toBe(String(table.to));
    const pointer = pointerHarness(view);

    pointer.down(firstLine, anchor);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      true,
    );
    pointer.move(mathFrame, math.from);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(math.to);
    expect(view.state.selection.main.from).toBe(anchor);
    expect(view.state.selection.main.to).toBe(math.to);
    expect(isSelected(mathFrame)).toBe(true);
    expect(isSelected(tableFrame)).toBe(false);

    pointer.move(tableFrame, table.to);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(table.to);
    expect(isSelected(mathFrame)).toBe(true);
    expect(isSelected(tableFrame)).toBe(true);
    expect(view.state.doc.sliceString(anchor, table.to)).toBe(
      doc.slice(anchor, table.to),
    );
    expect(view.state.doc.sliceString(anchor, table.to)).toContain(
      "$$\nx^2\n$$",
    );
    expect(view.state.doc.sliceString(anchor, table.to)).toContain(
      "| A | B |\n|---|---|\n| 1 | 2 |",
    );

    pointer.up(tableFrame, table.to);
    expect(view.state.selection.main.head).toBe(table.to);
    expect(isSelected(tableFrame)).toBe(true);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
  });

  it("drags backward from text below widgets with the exact anchor", () => {
    const doc = DOC;
    const math = spanOf(doc, "$$\nx^2\n$$");
    const table = spanOf(doc, "| A | B |\n|---|---|\n| 1 | 2 |");
    const anchor = doc.indexOf("tail line") + 3;
    const view = mount(doc);
    const tailLine = lineFor(view, "tail line");
    const mathFrame = frameFor(view, ".cm-math-block");
    const tableFrame = frameFor(view, ".cm-table-block");
    const pointer = pointerHarness(view);

    pointer.down(tailLine, anchor);
    pointer.move(tableFrame, table.from);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(table.from);
    expect(view.state.selection.main.from).toBe(table.from);
    expect(view.state.selection.main.to).toBe(anchor);
    expect(isSelected(tableFrame)).toBe(true);
    expect(isSelected(mathFrame)).toBe(false);

    pointer.move(mathFrame, math.from);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(math.from);
    expect(view.state.selection.main.from).toBe(math.from);
    expect(view.state.selection.main.to).toBe(anchor);
    expect(isSelected(mathFrame)).toBe(true);
    expect(isSelected(tableFrame)).toBe(true);

    pointer.up(mathFrame, math.from);
    expect(view.state.selection.main.from).toBe(math.from);
    expect(view.state.selection.main.to).toBe(anchor);
    expect(isSelected(mathFrame)).toBe(true);
    expect(isSelected(tableFrame)).toBe(true);
  });

  it("keeps a character-level text anchor instead of snapping to a block", () => {
    const doc = "abcdef\n\n$$\nx^2\n$$\n\nend";
    const math = spanOf(doc, "$$\nx^2\n$$");
    const anchor = 3; // inside "abcdef"
    const view = mount(doc);
    const line = lineFor(view, "abcdef");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);

    pointer.down(line, anchor);
    pointer.move(mathFrame, math.from);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(math.to);
    expect(view.state.doc.sliceString(anchor, math.from)).toBe("def\n\n");

    pointer.move(line, 5);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(5);
    expect(view.state.selection.main.from).toBe(3);
    expect(view.state.selection.main.to).toBe(5);
    expect(isSelected(mathFrame)).toBe(false);
    pointer.up(line, 5);
  });

  it("includes a widget's full span when the pointer releases on it", () => {
    const doc = [
      "lead text",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "trail",
    ].join("\n");
    const table = spanOf(doc, "| A | B |\n|---|---|\n| 1 | 2 |");
    const anchor = doc.indexOf("text") + 1;
    const view = mount(doc);
    const line = lineFor(view, "lead text");
    const tableFrame = frameFor(view, ".cm-table-block");
    const cell = tableFrame.querySelector<HTMLElement>("td");
    expect(cell).not.toBeNull();
    const pointer = pointerHarness(view);

    pointer.down(line, anchor);
    pointer.up(cell!, table.from + 2);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(table.to);
    expect(view.state.selection.main.from).toBe(anchor);
    expect(view.state.selection.main.to).toBe(table.to);
    expect(isSelected(tableFrame)).toBe(true);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
  });

  it("shrinks back and clears the overlay when moving out of a widget", () => {
    const doc = "alpha beta gamma\n\n$$\nx^2\n$$\n\ntail";
    const math = spanOf(doc, "$$\nx^2\n$$");
    const anchor = 2;
    const shrinkTo = doc.indexOf("gamma");
    const view = mount(doc);
    const line = lineFor(view, "alpha beta gamma");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);

    pointer.down(line, anchor);
    pointer.move(mathFrame, math.from);
    expect(view.state.selection.main.head).toBe(math.to);
    expect(isSelected(mathFrame)).toBe(true);

    pointer.move(line, shrinkTo);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(shrinkTo);
    expect(view.state.selection.main.from).toBe(anchor);
    expect(view.state.selection.main.to).toBe(shrinkTo);
    expect(isSelected(mathFrame)).toBe(false);
    expect(mathFrame.classList.contains(WIDGET_SELECTION_CLASS)).toBe(false);

    pointer.up(line, shrinkTo);
    expect(view.state.selection.main.to).toBe(shrinkTo);
    expect(isSelected(mathFrame)).toBe(false);
  });

  it("suppresses native user-select inside widget chrome during the drag", () => {
    const doc = "text before\n\n$$\nx^2\n$$\n\ntail";
    const view = mount(doc);
    const line = lineFor(view, "text before");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);

    expect(getComputedStyle(mathFrame).userSelect).not.toBe("none");
    pointer.down(line, 2);
    expect(getComputedStyle(mathFrame).userSelect).toBe("none");
    pointer.up(line, 2);
    expect(getComputedStyle(mathFrame).userSelect).not.toBe("none");
  });

  it("does not hijack drags starting inside interactive widgets", () => {
    const doc = [
      "lead",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "![[photo.png]]",
      "",
      "tail",
    ].join("\n");
    const table = spanOf(doc, "| A | B |\n|---|---|\n| 1 | 2 |");
    const view = mount(doc);
    const tableFrame = frameFor(view, ".cm-table-block");
    const cell = tableFrame.querySelector<HTMLElement>("td");
    const mediaFrame = frameFor(view, ".cm-embed-media");
    const handle = mediaFrame.querySelector<HTMLElement>(
      ".cm-embed-resize-handle",
    );
    expect(cell).not.toBeNull();
    expect(handle).not.toBeNull();
    const pointer = pointerHarness(view);
    const before = view.state.selection.main;

    pointer.down(cell!, table.from + 2);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.move(mediaFrame, table.to);
    expect(isSelected(mediaFrame)).toBe(false);
    pointer.up(mediaFrame, table.to);
    expect(view.state.selection.main.eq(before)).toBe(true);

    pointer.down(handle!, table.to);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.move(tableFrame, table.from);
    pointer.up(tableFrame, table.from);
    expect(view.state.selection.main.eq(before)).toBe(true);
    expect(isSelected(tableFrame)).toBe(false);
    expect(isSelected(mediaFrame)).toBe(false);
  });

  it("does not arm from empty scroller margin", () => {
    const doc = "lead\n\n$$\nx^2\n$$\n\ntail";
    const view = mount(doc);
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);
    const before = view.state.selection.main;

    pointer.down(view.scrollDOM, 0);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.move(mathFrame, doc.indexOf("$$"));
    pointer.up(mathFrame, doc.indexOf("$$"));
    expect(view.state.selection.main.eq(before)).toBe(true);
    expect(isSelected(mathFrame)).toBe(false);
  });

  it("arms from empty lines above and below a table and selects it in both directions", () => {
    const tableText = "| A | B |\n|---|---|\n| 1 | 2 |";
    const doc = `heading\n\n${tableText}\n\ntail`;
    const table = spanOf(doc, tableText);
    const view = mount(doc);
    const tableFrame = frameFor(view, ".cm-table-block");
    const emptyLines = Array.from(
      view.dom.querySelectorAll<HTMLElement>(".cm-line"),
    ).filter((line) => line.textContent === "");
    expect(emptyLines.length).toBeGreaterThanOrEqual(2);
    const blankAbove = emptyLines[0];
    const blankBelow = emptyLines[emptyLines.length - 1];
    const pointer = pointerHarness(view);

    // Top-to-bottom: blank line above -> down over table
    const abovePos = table.from - 1;
    pointer.down(blankAbove, abovePos);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      true,
    );
    pointer.move(tableFrame, table.to);
    expect(view.state.selection.main.anchor).toBe(abovePos);
    expect(view.state.selection.main.head).toBe(table.to);
    expect(isSelected(tableFrame)).toBe(true);
    pointer.up(tableFrame, table.to);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    expect(isSelected(tableFrame)).toBe(true);

    // Bottom-to-top: blank line below -> up over table
    const belowPos = table.to + 1;
    pointer.down(blankBelow, belowPos);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      true,
    );
    pointer.move(tableFrame, table.from);
    expect(view.state.selection.main.anchor).toBe(belowPos);
    expect(view.state.selection.main.head).toBe(table.from);
    expect(isSelected(tableFrame)).toBe(true);
    pointer.up(tableFrame, table.from);
    expect(isSelected(tableFrame)).toBe(true);
  });

  it("keeps the raw source and beside-source preview when clicking the raw source line", () => {
    const doc = "![[photo.png]]";
    const view = mount(doc, { selection: 4 });
    const line = lineFor(view, "![[photo.png]]");
    const preview = view.dom.querySelector(
      '.cm-embed-media[aria-hidden="true"]',
    );
    expect(preview).not.toBeNull();
    const pointer = pointerHarness(view);

    pointer.down(line, 4);
    pointer.up(line, 4);

    const selection = view.state.selection.main;
    expect(selection.empty).toBe(true);
    expect(selection.head).toBe(4);
    expect(view.contentDOM.textContent).toContain(doc);
    expect(
      view.dom.querySelector('.cm-embed-media[aria-hidden="true"]'),
    ).not.toBeNull();
    expect(view.dom.querySelector(`.${WIDGET_SELECTION_CLASS}`)).toBeNull();
  });

  it("selects a crossed widget's raw span when the drag lands past it", () => {
    const doc = "lead\n\n$$\nx^2\n$$\n\ntail text";
    const math = spanOf(doc, "$$\nx^2\n$$");
    const anchor = doc.indexOf("lead") + 1;
    const tailPos = doc.indexOf("text") + 2;
    const view = mount(doc);
    const line = lineFor(view, "lead");
    const tailLine = lineFor(view, "tail text");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);

    pointer.down(line, anchor);
    pointer.move(tailLine, tailPos);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(tailPos);
    expect(view.state.selection.main.from).toBe(anchor);
    expect(view.state.selection.main.to).toBe(tailPos);
    expect(math.from).toBeGreaterThan(anchor);
    expect(math.to).toBeLessThan(tailPos);
    expect(isSelected(mathFrame)).toBe(true);
    pointer.up(tailLine, tailPos);
    expect(isSelected(mathFrame)).toBe(true);
  });

  it("does not start hybrid drags inside an editor-event widget", () => {
    const doc = "lead\n\n$$\nx^2\n$$\n\ntail";
    const view = mount(doc);
    const mathFrame = frameFor(view, ".cm-math-block");
    const tailLine = lineFor(view, "tail");
    const pointer = pointerHarness(view);

    pointer.down(mathFrame, doc.indexOf("$$"));
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    expect(view.state.selection.main.empty).toBe(true);
    pointer.move(tailLine, doc.length);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.up(tailLine, doc.length);
  });
});

describe("hybrid-selection editing and clipboard", () => {
  it("copies, deletes, and undoes the exact hybrid-dragged span", () => {
    const doc = "before $x^2$ text\n\n$$\ny^2\n$$\n\nafter";
    const math = spanOf(doc, "$$\ny^2\n$$");
    const anchor = doc.indexOf("text");
    const view = mount(doc);
    const line = lineFor(view, "before");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);

    pointer.down(line, anchor);
    pointer.move(mathFrame, math.from);
    pointer.up(mathFrame, math.to);
    const range = view.state.selection.main;
    expect(range.from).toBe(anchor);
    expect(range.to).toBe(math.to);
    expect(isSelected(mathFrame)).toBe(true);
    const selected = doc.slice(range.from, range.to);
    expect(selected).toContain("$$\ny^2\n$$");

    view.focus();
    const data: Record<string, string> = {};
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copy, "clipboardData", {
      value: {
        clearData: () => {
          for (const key of Object.keys(data)) delete data[key];
        },
        setData: (format: string, text: string) => {
          data[format] = text;
        },
      },
    });
    view.contentDOM.dispatchEvent(copy);
    expect(data["text/plain"]).toBe(selected);
    expect(copy.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);

    expect(dispatchKeyEvent(view, "Delete")).toBe(true);
    expect(view.state.doc.toString()).toBe(
      doc.slice(0, range.from) + doc.slice(range.to),
    );
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();

    pointer.down(lineFor(view, "before"), anchor);
    pointer.move(frameFor(view, ".cm-math-block"), math.from);
    pointer.up(frameFor(view, ".cm-math-block"), math.to);
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe(
      doc.slice(0, range.from) + doc.slice(range.to),
    );
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("hybrid drag mode and frontmatter exclusions", () => {
  it("leaves source mode unchanged", () => {
    const doc = "alpha beta gamma\n\nplain text";
    const view = mount(doc, {
      selection: 0,
      extensions: [renderModeFacet.of("source")],
    });
    const line = lineFor(view, "alpha beta gamma");
    const pointer = pointerHarness(view);
    pointer.down(line, 2);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.move(line, 5);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.up(line, 5);
    expect(view.dom.querySelector(`.${WIDGET_SELECTION_CLASS}`)).toBeNull();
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
    mounted.push(view);
    const line = lineFor(view, "alpha beta");
    const mathFrame = frameFor(view, ".cm-math-block");
    const pointer = pointerHarness(view);
    pointer.down(line, 2);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    pointer.move(mathFrame, doc.indexOf("$$"));
    pointer.up(mathFrame, doc.indexOf("$$"));
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
    expect(isSelected(mathFrame)).toBe(false);
  });

  it("does not drag frontmatter into the selection", () => {
    const doc = "---\ntitle: Hello\n---\n\nBody text";
    const view = mount(doc, {
      selection: doc.length,
      overrides: { parseFrontmatter: stubParser },
    });
    const frame = frameFor(view, ".cm-frontmatter-properties");
    const bodyLine = lineFor(view, "Body text");
    const from = Number(frame.dataset.widgetFrom);
    const to = Number(frame.dataset.widgetTo);
    expect(from).toBe(0);
    expect(to).toBeGreaterThan(0);
    const anchor = doc.indexOf("Body") + 2;
    const pointer = pointerHarness(view);

    pointer.down(bodyLine, anchor);
    pointer.move(frame, to);
    pointer.move(frame.querySelector(".cm-frontmatter-properties")!, to);
    expect(view.state.selection.main.anchor).toBe(anchor);
    expect(view.state.selection.main.head).toBe(to);
    expect(view.state.selection.main.from).toBe(to);
    expect(view.state.selection.main.to).toBe(anchor);
    expect(
      view.state.doc.sliceString(
        view.state.selection.main.from,
        view.state.selection.main.to,
      ),
    ).not.toContain("title: Hello");
    expect(isSelected(frame)).toBe(false);
    pointer.up(frame, to);
    expect(isSelected(frame)).toBe(false);

    pointer.down(frame.querySelector(".cm-frontmatter-properties")!, anchor);
    expect(view.scrollDOM.classList.contains(HYBRID_WIDGET_DRAG_CLASS)).toBe(
      false,
    );
  });

  it("suppresses native user-select highlights on inline widgets too", () => {
    const doc = "before ![[photo.png]] after\n\ntail";
    const view = mount(doc);
    const line = lineFor(view, "before");
    const media = view.dom.querySelector<HTMLElement>(".cm-embed-media");
    expect(media).not.toBeNull();
    const pointer = pointerHarness(view);
    pointer.down(line, 2);
    expect(getComputedStyle(media!).userSelect).toBe("none");
    pointer.up(line, 2);
  });
});
