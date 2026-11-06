import { describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { drawingBlockSpec } from "../../src/block-widgets/drawing-widget";
import { drawingSvgFacet, openLinkFacet } from "../../src/facets";

describe("DrawingWidget navigation and interactions", () => {
  it("renders Edit Drawing button in live preview and triggers openLink on click", async () => {
    const onOpenLink = vi.fn();
    const state = EditorState.create({
      doc: "![[sketch.drawing]]",
      extensions: [
        drawingSvgFacet.of(async () => '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>'),
        openLinkFacet.of(onOpenLink),
      ],
    });

    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({ state, parent });
    const widget = drawingBlockSpec.render(
      { target: "sketch.drawing", path: "sketch.drawing", from: 0, to: 18 },
      state,
    )!;

    const dom = widget.toDOM(view);
    parent.appendChild(dom);

    const editBtn = dom.querySelector<HTMLButtonElement>(".cm-drawing-edit-btn");
    expect(editBtn).not.toBeNull();

    editBtn?.click();
    expect(onOpenLink).toHaveBeenCalledWith("sketch.drawing", { split: false });

    editBtn?.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    expect(onOpenLink).toHaveBeenCalledWith("sketch.drawing", { split: true });

    parent.remove();
    view.destroy();
  });

  it("handles double click on SVG holder to open drawing", async () => {
    const onOpenLink = vi.fn();
    const state = EditorState.create({
      doc: "![[sketch.drawing]]",
      extensions: [
        drawingSvgFacet.of(async () => '<svg viewBox="0 0 100 100"></svg>'),
        openLinkFacet.of(onOpenLink),
      ],
    });

    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({ state, parent });
    const widget = drawingBlockSpec.render(
      { target: "sketch.drawing", path: "sketch.drawing", from: 0, to: 18 },
      state,
    )!;
    const dom = widget.toDOM(view);
    parent.appendChild(dom);
    // Flush microtasks for the async SVG render
    await Promise.resolve();
    await Promise.resolve();

    const svgHolder = dom.querySelector<HTMLElement>(".cm-embed-drawing-svg");
    expect(svgHolder).not.toBeNull();

    svgHolder?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onOpenLink).toHaveBeenCalledWith("sketch.drawing", { split: false });

    parent.remove();
    view.destroy();
  });
});
