import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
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

function mount(doc: string, anchor = 0) {
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: createEditorExtensions(dummyConfig),
  });
  return new EditorView({ state });
}

describe("callout rendering", () => {
  it("renders the header and display math that follows a paragraph line", () => {
    const doc =
      "> [!tip] Complex Exponential Form\n> Remember that Euler's formula allows expressing trigonometry in complex exponentials:\n> $$\\cos \\theta = 1$$\n\nafter";
    const view = mount(doc, doc.indexOf("after"));
    expect(view.dom.querySelector(".cm-callout-header")).not.toBeNull();
    expect(view.dom.querySelector(".cm-math-block")).not.toBeNull();
    expect(view.dom.textContent).not.toContain("$$");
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

  it("collapses a `-` callout only while the caret is outside", () => {
    const doc = "intro\n\n> [!tip]- Folded\n> hidden body";
    const outside = mount(doc, 0);
    expect(outside.dom.querySelector(".cm-callout-folded")).not.toBeNull();
    outside.destroy();

    const bodyStart = doc.indexOf("> hidden body");
    const inside = mount(doc, bodyStart + 3);
    expect(inside.dom.querySelector(".cm-callout-folded")).toBeNull();
    expect(inside.dom.textContent).toContain("hidden body");
    inside.destroy();
  });
});
