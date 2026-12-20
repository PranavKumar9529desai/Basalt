import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import {
  createEditorExtensions,
  readingExtensions,
  readingModeExtras,
} from "../../src/editor";
import { setCalloutRaw } from "../../src/preview/callout-raw";
import { enclosingCallout } from "../../src/preview/callouts";
import { rebuildPreview, setPreviewFocus } from "../../src/preview/live-preview";
import type { EditorConfig } from "../../src/types";

/**
 * Callouts are line-decorated live-preview blocks: the body is real editor
 * markdown, so every nested construct renders through the normal pipeline.
 * These tests pin the nesting cases that the old body-widget renderer dropped.
 */

const dummyConfig: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
};

/** Decorations and callout ranges come from the Lezer tree. Force it to full
 *  coverage before asserting, so a busy worker can't leave a partial tree. */
function forceCompleteParse(view: EditorView): void {
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
  view.dispatch({ effects: rebuildPreview.of(null) });
}

function mount(doc: string, anchor = 0) {
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: createEditorExtensions(dummyConfig),
  });
  const view = new EditorView({ state });
  forceCompleteParse(view);
  // Raw source overrides are focus-gated: a background pane stays rendered.
  view.dispatch({ effects: setPreviewFocus.of(true) });
  return view;
}

describe("callout rendering", () => {
  it("renders the header and display math that follows a paragraph line", () => {
    const doc =
      "> [!tip] Complex Exponential Form\n> Remember that Euler's formula allows expressing trigonometry in complex exponentials:\n> $$\\cos \\theta = 1$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    // Obsidian renders no fold affordance without an authored `+`/`-`.
    expect(view.dom.querySelector(".cm-callout-fold")).toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.textContent).not.toContain("$$");
    view.destroy();
  });

  it("paints block widgets as part of the callout card", () => {
    const doc =
      "> [!note] Formula\n> Text before the equation:\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    const shell = view.dom.querySelector<HTMLElement>(".cm-block-shell");
    expect(shell).not.toBeNull();
    expect(shell?.classList.contains("cm-callout-shell")).toBe(true);
    expect(shell?.classList.contains("cm-callout-note")).toBe(true);
    expect(shell?.querySelector(".cm-math-block")).not.toBeNull();
    view.destroy();
  });

  it("renders a GFM table inside a callout, including math cells", () => {
    const doc =
      "> [!note] Table\n> | Formula | Domain |\n> |---|---|\n> | $x^2$ | Statistics |\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    expect(view.dom.querySelector("table.cm-table-rendered")).not.toBeNull();
    expect(view.dom.querySelector(".cm-table-rendered .cm-math-inline")).not.toBeNull();
    view.destroy();
  });

  it("renders a mermaid fence inside a callout", () => {
    const doc =
      "> [!note] Diagram\n> ```mermaid\n> graph TD\n> A-->B\n> ```\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    expect(view.dom.querySelector(".cm-mermaid-container")).not.toBeNull();
    view.destroy();
  });

  it("renders a nested callout with its own header", () => {
    const doc =
      "intro\n\n> [!question] Outer\n> > [!todo] Inner\n> > nested body";
    const view = mount(doc, 0);
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    expect(view.dom.querySelectorAll(".cm-callout").length).toBeGreaterThan(0);
    view.destroy();
  });

  it("shows the callout raw source, including nested math, in raw mode", () => {
    const doc =
      "> [!tip] Title\n> Text before:\n> $$x^2$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    ensureSyntaxTree(view.state, view.state.doc.length, 1000);
    const info = enclosingCallout(view.state, doc.indexOf("> [!tip]"));
    expect(info).not.toBeNull();
    view.dispatch({ effects: setCalloutRaw.of(info!) });

    expect(view.dom.querySelector(".cm-callout-header")).toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).toBeNull();
    expect(view.dom.textContent).toContain("$$x^2$$");
    view.destroy();
  });

  it("shows a hover ring and source chip when the pointer is over a callout", () => {
    const doc = "> [!tip] Title\n> body\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    document.body.appendChild(view.dom);
    const line = view.dom.querySelector<HTMLElement>(".cm-line.cm-callout");
    expect(line).not.toBeNull();
    line!.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 0, clientY: 0 }),
    );
    expect(view.dom.querySelector(".cm-callout-hover-ring")).not.toBeNull();
    expect(view.dom.querySelector(".cm-callout-source")).not.toBeNull();
    view.destroy();
    view.dom.remove();
  });

  it("does not show the source chip in reading mode", () => {
    const doc = "> [!tip] Title\n> body";
    const state = EditorState.create({
      doc,
      extensions: [
        ...readingExtensions(dummyConfig),
        ...readingModeExtras(dummyConfig),
      ],
    });
    const view = new EditorView({ state });
    forceCompleteParse(view);
    document.body.appendChild(view.dom);
    view.dom
      .querySelector(".cm-line.cm-callout")
      ?.dispatchEvent(
        new MouseEvent("mousemove", { bubbles: true, clientX: 0, clientY: 0 }),
      );
    expect(view.dom.querySelector(".cm-callout-hover-ring")).toBeNull();
    view.destroy();
    view.dom.remove();
  });

  it("collapses a `-` callout only while the caret is outside", () => {
    const doc = "intro\n\n> [!tip]- Folded\n> hidden body";
    const outside = mount(doc, 0);
    expect(outside.dom.querySelector(".cm-callout-folded")).not.toBeNull();
    expect(
      outside.dom
        .querySelector(".cm-callout-fold")
        ?.classList.contains("is-collapsed"),
    ).toBe(true);
    outside.destroy();

    const bodyStart = doc.indexOf("> hidden body");
    const inside = mount(doc, bodyStart + 3);
    expect(inside.dom.querySelector(".cm-callout-folded")).toBeNull();
    expect(inside.dom.textContent).toContain("hidden body");
    inside.destroy();
  });
});
