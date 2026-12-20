import { describe, expect, it, vi } from "vitest";
import { EditorState, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { buildPreviewState } from "../../src/preview/collector";
import { setPointerHold, pointerHoldField } from "../../src/preview/pointer-hold";
import { renderModeFacet } from "../../src/preview/render-mode";
import { basaltMarkdownExtensions } from "../_helpers";
import { clickableLinksPlugin } from "../../src/syntax/wiki-links";
import { clickableTagsPlugin } from "../../src/syntax/tags";
import { marqueeSelectionExtension } from "../../src/input/marquee-selection";

function marksIn(state: EditorState, from: number, to: number): string[] {
  const field = buildPreviewState(state, true);
  const out: string[] = [];
  field.decorations.between(from, to, (_f, _t, value) => {
    if (value.spec.class) out.push(String(value.spec.class));
  });
  return out;
}

/** Concealed ranges (widget-less replaces) overlapping `[from, to]`. */
function hidesIn(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const field = buildPreviewState(state, true);
  const out: { from: number; to: number }[] = [];
  field.decorations.between(from, to, (f, t, value) => {
    const spec = value.spec;
    if (spec.class === undefined && spec.widget === undefined) {
      out.push({ from: f, to: t });
    }
  });
  return out;
}

function stateFor(
  doc: string,
  selection?: { anchor: number; head?: number } | number,
): EditorState {
  return EditorState.create({
    doc,
    selection:
      typeof selection === "number"
        ? { anchor: selection }
        : selection ?? { anchor: 0 },
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: basaltMarkdownExtensions,
      }),
      livePreviewPlugin,
    ],
  });
}

describe("ADR-061: Live Preview Pointer Hold & Selection Invariants", () => {
  it("reveals heading marker when selection is collapsed on the heading", () => {
    const state = stateFor("# Heading\n", 0);
    const classes = marksIn(state, 0, 1);
    expect(classes).toContain("cm-live-block-mark");
    expect(hidesIn(state, 0, 1)).toHaveLength(0);
  });

  it("defers heading marker reveal and keeps preview rendered when selection is a range (Invariant 1)", () => {
    // Range selection across "# He" (indices 0..4)
    const state = stateFor("# Heading\n", { anchor: 0, head: 4 });
    const classes = marksIn(state, 0, 1);
    // When range-selected, syntax stays in rendered preview (concealed) to
    // prevent text shifts.
    expect(hidesIn(state, 0, 1)).toEqual([{ from: 0, to: 2 }]);
    expect(classes).not.toContain("cm-live-block-mark");
  });

  it("defers heading marker reveal while pointerHold is active (Invariant 1)", () => {
    let state = stateFor("# Heading\n", 0);
    expect(marksIn(state, 0, 1)).toContain("cm-live-block-mark");

    // Pointer down occurs:
    state = state.update({ effects: setPointerHold.of(true) }).state;
    expect(state.field(pointerHoldField)).toBe(true);

    const classesDuringHold = marksIn(state, 0, 1);
    expect(hidesIn(state, 0, 1)).toEqual([{ from: 0, to: 2 }]);
    expect(classesDuringHold).not.toContain("cm-live-block-mark");
  });

  it("reveals heading marker when pointerHold is released on mouseup (Invariant 1)", () => {
    let state = stateFor("# Heading\n", 0);
    state = state.update({ effects: setPointerHold.of(true) }).state;
    expect(hidesIn(state, 0, 1)).toEqual([{ from: 0, to: 2 }]);

    // Pointer up occurs with collapsed caret:
    state = state.update({ effects: setPointerHold.of(false) }).state;
    expect(state.field(pointerHoldField)).toBe(false);

    const classesAfterRelease = marksIn(state, 0, 1);
    expect(classesAfterRelease).toContain("cm-live-block-mark");
    expect(hidesIn(state, 0, 1)).toHaveLength(0);
  });

  it("blocks wikilink navigation when selection is non-empty (Invariant 4)", () => {
    const onOpen = vi.fn();
    const doc = "[[TargetNote]]";
    const state = EditorState.create({
      doc,
      selection: { anchor: 0, head: 5 }, // non-empty range
      extensions: [
        markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
        clickableLinksPlugin(onOpen),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });

    const event = new MouseEvent("click", {
      bubbles: true,
      button: 0,
      detail: 1,
    });
    // Dispatch click
    view.contentDOM.dispatchEvent(event);

    expect(onOpen).not.toHaveBeenCalled();
    view.destroy();
    parent.remove();
  });

  it("blocks wikilink navigation on double-click (detail > 1) (Invariant 4)", () => {
    const onOpen = vi.fn();
    const doc = "[[TargetNote]]";
    const state = EditorState.create({
      doc,
      selection: { anchor: 2, head: 2 },
      extensions: [
        markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
        clickableLinksPlugin(onOpen),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });

    const doubleClickEvent = new MouseEvent("click", {
      bubbles: true,
      button: 0,
      detail: 2, // Double-click
    });
    view.contentDOM.dispatchEvent(doubleClickEvent);

    expect(onOpen).not.toHaveBeenCalled();
    view.destroy();
    parent.remove();
  });
  it("navigates on plain single-click when clicking a rendered wikilink span", () => {
    const onOpen = vi.fn();
    const doc = "[[TargetNote]]";
    const state = EditorState.create({
      doc,
      selection: { anchor: 2, head: 2 },
      extensions: [
        markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
        clickableLinksPlugin(onOpen),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    view.posAtCoords = () => 5;

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.textContent = "TargetNote";
    view.contentDOM.appendChild(linkSpan);

    const event = new MouseEvent("click", {
      bubbles: true,
      button: 0,
      detail: 1,
    });
    linkSpan.dispatchEvent(event);

    expect(onOpen).toHaveBeenCalledWith("TargetNote", { mode: "current" });
    view.destroy();
    parent.remove();
  });

  it("opens a new tab on Ctrl/Cmd+Click", () => {
    const onOpen = vi.fn();
    const doc = "[[TargetNote]]";
    const state = EditorState.create({
      doc,
      selection: { anchor: 2, head: 2 },
      extensions: [
        markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
        clickableLinksPlugin(onOpen),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    view.posAtCoords = () => 5;

    const linkSpan = document.createElement("span");
    linkSpan.className = "cm-live-wikilink";
    linkSpan.textContent = "TargetNote";
    view.contentDOM.appendChild(linkSpan);

    const event = new MouseEvent("click", {
      bubbles: true,
      button: 0,
      detail: 1,
      ctrlKey: true,
    });
    linkSpan.dispatchEvent(event);

    expect(onOpen).toHaveBeenCalledWith("TargetNote", { mode: "tab" });
    view.destroy();
    parent.remove();
  });


  it("blocks tag navigation when selection is non-empty (Invariant 4)", () => {
    const onOpenTag = vi.fn();
    const state = EditorState.create({
      doc: "#my-tag",
      selection: { anchor: 0, head: 4 }, // non-empty range
      extensions: [
        markdown({ base: markdownLanguage, extensions: basaltMarkdownExtensions }),
        clickableTagsPlugin(onOpenTag),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });

    const tagSpan = document.createElement("span");
    tagSpan.className = "cm-live-tag";
    tagSpan.textContent = "#my-tag";
    view.contentDOM.appendChild(tagSpan);

    const event = new MouseEvent("click", {
      bubbles: true,
      button: 0,
      detail: 1,
    });
    tagSpan.dispatchEvent(event);

    expect(onOpenTag).not.toHaveBeenCalled();
    view.destroy();
    parent.remove();
  });

  const ORDERS = ["hold-first", "marquee-first"] as const;

  function mountGesture(order: (typeof ORDERS)[number]) {
    // Production mounts livePreviewPlugin (which carries PointerHoldTracker)
    // before marqueeSelectionExtension; cover the reverse order too.
    const state = EditorState.create({
      doc: "# Heading\n",
      selection: { anchor: 0 },
      extensions: [
        markdown({
          base: markdownLanguage,
          extensions: basaltMarkdownExtensions,
        }),
        ...(order === "hold-first"
          ? [livePreviewPlugin, marqueeSelectionExtension]
          : [marqueeSelectionExtension, livePreviewPlugin]),
      ],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    view.posAndSideAtCoords = () => ({ pos: 0, assoc: 1 });
    view.posAtCoords = () => 0;
    const line = view.contentDOM.querySelector(".cm-line")!;
    const down = (target: EventTarget = line) =>
      target.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          detail: 1,
          clientX: 400,
          clientY: 10,
        }),
      );
    const up = () =>
      window.dispatchEvent(
        new MouseEvent("mouseup", {
          bubbles: true,
          cancelable: true,
          button: 0,
          detail: 1,
          clientX: 400,
          clientY: 10,
        }),
      );
    return { view, parent, line, down, up };
  }

  it.each(ORDERS)("clears pointerHold on mouseup (%s)", (order) => {
    const { view, parent, down, up } = mountGesture(order);
    down();
    expect(view.state.field(pointerHoldField)).toBe(true);
    up();
    expect(view.state.field(pointerHoldField)).toBe(false);
    view.destroy();
    parent.remove();
  });

  it.each(ORDERS)("clears pointerHold on pointercancel (%s)", (order) => {
    const { view, parent, down } = mountGesture(order);
    down();
    expect(view.state.field(pointerHoldField)).toBe(true);
    window.dispatchEvent(new Event("pointercancel"));
    expect(view.state.field(pointerHoldField)).toBe(false);
    view.destroy();
    parent.remove();
  });

  it.each(ORDERS)("clears pointerHold on window blur (%s)", (order) => {
    const { view, parent, down } = mountGesture(order);
    down();
    expect(view.state.field(pointerHoldField)).toBe(true);
    window.dispatchEvent(new Event("blur"));
    expect(view.state.field(pointerHoldField)).toBe(false);
    view.destroy();
    parent.remove();
  });

  it.each(ORDERS)(
    "clears pointerHold when a marquee drag ends, regardless of mount order (%s)",
    (order) => {
      const { view, parent, down } = mountGesture(order);
      down(view.contentDOM);
      window.dispatchEvent(
        new MouseEvent("mousemove", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          clientX: 420,
          clientY: 10,
        }),
      );
      expect(view.state.field(pointerHoldField)).toBe(true);
      // pointerup ends the drag, so the following mouseup is suppressed. The
      // hold is already cleared even if the marquee capture listener stopped
      // immediate propagation before PointerHoldTracker saw mouseup.
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
      window.dispatchEvent(
        new MouseEvent("mouseup", {
          bubbles: true,
          cancelable: true,
          button: 0,
          detail: 1,
          clientX: 420,
          clientY: 10,
        }),
      );
      expect(view.state.field(pointerHoldField)).toBe(false);
      view.destroy();
      parent.remove();
    },
  );

  it("clears pointerHold when the view is destroyed", () => {
    const { view, parent, down } = mountGesture("hold-first");
    down();
    expect(view.state.field(pointerHoldField)).toBe(true);
    view.destroy();
    expect(view.state.field(pointerHoldField)).toBe(false);
    parent.remove();
  });

  it("releases pointerHold after a mid-drag switch to reading mode, outside update()", async () => {
    const { view, parent, down } = mountGesture("hold-first");
    down(view.contentDOM);
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        clientX: 420,
        clientY: 10,
      }),
    );
    expect(view.state.field(pointerHoldField)).toBe(true);

    // The marquee plugin tears down from inside update(); dispatching there
    // is rejected by CodeMirror, so the release happens in a microtask.
    expect(() =>
      view.dispatch({
        effects: StateEffect.appendConfig.of(renderModeFacet.of("reading")),
      }),
    ).not.toThrow();
    expect(view.state.field(pointerHoldField)).toBe(true);

    await Promise.resolve();
    expect(view.state.field(pointerHoldField)).toBe(false);
    view.destroy();
    parent.remove();
  });
});
