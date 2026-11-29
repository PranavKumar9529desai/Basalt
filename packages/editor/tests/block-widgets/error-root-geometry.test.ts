/**
 * On a failed mount the fallback is the element CodeMirror measures. These
 * assertions check that scoped code-block CSS leaves its geometry alone, so
 * caret and click positions stay aligned.
 */
import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import {
  defineBlockWidget,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import { buildPreviewState } from "../../src/preview/collector";
import { createEditorState } from "../_helpers/parse-markdown";

const failingSpec: BlockWidgetSpec = {
  id: "geometry-error",
  claim: (probe: { node: string }) => probe.node === "FencedCode",
  mount: () => {
    throw new Error("mount failed");
  },
  height: () => 40,
  events: "own",
  reveal: "never",
};

interface WidgetLike {
  toDOM(view: EditorView): HTMLElement;
}

describe("mount-error fallback geometry", () => {
  it("is not a code-block element and carries no vertical margin", () => {
    const style = document.createElement("style");
    style.textContent = ".cm-editor .cm-content pre { margin: 0.9em 0; }";
    document.head.appendChild(style);

    const doc = "```offline\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      extensions: [defineBlockWidget(failingSpec)],
    });
    const view = new EditorView({ state });
    let widget: WidgetLike | undefined;
    buildPreviewState(state, false).decorations.between(
      0,
      1e9,
      (_from, _to, deco) => {
        const candidate = (deco.spec as { widget?: WidgetLike }).widget;
        if (candidate) widget = candidate;
      },
    );

    const host = document.createElement("div");
    host.className = "cm-editor";
    const content = document.createElement("div");
    content.className = "cm-content";
    host.appendChild(content);
    document.body.appendChild(host);

    try {
      const el = widget!.toDOM(view);
      content.appendChild(el);
      expect(el.tagName).toBe("DIV");
      expect(el.hasAttribute("data-widget-error")).toBe(true);
      const computed = window.getComputedStyle(el);
      expect(Number.parseFloat(computed.marginTop) || 0).toBe(0);
      expect(Number.parseFloat(computed.marginBottom) || 0).toBe(0);
    } finally {
      host.remove();
      style.remove();
      view.destroy();
    }
  });
});
