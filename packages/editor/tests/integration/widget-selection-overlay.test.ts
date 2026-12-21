/**
 * ADR-0142 — non-empty reveal gate + universal widget selection overlay.
 * Mounted EditorView tests through the real `createEditorExtensions` stack.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import { renderModeFacet } from "../../src/preview/render-mode";
import { WIDGET_SELECTION_CLASS } from "../../src/input/widget-selection-overlay";
import { widgetSpan } from "../../src/input/widget-drag-geometry";
import { isSelected } from "../_helpers/widget-selection";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { focusPreview, dispatchKeyEvent } from "../_helpers/keymap-harness";

const ASSETS: Record<string, string> = {
  "photo.png": "asset:///vault/photo.png",
};

function resolveAsset(target: string): string | null {
  return ASSETS[target] ?? null;
}

function config() {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    resolveAsset,
  };
}

const mounted: EditorView[] = [];

function mount(
  doc: string,
  selection: number | { anchor: number; head: number } = doc.length,
  extensions: Extension[] = [],
): EditorView {
  const state = EditorState.create({
    doc,
    selection:
      typeof selection === "number" ? { anchor: selection } : selection,
    extensions: [...createEditorExtensions(config()), ...extensions],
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

function select(view: EditorView, from: number, to: number): void {
  view.dispatch({ selection: { anchor: from, head: to } });
}

function spanOf(doc: string, needle: string): { from: number; to: number } {
  const from = doc.indexOf(needle);
  if (from < 0) throw new Error(`missing ${needle}`);
  return { from, to: from + needle.length };
}

describe("non-empty reveal gate", () => {
  it("keeps a reveal:caret block widget rendered under a non-empty selection", () => {
    const doc = "intro\n\n$$\nx^2\n$$\n\nplain text";
    const math = spanOf(doc, "$$\nx^2\n$$");
    const view = mount(doc);
    expect(view.dom.querySelector(".cm-block-frame")).not.toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();

    // Collapsed caret inside unfolds to raw Markdown as before (the
    // beside-source preview mounts as an aria-hidden copy).
    view.dispatch({ selection: { anchor: math.from + 2 } });
    expect(
      view.dom.querySelector('.cm-math-block:not([aria-hidden="true"])'),
    ).toBeNull();
    expect(view.contentDOM.textContent).toContain("$$");

    // A non-empty selection covering the raw span keeps the widget rendered.
    select(view, math.from, math.to);
    expect(
      view.dom.querySelector('.cm-math-block:not([aria-hidden="true"])'),
    ).not.toBeNull();
    expect(
      view.dom.querySelector('.cm-math-block[aria-hidden="true"]'),
    ).toBeNull();

    // Collapsed caret outside renders again.
    view.dispatch({ selection: { anchor: doc.length } });
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
  });

  it("keeps an explicit-reveal image embed rendered on bare caret and under selection", () => {
    const doc = "above\n\n![[photo.png]]\n\nafter";
    const embed = spanOf(doc, "![[photo.png]]");
    const view = mount(doc);

    // Explicit reveal: bare caret touching the image keeps it rendered.
    view.dispatch({ selection: { anchor: embed.from + 1 } });
    expect(view.dom.querySelector(".cm-block-frame .cm-embed-media")).not.toBeNull();
    expect(view.contentDOM.textContent).not.toContain("![[photo.png]]");

    // Non-empty selection covering the span keeps the rendered widget.
    select(view, embed.from, embed.to);
    expect(
      view.dom.querySelector('.cm-embed-media[aria-hidden="true"]'),
    ).toBeNull();
    expect(view.dom.querySelector(".cm-block-frame .cm-embed-media")).not.toBeNull();
    expect(view.contentDOM.textContent).not.toContain("![[photo.png]]");

    // Collapsed caret outside still renders the widget.
    view.dispatch({ selection: { anchor: doc.length } });
    expect(view.dom.querySelector(".cm-block-frame .cm-embed-media")).not.toBeNull();
  });

  it("keeps inline widgets rendered under a non-empty selection", () => {
    const doc =
      "before $x^2$ and ![[ghost.png]] and ![remote](https://example.com/a.png) and ![[widget.html]] after\n\nsecond";
    const math = spanOf(doc, "$x^2$");
    const html = spanOf(doc, "![[widget.html]]");
    const view = mount(doc);

    // Collapsed caret elsewhere on the line: inline math is span-granular, so
    // its widget stays rendered; the revealable embeds go raw on the line and
    // the remote-image chip has no reveal state and stays rendered.
    view.dispatch({ selection: { anchor: 0 } });
    expect(view.dom.querySelector(".cm-math-inline")).not.toBeNull();
    expect(view.dom.querySelector(".cm-embed-chip")).toBeNull();
    expect(view.dom.querySelector(".cm-embed-html-card")).toBeNull();
    expect(view.dom.querySelector(".cm-remote-image")).not.toBeNull();

    // A caret touching the math span reveals its source.
    view.dispatch({ selection: { anchor: math.from + 2 } });
    expect(view.dom.querySelector(".cm-math-inline")).toBeNull();

    // Non-empty selection across the widgets keeps every inline widget.
    select(view, math.from, html.to);
    expect(view.dom.querySelector(".cm-math-inline")).not.toBeNull();
    expect(view.dom.querySelector(".cm-embed-chip")).not.toBeNull();
    expect(view.dom.querySelector(".cm-remote-image")).not.toBeNull();
    expect(view.dom.querySelector(".cm-embed-html-card")).not.toBeNull();
  });

  it("keeps an inline resolved image embed rendered on bare caret and under selection", () => {
    const doc = "before ![[photo.png]] after\n\ntail";
    const embed = spanOf(doc, "![[photo.png]]");
    const view = mount(doc);
    view.dispatch({ selection: { anchor: embed.from + 1 } });
    expect(view.dom.querySelector(".cm-embed-media")).not.toBeNull();
    expect(view.contentDOM.textContent).not.toContain("![[photo.png]]");

    select(view, 0, doc.indexOf("\n"));
    expect(
      view.dom.querySelector(".cm-embed-media[aria-hidden='true']"),
    ).toBeNull();
    expect(view.dom.querySelector(".cm-block-frame .cm-embed-media")).not.toBeNull();
  });
});

describe("universal widget selection overlay", () => {
  it("marks block and inline widgets whose raw span is covered", () => {
    const doc = [
      "intro",
      "",
      "$$",
      "x^2",
      "$$",
      "",
      "inline $a+b$ and ![[ghost.png]] and ![remote](https://example.com/b.png)",
      "",
      "tail",
    ].join("\n");
    const block = spanOf(doc, "$$\nx^2\n$$");
    const inlineMath = spanOf(doc, "$a+b$");
    const ghost = spanOf(doc, "![[ghost.png]]");
    const remote = spanOf(doc, "![remote](https://example.com/b.png)");
    const view = mount(doc);

    const blockFrame = view.dom
      .querySelector(".cm-math-block")
      ?.closest<HTMLElement>(".cm-block-frame");
    expect(blockFrame).not.toBeNull();
    expect(isSelected(blockFrame)).toBe(false);

    // Cover the block widget span only.
    select(view, block.from, block.to);
    expect(isSelected(blockFrame)).toBe(true);
    expect(
      isSelected(view.dom.querySelector(".cm-math-inline")),
    ).toBe(false);
    expect(getComputedStyle(blockFrame!).userSelect).toBe("none");

    // Partial overlap still counts; clear removes the overlay.
    select(view, inlineMath.from + 2, inlineMath.to - 1);
    expect(isSelected(blockFrame)).toBe(false);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);
    view.dispatch({ selection: { anchor: doc.length } });
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(false);

    // Selection spanning all three inline widgets marks each one.
    select(view, inlineMath.from, remote.to);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);
    expect(isSelected(view.dom.querySelector(".cm-embed-chip"))).toBe(true);
    expect(isSelected(view.dom.querySelector(".cm-remote-image"))).toBe(true);
    expect(isSelected(blockFrame)).toBe(false);
    expect(ghost.from).toBeGreaterThan(inlineMath.to);
  });

  it("marks every widget under Shift+Arrow and Select All selections", () => {
    const doc = "before $x^2$ after\n\ntail";
    const math = spanOf(doc, "$x^2$");
    const view = mount(doc, math.from);

    dispatchKeyEvent(view, "ArrowRight", { shift: true });
    expect(view.state.selection.main.empty).toBe(false);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);

    dispatchKeyEvent(view, "a", { ctrl: true });
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(doc.length);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);
  });

  it("paints the overlay synchronously when mounted with a range selection", () => {
    const doc = "intro\n\n$$\nx^2\n$$\n\ninline $a+b$ tail";
    const block = spanOf(doc, "$$\nx^2\n$$");
    const inlineMath = spanOf(doc, "$a+b$");
    const view = mount(doc, {
      anchor: block.from,
      head: inlineMath.to,
    });
    const frame = view.dom
      .querySelector(".cm-math-block")
      ?.closest<HTMLElement>(".cm-block-frame");
    expect(isSelected(frame)).toBe(true);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);
  });

  it("suppresses native user-select inside selected widget chrome", () => {
    const doc = "line\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\ntail";
    const table = "| A | B |\n|---|---|\n| 1 | 2 |";
    const span = spanOf(doc, table);
    const view = mount(doc);
    select(view, span.from, span.to);
    const frame = view.dom
      .querySelector(".cm-table-block")
      ?.closest<HTMLElement>(".cm-block-frame");
    expect(frame).not.toBeNull();
    expect(isSelected(frame)).toBe(true);
    expect(getComputedStyle(frame!).userSelect).toBe("none");
    const button = frame!.querySelector<HTMLElement>("button");
    if (button) expect(getComputedStyle(button).userSelect).toBe("none");
  });

  it("leaves source mode unchanged and reading mode without the overlay", () => {
    const doc = "$$\nx^2\n$$\n\ntail";
    const math = spanOf(doc, "$$\nx^2\n$$");
    const source = mount(doc, { anchor: 0, head: doc.length }, [
      renderModeFacet.of("source"),
    ]);
    expect(source.dom.querySelector(".cm-block-frame")).toBeNull();
    expect(source.dom.querySelector(`.${WIDGET_SELECTION_CLASS}`)).toBeNull();
    expect(source.contentDOM.textContent).toContain("$$");
    expect(math.from).toBe(0);
    source.destroy();
    const sourceParent = source.dom.parentElement;
    sourceParent?.remove();
    mounted.splice(mounted.indexOf(source), 1);

    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const reading = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: 0, head: doc.length },
        extensions: readingExtensions(config()),
      }),
      parent,
    });
    forceCompleteParse(reading);
    expect(reading.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(reading.dom.querySelector(`.${WIDGET_SELECTION_CLASS}`)).toBeNull();
    reading.destroy();
    parent.remove();
  });
});

describe("mapped edits keep overlay and drag geometry live", () => {
  it("resolves non-controller widget spans after an edit above", () => {
    const doc = "intro\n\ninline $a+b$ and ![[ghost.png]] tail";
    // Caret off the widget line: an on-line caret reveals inline widgets.
    const view = mount(doc, 0);
    // Mid-line: the decoration set maps, so the widget instances keep their
    // pre-edit coordinates while the ranges move.
    view.dispatch({ changes: { from: 2, insert: "XY" } });
    const nextDoc = view.state.doc.toString();
    const math = spanOf(nextDoc, "$a+b$");
    const ghost = spanOf(nextDoc, "![[ghost.png]]");
    const mathEl = view.dom.querySelector(".cm-math-inline");
    const chipEl = view.dom.querySelector(".cm-embed-chip");
    expect(mathEl).not.toBeNull();
    expect(chipEl).not.toBeNull();

    expect(widgetSpan(view, mathEl as HTMLElement)).toEqual(math);
    expect(widgetSpan(view, chipEl as HTMLElement)).toEqual(ghost);

    // The overlay paints the live span and clears the pre-edit one.
    select(view, math.from, math.to);
    expect(isSelected(mathEl)).toBe(true);
    select(view, 0, 4);
    expect(isSelected(mathEl)).toBe(false);
  });

  it("maps block widget spans after edits", () => {
    const doc = "intro\n\n![[photo.png]]\n\ntail";
    const view = mount(doc);
    view.dispatch({ changes: { from: 2, insert: "XY" } });
    const next = spanOf(view.state.doc.toString(), "![[photo.png]]");
    const frame = view.dom
      .querySelector(".cm-embed-media")
      ?.closest<HTMLElement>(".cm-block-frame");
    expect(frame).not.toBeNull();

    expect(widgetSpan(view, frame as HTMLElement)).toEqual(next);
  });
});

describe("exact-span editing under a selection", () => {
  it("Backspace and Delete remove the exact raw Markdown span and undo restores it", () => {
    const doc = "before $x^2$ after";
    const math = spanOf(doc, "$x^2$");
    const view = mount(doc);
    select(view, math.from, math.to);
    expect(isSelected(view.dom.querySelector(".cm-math-inline"))).toBe(true);

    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("before  after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.dom.querySelector(".cm-math-inline")).not.toBeNull();

    select(view, math.from, math.to);
    expect(dispatchKeyEvent(view, "Delete")).toBe(true);
    expect(view.state.doc.toString()).toBe("before  after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("typing replaces the selected span in one undo step across text and widgets", () => {
    const doc = "before $x^2$ after ![[ghost.png]] tail";
    const math = spanOf(doc, "$x^2$");
    const ghost = spanOf(doc, "![[ghost.png]]");
    const view = mount(doc);
    const from = math.from - 7; // include "before " + widget + " after " partially
    const to = ghost.to;
    select(view, from, to);
    const selected = doc.slice(from, to);
    view.dispatch({
      changes: { from, to, insert: "Z" },
      selection: { anchor: from + 1 },
      userEvent: "input.type",
    });
    expect(view.state.doc.toString()).toBe("Z tail");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
    expect(selected).toContain("$x^2$");
    expect(selected).toContain("![[ghost.png]]");
    expect(view.dom.querySelector(".cm-embed-chip")).not.toBeNull();
  });

  it("copy and cut take the exact raw Markdown span", () => {
    const doc = "before $x^2$ after";
    const math = spanOf(doc, "$x^2$");
    const view = mount(doc);
    view.focus();
    select(view, math.from, math.to);

    const clipboardEvent = (type: "copy" | "cut") => {
      const data: Record<string, string> = {};
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          clearData: () => {},
          setData: (format: string, text: string) => {
            data[format] = text;
          },
        },
      });
      view.contentDOM.dispatchEvent(event);
      return { event, data };
    };

    const copy = clipboardEvent("copy");
    expect(copy.data["text/plain"]).toBe("$x^2$");
    expect(copy.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);

    const cut = clipboardEvent("cut");
    expect(cut.data["text/plain"]).toBe("$x^2$");
    expect(cut.event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("before  after");
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("marks a table frame selected and places the caret after the table on gutter click", () => {
    const tableText = "| A | B |\n|---|---|\n| 1 | 2 |";
    const doc = `heading\n\n${tableText}\n\ntail`;
    const table = spanOf(doc, tableText);
    const view = mount(doc);
    select(view, table.from, table.to);

    const tableWrapper = view.dom.querySelector<HTMLElement>(".cm-table-block");
    expect(tableWrapper).not.toBeNull();
    const frame = tableWrapper!.closest<HTMLElement>(".cm-block-frame");
    expect(frame).not.toBeNull();
    expect(isSelected(frame!)).toBe(true);
    expect(tableWrapper!.querySelector("table.cm-table-rendered")).not.toBeNull();

    // Clicking empty gutter space on `.cm-table-block` places the caret after the table.
    tableWrapper!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(table.to);
  });
});
