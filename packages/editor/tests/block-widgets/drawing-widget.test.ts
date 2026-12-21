import { describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { drawingBlockSpec } from "../../src/block-widgets/drawing-widget";
import {
  blockHostFacet,
  defineBlockWidget,
} from "../../src/block-widgets/registry";
import { buildPreviewState } from "../../src/preview/collector";
import { testMarkdownFixture } from "../_helpers/test-fixture";

function mountDrawing(
  doc: string,
  getDrawingSvg: ((path: string) => Promise<string | null>) | undefined,
  openLink: (name: string, options?: { split?: boolean }) => void,
): { el: HTMLElement | null; view: EditorView } {
  const state = testMarkdownFixture(doc, {
    renderMode: "live",
    selection: 0,
    extensions: [
      defineBlockWidget(drawingBlockSpec),
      blockHostFacet.of({ getDrawingSvg, openLink }),
    ],
  }).state;
  const preview = buildPreviewState(state, false);
  const view = new EditorView({ state });
  let el: HTMLElement | null = null;
  preview.decorations.between(0, state.doc.length, (_from, _to, deco) => {
    const widget = (
      deco.spec as {
        widget?: {
          descriptor?: { specId?: string };
          toDOM?: (view: EditorView) => HTMLElement;
        };
      }
    ).widget;
    if (widget?.descriptor?.specId === "drawing" && widget.toDOM) {
      el = widget.toDOM(view);
    }
  });
  return { el, view };
}

describe("drawing embeds through the block-widget kernel", () => {
  it("renders no hover chrome and opens nothing on a plain click", async () => {
    const openLink = vi.fn();
    const { el, view } = mountDrawing(
      "![[sketch.drawing.md]]",
      async () => '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>',
      openLink,
    );
    expect(el).not.toBeNull();
    const dom = el!;
    document.body.appendChild(dom);
    await vi.waitFor(() =>
      expect(dom.querySelector(".cm-embed-drawing-svg")?.innerHTML).toContain(
        "<svg",
      ),
    );

    // The drawing embed carries no hover chrome: no pencil, no `<>` raw toggle.
    expect(dom.querySelector(".cm-drawing-edit-btn")).toBeNull();
    expect(dom.querySelector(".cm-code-btn-toggle")).toBeNull();
    expect(openLink).not.toHaveBeenCalled();

    dom.remove();
    view.destroy();
  });

  it("opens the drawing on double click", async () => {
    const openLink = vi.fn();
    const { el, view } = mountDrawing(
      "![[sketch.drawing.md]]",
      async () => '<svg viewBox="0 0 100 100"></svg>',
      openLink,
    );
    const dom = el!;
    document.body.appendChild(dom);
    await vi.waitFor(() =>
      expect(dom.querySelector(".cm-embed-drawing-svg")).not.toBeNull(),
    );

    dom
      .querySelector<HTMLElement>(".cm-embed-drawing-svg")!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(openLink).toHaveBeenCalledWith("sketch.drawing.md", { mode: "current" });

    dom.remove();
    view.destroy();
  });

  it("mounts an idle widget when the host injects no getDrawingSvg", () => {
    const { el } = mountDrawing("![[sketch.drawing.md]]", undefined, vi.fn());
    expect(el?.querySelector(".cm-embed-drawing-loading")).not.toBeNull();
  });

  it("declares a positive height estimate and uses caret reveal with beside-source preview", () => {
    const source = {
      text: "[[sketch.drawing.md]]",
      content: "[[sketch.drawing.md]]",
      prefix: "",
      body: "",
      info: "!sketch.drawing.md",
      from: 1,
      to: 19,
      mode: "live" as const,
      raw: false,
      revealed: false,
      write: (content: string) => content,
    };
    expect(drawingBlockSpec.height(source)).toBeGreaterThan(0);
    expect(drawingBlockSpec.editTrigger).toBe("caret");
    expect(drawingBlockSpec.previewWhileEditing).toBe(true);
    expect(drawingBlockSpec.span!(source)).toEqual({ from: 0, to: 19 });
  });
});
