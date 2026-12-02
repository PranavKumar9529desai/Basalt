/**
 * Behavioural probe — multi-line `==` highlights on a real `EditorView`
 * (ADR-103). The unit suites assert decorations on an `EditorState`; this one
 * asserts the rendered DOM and the typing behaviour end to end, so a parser,
 * decoration, or keymap regression cannot hide behind green state-level tests.
 *
 * The document under test is the storage form Obsidian writes and Basalt now
 * parses:
 *
 *   ==🟡 color
 *   multi line text
 *   multi line text
 *   ==
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions } from "../../src/editor";
import { previewBuildModeFacet } from "../../src/preview/live-preview";
import { forceCompleteParse } from "../_helpers/force-complete-parse";
import {
  buildKeymapEditor,
  destroyKeymapEditor,
  dispatchKeyEvent,
  focusPreview,
} from "../_helpers/keymap-harness";
import { simulateInput } from "../_helpers/input-handler";

afterEach(destroyKeymapEditor);

describe("multi-line highlight — rendered DOM", () => {
  const doc = "==🟡 color\nmulti line text\nmulti line text\n==\n\nafter";

  it("renders the four source lines of the highlight as one block", () => {
    // Caret in the trailing paragraph: outside the highlight span.
    const { view } = buildKeymapEditor(doc, doc.length);
    // line 1, line 2, merged line 3+closer, the blank line, "after".
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    const mark = view.contentDOM.querySelector(
      ".cm-live-highlight.cm-live-highlight-yellow",
    );
    expect(mark).not.toBeNull();
    expect(mark?.textContent).toContain("color");
    expect(mark?.classList.contains("cm-live-highlight-multiline")).toBe(true);
    // One fragment per visual line of the highlight (the closer line is merged
    // into the third). The opening `==🟡` is a widget-less replace, so its
    // source text is gone from the DOM rather than hidden by CSS.
    expect(
      view.contentDOM.querySelectorAll(
        ".cm-live-highlight.cm-live-highlight-yellow",
      ),
    ).toHaveLength(3);
    expect(view.contentDOM.textContent ?? "").not.toContain("==");

    // The closer line is not a setext H1 underline.
    expect(
      view.contentDOM.querySelector(".cm-line.cm-live-heading-1"),
    ).toBeNull();
  });

  it("reveals the closer and its line when the caret lands on it", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    focusPreview(view);
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    const closerFrom = view.state.doc.line(4).from;
    view.dispatch({ selection: { anchor: closerFrom } });

    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(6);
    const closerLine = [...view.contentDOM.querySelectorAll(".cm-line")].find(
      (line) => line.textContent?.trim() === "==",
    );
    expect(closerLine).toBeDefined();
  });

  it("caps the first line and the last visible line of the band", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    const start = view.contentDOM.querySelectorAll(
      ".cm-line.cm-live-highlight-start",
    );
    const end = view.contentDOM.querySelectorAll(
      ".cm-line.cm-live-highlight-end",
    );
    expect(start).toHaveLength(1);
    expect(end).toHaveLength(1);
    // The closer's own line collapses into line 3, so line 3 carries the cap.
    expect(end[0].textContent).toContain("multi line text");
  });

  it("End lands at the hidden closer and reveals its line", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    focusPreview(view);
    const bodyLine = view.state.doc.line(3);
    view.dispatch({ selection: { anchor: bodyLine.from } });
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    dispatchKeyEvent(view, "End");
    // The merged visual line ends at the closer, so End goes there and the
    // closer line is revealed to keep the caret visible.
    expect(view.state.selection.main.head).toBe(view.state.doc.line(4).to);
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(6);
  });

  it("does not reflow while a selection extends across the closer", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    view.dispatch({ selection: { anchor: view.state.doc.line(3).from } });
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    dispatchKeyEvent(view, "ArrowDown", { shift: true });
    // ADR-061: a selection clears `activeLine`, so the collapsed closer stays
    // collapsed and geometry does not churn mid-drag.
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);
  });

  it("drops the block and the collapse when a delimiter is deleted", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    view.dispatch({ changes: { from: 0, to: 2 } });
    expect(view.contentDOM.querySelector(".cm-live-highlight")).toBeNull();
    expect(
      view.contentDOM.querySelector(".cm-live-highlight-collapse"),
    ).toBeNull();
    // The closer's line is plain source again.
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(6);
  });

  it("renders the same band in a document-mode (PDF/print) build", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          readingExtensions({}),
          previewBuildModeFacet.of("document"),
          EditorState.readOnly.of(true),
        ],
      }),
      parent,
    });
    forceCompleteParse(view);
    const mark = view.contentDOM.querySelector(
      ".cm-live-highlight.cm-live-highlight-yellow",
    );
    expect(mark).not.toBeNull();
    expect(mark?.classList.contains("cm-live-highlight-multiline")).toBe(true);
    expect(
      view.contentDOM.querySelectorAll(".cm-live-highlight"),
    ).toHaveLength(3);
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);
    view.destroy();
    parent.remove();
  });

  it("reveals the closer when the caret steps into it", () => {
    const { view } = buildKeymapEditor(doc, doc.length);
    focusPreview(view);
    const line3End = view.state.doc.line(3).to;
    view.dispatch({ selection: { anchor: line3End } });
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    dispatchKeyEvent(view, "ArrowRight");
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(6);
    expect(view.state.selection.main.head).toBe(
      view.state.doc.line(4).from,
    );
  });
});

describe("multi-line highlight — authoring", () => {
  it("types the closer on its own line without pairing", () => {
    const doc = "==text\n";
    const { view } = buildKeymapEditor(doc, doc.length);

    // First stroke: a plain `=` (two-character pairs never pair on the first).
    expect(simulateInput(view, "=")).toBe(false);
    view.dispatch({
      changes: { from: doc.length, insert: "=" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input.type",
    });

    // Second stroke closes the highlight above instead of opening a new one.
    expect(simulateInput(view, "=")).toBe(false);
    view.dispatch({
      changes: { from: doc.length + 1, insert: "=" },
      selection: { anchor: doc.length + 2 },
      userEvent: "input.type",
    });

    expect(view.state.doc.toString()).toBe("==text\n==");
  });

  it("commits the highlight when Enter is pressed before its closer", () => {
    const doc = "==🔴text==";
    const { view } = buildKeymapEditor(doc, doc.length - 2);
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("==🔴text==\n");
    expect(view.state.selection.main.head).toBe(doc.length + 1);
  });
});

describe("multi-line highlight — reading mode", () => {
  it("renders the same block and never wraps a block element in the highlight", () => {
    const doc = "==🟡 color\nmulti line text\nmulti line text\n==\n\nafter";
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [readingExtensions({})] }),
      parent,
    });
    forceCompleteParse(view);

    // Same geometry as edit mode: the closer's line is merged away.
    expect(view.contentDOM.querySelectorAll(".cm-line")).toHaveLength(5);

    const fragments = [
      ...view.contentDOM.querySelectorAll(".cm-live-highlight"),
    ];
    expect(fragments).toHaveLength(3);
    for (const fragment of fragments) {
      // The highlight is an inline mark: only spans may sit inside it, so no
      // block element can end up wrapped by the highlight.
      expect(fragment.querySelector(".cm-line")).toBeNull();
      const elements = [...fragment.querySelectorAll("*")];
      expect(elements.every((element) => element.tagName === "SPAN")).toBe(
        true,
      );
    }

    view.destroy();
    parent.remove();
  });
});
